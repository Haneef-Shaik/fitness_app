-- MB-5 (PRD 9.1-9.3, 20.1): food commands and reads.
-- Commands travel through apply_operation_v1 as new operation kinds, with the same envelope, idempotency, outcome replay and
-- base-revision rule as the session and plan commands. entityId is the food, recipe, meal item, target or favourite subject;
-- baseRevision is its latest version or revision (0 creates). Food commands need a connection (PROD-12): the app keeps an
-- unsaved form as a draft and never queues one. Reads are invoker functions over RLS, so a member sees only their own rows.
-- This builds on MB-2's apply_member_operation (20261206090100), which routes the session and plan kinds; those routes are
-- kept as they are and the food kinds join them.
-- Values are checked here, in the database, whatever the client sent: a food or recipe item's nutrients are recomputed from
-- the exact version it names, so a client cannot log a number the food does not support.

-- ---------------------------------------------------------------- small checked-input helpers
-- A number within bounds; text, a boolean, null or an object is refused. `p_exclusive_min` makes the lower bound strict.
create function private.food_num(p_value jsonb, p_label text, p_min numeric, p_max numeric, p_exclusive_min boolean default false) returns numeric
language plpgsql immutable set search_path = '' as $$
declare n numeric;
begin
  if jsonb_typeof(p_value) is distinct from 'number' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  n := (p_value #>> '{}')::numeric;
  if (p_min is not null and (n < p_min or (p_exclusive_min and n = p_min))) or (p_max is not null and n > p_max) then
    raise exception 'Invalid %', p_label using errcode = '22023';
  end if;
  return n;
end $$;

-- A number, or null when the key is absent or JSON null.
create function private.food_num_or_null(p_value jsonb, p_label text, p_min numeric, p_max numeric, p_exclusive_min boolean default false) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  return private.food_num(p_value, p_label, p_min, p_max, p_exclusive_min);
end $$;

-- A boolean; anything else is refused.
create function private.food_bool(p_value jsonb, p_label text) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_value) is distinct from 'boolean' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return (p_value #>> '{}')::boolean;
end $$;

-- A date; an impossible one is refused as invalid input, not as a database error.
create function private.food_date(p_value jsonb, p_label text) returns date language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_value) is distinct from 'string' or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Invalid %', p_label using errcode = '22023';
  end if;
  return (p_value #>> '{}')::date;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'Invalid %', p_label using errcode = '22023';
end $$;

-- A time zone name the database knows.
create function private.food_zone(p_value jsonb, p_label text) returns text language plpgsql stable set search_path = '' as $$
declare zone text := private.plan_text(p_value, p_label, 1, 64);
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = zone) then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return zone;
end $$;

-- The five nutrients exactly: every key present, each null (unknown) or a number of at least 0.
create function private.food_nutrients(p_value jsonb, p_label text) returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p_value) is distinct from 'object' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  if exists (select 1 from jsonb_object_keys(p_value) key where key <> all (array['kcal', 'protein', 'carbs', 'fat', 'fibre'])) then
    raise exception 'Invalid %', p_label using errcode = '22023';
  end if;
  foreach k in array array['kcal', 'protein', 'carbs', 'fat', 'fibre'] loop
    if not (p_value ? k) then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
    perform private.food_num_or_null(p_value -> k, p_label, 0, 1000000000);
  end loop;
  return p_value;
end $$;

-- A value the nutrients state, counting zero as stated and null as unknown.
create function private.nutrient_known(p_nutrients jsonb, p_key text) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_nutrients -> p_key) = 'number'
$$;
create function private.nutrient_num(p_nutrients jsonb, p_key text) returns numeric language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_nutrients -> p_key) = 'number' then (p_nutrients ->> p_key)::numeric end
$$;

-- Every known value scaled by the ratio; an unknown value stays unknown, never zero.
create function private.scale_nutrients(p_nutrients jsonb, p_ratio numeric) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'kcal', private.nutrient_num(p_nutrients, 'kcal') * p_ratio, 'protein', private.nutrient_num(p_nutrients, 'protein') * p_ratio,
    'carbs', private.nutrient_num(p_nutrients, 'carbs') * p_ratio, 'fat', private.nutrient_num(p_nutrients, 'fat') * p_ratio,
    'fibre', private.nutrient_num(p_nutrients, 'fibre') * p_ratio)
$$;

-- Stated kcal against 4P + 4C + 9F: a mismatch warns and never changes the stated value (PRD 9.1, 9.3). Beyond 20 kcal and
-- 20% of the larger figure; unavailable (false) when any of the four is unknown.
create function private.energy_mismatch(p_nutrients jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare derived numeric; stated numeric; gap numeric;
begin
  if not (private.nutrient_known(p_nutrients, 'kcal') and private.nutrient_known(p_nutrients, 'protein')
          and private.nutrient_known(p_nutrients, 'carbs') and private.nutrient_known(p_nutrients, 'fat')) then
    return false;
  end if;
  stated := private.nutrient_num(p_nutrients, 'kcal');
  derived := 4 * private.nutrient_num(p_nutrients, 'protein') + 4 * private.nutrient_num(p_nutrients, 'carbs') + 9 * private.nutrient_num(p_nutrients, 'fat');
  gap := abs(stated - derived);
  return gap > 20 and gap > 0.2 * greatest(stated, derived);
end $$;

create function private.has_energy_or_macro(p_nutrients jsonb) returns boolean language sql immutable set search_path = '' as $$
  select private.nutrient_known(p_nutrients, 'kcal') or private.nutrient_known(p_nutrients, 'protein')
      or private.nutrient_known(p_nutrients, 'carbs') or private.nutrient_known(p_nutrients, 'fat')
$$;
create function private.has_any_nutrient(p_nutrients jsonb) returns boolean language sql immutable set search_path = '' as $$
  select private.has_energy_or_macro(p_nutrients) or private.nutrient_known(p_nutrients, 'fibre')
$$;

-- The member's today, in their own time zone.
create function private.member_today() returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone p.timezone)::date from public.profiles p where p.id = (select auth.uid())
$$;

-- ---------------------------------------------------------------- portions and snapshots
-- A food version as the member may use it: the catalogue's, or their own. The version is the latest when null. The snapshot is
-- the revision as first written, plus whether the food is archived now.
create function private.food_snapshot(p_uid uuid, p_food_id uuid, p_version integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare snap jsonb;
begin
  select r.snapshot || jsonb_build_object('archived_now', f.archived, 'latest_version', f.version) into snap
    from public.food_revisions r join public.foods f on f.id = r.food_id
   where r.food_id = p_food_id and r.version = coalesce(p_version, f.version) and (f.owner_id is null or f.owner_id = p_uid);
  if snap is null then raise exception 'Food not found' using errcode = '42501'; end if;
  return snap;
end $$;

-- How much was eaten, as a fraction of the food's reference quantity: a quantity in the reference unit, or a count of one of
-- its household portions given in that unit. A unit the food does not carry (millilitres for a gram-based food, a portion in
-- another unit) is refused: the density is unknown and 1 ml is never silently 1 g.
create function private.food_amount(p_snapshot jsonb, p_amount jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  kind text; refq numeric := (p_snapshot ->> 'reference_quantity')::numeric; refu text := p_snapshot ->> 'reference_unit';
  q numeric; entry jsonb; pname text; n numeric; portion jsonb := null; unit text;
begin
  if jsonb_typeof(p_amount) is distinct from 'object' then raise exception 'Invalid amount' using errcode = '22023'; end if;
  kind := p_amount ->> 'kind';
  if kind = 'reference' then
    q := private.food_num(p_amount -> 'quantity', 'quantity', 0, null, true);
    unit := private.plan_text(p_amount -> 'unit', 'unit', 1, 20);
    if unit <> refu then raise exception 'Choose a food-specific portion or a known weight/volume' using errcode = '22023'; end if;
  elsif kind = 'portion' then
    n := private.food_num(p_amount -> 'count', 'portion count', 0, 1000, true);
    pname := private.plan_text(p_amount -> 'name', 'portion name', 1, 100);
    select e into entry from jsonb_array_elements(p_snapshot -> 'servings') e where e ->> 'name' = pname limit 1;
    if entry is null then raise exception 'This food has no such portion' using errcode = '22023'; end if;
    if entry ->> 'unit' <> refu then raise exception 'Choose a food-specific portion or a known weight/volume' using errcode = '22023'; end if;
    q := n * (entry ->> 'quantity')::numeric;
    portion := jsonb_build_object('name', pname, 'count', n, 'quantity', (entry ->> 'quantity')::numeric, 'unit', entry ->> 'unit');
  else
    raise exception 'Invalid amount' using errcode = '22023';
  end if;
  if q <= 0 or q > (case when refu = 'serving' then 1000 else 100000 end) then raise exception 'Invalid portion' using errcode = '22023'; end if;
  return jsonb_build_object('ratio', q / refq, 'quantity', q, 'unit', refu, 'portion', portion);
end $$;

-- The five nutrients and the amount of a food, scaled; ingredient and meal snapshots both use it.
create function private.food_scaled(p_snapshot jsonb, p_amount jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare a jsonb := private.food_amount(p_snapshot, p_amount);
begin
  return a || jsonb_build_object('nutrients', private.scale_nutrients(p_snapshot -> 'nutrients', (a ->> 'ratio')::numeric));
end $$;

-- Warnings the member should see; never errors.
create function private.food_warnings(p_nutrients jsonb, p_incomplete boolean default false) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(w), '[]'::jsonb) from (
    select 'energy_mismatch' w where private.energy_mismatch(p_nutrients)
    union all select 'incomplete_nutrition' where coalesce(p_incomplete, false)
  ) s
$$;
create function private.with_warnings(p_result jsonb, p_warnings jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_array_length(p_warnings) = 0 then p_result else p_result || jsonb_build_object('warnings', p_warnings) end
$$;

-- ---------------------------------------------------------------- foods
create function private.food_save(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := p_payload -> 'food'; current public.foods; n jsonb; nm text; v_aliases text[]; v_brand text; refq numeric; refu text;
  v_servings jsonb; v_source text; portion jsonb; ver_out integer;
begin
  if jsonb_typeof(d) is distinct from 'object' or private.plan_uuid(d -> 'id', 'food id') <> p_eid then raise exception 'Invalid food' using errcode = '22023'; end if;
  nm := private.plan_text(d -> 'name', 'name', 1, 100);
  if jsonb_typeof(d -> 'aliases') is distinct from 'array' or jsonb_array_length(d -> 'aliases') > 50 then raise exception 'Invalid aliases' using errcode = '22023'; end if;
  select coalesce(array_agg(private.plan_text(a, 'alias', 1, 100)), '{}') into v_aliases from jsonb_array_elements(d -> 'aliases') a;
  if jsonb_typeof(d -> 'brand') is distinct from 'string' or length(d ->> 'brand') > 100 then raise exception 'Invalid brand' using errcode = '22023'; end if;
  v_brand := d ->> 'brand';
  refq := private.food_num(d -> 'referenceQuantity', 'reference quantity', 0, 100000, true);
  refu := private.plan_text(d -> 'referenceUnit', 'reference unit', 1, 20);
  if refu not in ('g', 'ml', 'serving') or (refu = 'serving' and refq > 1000) then raise exception 'Invalid reference unit' using errcode = '22023'; end if;
  n := private.food_nutrients(d -> 'nutrients', 'nutrients');
  if not private.has_energy_or_macro(n) then raise exception 'Give kcal or at least one macro' using errcode = '22023'; end if;
  v_servings := d -> 'servings';
  if jsonb_typeof(v_servings) is distinct from 'array' or jsonb_array_length(v_servings) > 50 then raise exception 'Invalid portions' using errcode = '22023'; end if;
  for portion in select e from jsonb_array_elements(v_servings) e loop
    if jsonb_typeof(portion) is distinct from 'object' or exists (select 1 from jsonb_object_keys(portion) key where key <> all (array['name', 'quantity', 'unit'])) then
      raise exception 'Invalid portion' using errcode = '22023';
    end if;
    perform private.plan_text(portion -> 'name', 'portion name', 1, 100);
    perform private.food_num(portion -> 'quantity', 'portion quantity', 0, 100000, true);
    if private.plan_text(portion -> 'unit', 'portion unit', 1, 20) not in ('g', 'ml', 'serving') then raise exception 'Invalid portion unit' using errcode = '22023'; end if;
  end loop;
  if (select count(*) <> count(distinct e ->> 'name') from jsonb_array_elements(v_servings) e) then raise exception 'Portion names must differ' using errcode = '22023'; end if;
  v_source := coalesce(d ->> 'source', '');
  if jsonb_typeof(d -> 'source') is distinct from 'string' or length(v_source) > 2000 then raise exception 'Invalid source' using errcode = '22023'; end if;

  select * into current from public.foods where id = p_eid for update;
  if not found then
    if p_base <> 0 then raise exception 'Food not found' using errcode = '42501'; end if;
    insert into public.foods(id, owner_id, name, aliases, brand, reference_quantity, reference_unit, nutrients, servings, source, source_version, archived, version)
    values (p_eid, p_uid, nm, v_aliases, v_brand, refq, refu, n, v_servings, v_source, 'member:v1', false, 1);
    ver_out := 1;
  else
    if current.owner_id is distinct from p_uid then
      if p_base = 0 then raise exception 'Food already exists' using errcode = '40001'; end if;
      raise exception 'Food not found' using errcode = '42501';
    end if;
    if p_base = 0 then raise exception 'Food already exists' using errcode = '40001'; end if;
    if current.version <> p_base then raise exception 'Food changed; review the current version' using errcode = '40001'; end if;
    if (current.name, current.aliases, current.brand, current.reference_quantity, current.reference_unit, current.nutrients, current.servings, current.source)
       is not distinct from (nm, v_aliases, v_brand, refq, refu, n, v_servings, v_source) then
      ver_out := current.version;  -- nothing changed: the same version, no conflict and no empty revision
    else
      update public.foods set name = nm, aliases = v_aliases, brand = v_brand, reference_quantity = refq, reference_unit = refu,
        nutrients = n, servings = v_servings, source = v_source, version = current.version + 1 where id = p_eid;
      ver_out := current.version + 1;
    end if;
  end if;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', ver_out), private.food_warnings(n));
end $$;

create function private.food_archive(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare want boolean := private.food_bool(p_payload -> 'archived', 'archived'); current public.foods;
begin
  select * into current from public.foods where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Food not found' using errcode = '42501'; end if;
  if current.version <> p_base then raise exception 'Food changed; review the current version' using errcode = '40001'; end if;
  update public.foods set archived = want where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', current.version);
end $$;

-- ---------------------------------------------------------------- recipes
create function private.recipe_save(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := p_payload -> 'recipe'; current public.recipes; nm text; yield_n numeric; cooked jsonb; v_notes text; ing jsonb; snap jsonb; scaled jsonb;
  items jsonb := '[]'::jsonb; ids uuid[] := '{}'; iid uuid; fid uuid; fver integer; k text; vals numeric; totals jsonb := '{}'::jsonb; per jsonb;
  unk boolean; any_unknown boolean := false; ver_out integer;
begin
  if jsonb_typeof(d) is distinct from 'object' or private.plan_uuid(d -> 'id', 'recipe id') <> p_eid then raise exception 'Invalid recipe' using errcode = '22023'; end if;
  nm := private.plan_text(d -> 'name', 'name', 1, 100);
  yield_n := private.food_num(d -> 'yieldServings', 'yield', 0, 1000, true);
  cooked := case when d -> 'cookedYield' is null or jsonb_typeof(d -> 'cookedYield') = 'null' then null else d -> 'cookedYield' end;
  if cooked is not null then
    if jsonb_typeof(cooked) is distinct from 'object' then raise exception 'Invalid cooked yield' using errcode = '22023'; end if;
    perform private.food_num(cooked -> 'quantity', 'cooked yield', 0, 100000, true);
    if private.plan_text(cooked -> 'unit', 'cooked yield unit', 1, 20) not in ('g', 'ml') then raise exception 'Invalid cooked yield unit' using errcode = '22023'; end if;
    cooked := jsonb_build_object('quantity', cooked -> 'quantity', 'unit', cooked -> 'unit');
  end if;
  if jsonb_typeof(d -> 'notes') is distinct from 'string' or length(d ->> 'notes') > 2000 then raise exception 'Invalid notes' using errcode = '22023'; end if;
  v_notes := d ->> 'notes';
  if jsonb_typeof(d -> 'ingredients') is distinct from 'array' or jsonb_array_length(d -> 'ingredients') not between 1 and 100 then raise exception 'Invalid ingredients' using errcode = '22023'; end if;

  for ing in select e from jsonb_array_elements(d -> 'ingredients') e loop
    if jsonb_typeof(ing) is distinct from 'object' then raise exception 'Invalid ingredient' using errcode = '22023'; end if;
    iid := private.plan_uuid(ing -> 'id', 'ingredient id');
    if iid = any (ids) then raise exception 'Ingredient ids must differ' using errcode = '22023'; end if;
    ids := array_append(ids, iid);
    fid := private.plan_uuid(ing -> 'foodId', 'food id');
    fver := case when ing -> 'foodVersion' is null or jsonb_typeof(ing -> 'foodVersion') = 'null' then null else private.plan_int(ing -> 'foodVersion', 'food version', null) end;
    snap := private.food_snapshot(p_uid, fid, fver);
    if (snap ->> 'archived_now')::boolean then raise exception 'An archived food cannot be an ingredient' using errcode = '22023'; end if;
    scaled := private.food_scaled(snap, ing -> 'amount');
    items := items || jsonb_build_array(jsonb_build_object('id', iid, 'foodId', fid, 'foodVersion', (snap ->> 'version')::integer, 'name', snap ->> 'name',
      'amount', case when ing -> 'amount' ->> 'kind' = 'portion' then jsonb_build_object('kind', 'portion', 'name', ing -> 'amount' -> 'name', 'count', ing -> 'amount' -> 'count') else jsonb_build_object('kind', 'reference', 'quantity', ing -> 'amount' -> 'quantity', 'unit', ing -> 'amount' -> 'unit') end, 'quantity', scaled -> 'quantity', 'unit', scaled -> 'unit', 'portion', scaled -> 'portion', 'nutrients', scaled -> 'nutrients'));
  end loop;

  -- A value any ingredient lacks is unknown for the recipe, never a quiet partial sum (PRD 9.2); per serving = total / yield.
  per := '{}'::jsonb;
  foreach k in array array['kcal', 'protein', 'carbs', 'fat', 'fibre'] loop
    select bool_or(not private.nutrient_known(e -> 'nutrients', k)), sum(private.nutrient_num(e -> 'nutrients', k))
      into unk, vals from jsonb_array_elements(items) e;
    if unk then any_unknown := true; per := per || jsonb_build_object(k, null); else per := per || jsonb_build_object(k, vals / yield_n); end if;
  end loop;

  select * into current from public.recipes where id = p_eid for update;
  if not found then
    if p_base <> 0 then raise exception 'Recipe not found' using errcode = '42501'; end if;
    insert into public.recipes(id, owner_id, version, name, yield_servings, cooked_yield, ingredients, nutrients, incomplete, notes, archived)
    values (p_eid, p_uid, 1, nm, yield_n, cooked, items, per, any_unknown, v_notes, false);
    ver_out := 1;
  else
    if current.owner_id <> p_uid then
      if p_base = 0 then raise exception 'Recipe already exists' using errcode = '40001'; end if;
      raise exception 'Recipe not found' using errcode = '42501';
    end if;
    if p_base = 0 then raise exception 'Recipe already exists' using errcode = '40001'; end if;
    if current.version <> p_base then raise exception 'Recipe changed; review the current version' using errcode = '40001'; end if;
    update public.recipes set version = current.version + 1, name = nm, yield_servings = yield_n, cooked_yield = cooked, ingredients = items,
      nutrients = per, incomplete = any_unknown, notes = v_notes, updated_at = now() where id = p_eid;
    ver_out := current.version + 1;
  end if;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', ver_out), private.food_warnings('{}'::jsonb, any_unknown));
end $$;

create function private.recipe_archive(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare want boolean := private.food_bool(p_payload -> 'archived', 'archived'); current public.recipes;
begin
  select * into current from public.recipes where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Recipe not found' using errcode = '42501'; end if;
  if current.version <> p_base then raise exception 'Recipe changed; review the current version' using errcode = '40001'; end if;
  update public.recipes set archived = want, updated_at = now() where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', current.version);
end $$;

-- ---------------------------------------------------------------- meal items
-- What a meal draft stands for, resolved on the server: its label, source, version, amount and nutrients. `p_stored` is the
-- row being edited, or null for a new item.
create function private.meal_resolve(p_uid uuid, p_meal jsonb, p_stored public.meal_items) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  src text := p_meal ->> 'source'; n jsonb; snap jsonb; scaled jsonb; fid uuid; rid uuid; ver integer; recipe public.recipes; rrow jsonb;
  amount jsonb := p_meal -> 'amount'; q numeric; u text; servings numeric; cooked jsonb;
begin
  if src = 'quick' then
    if p_stored.id is not null and (p_stored.food_id is not null or p_stored.recipe_id is not null) then raise exception 'The source of a meal item cannot change' using errcode = '22023'; end if;
    n := private.food_nutrients(p_meal -> 'nutrients', 'nutrients');
    if not private.has_any_nutrient(n) then raise exception 'Give at least one value' using errcode = '22023'; end if;
    return jsonb_build_object('label', private.plan_text(p_meal -> 'label', 'label', 1, 100), 'foodId', null, 'foodVersion', null, 'recipeId', null,
      'recipeVersion', null, 'quantity', 1, 'unit', 'serving', 'portion', null, 'nutrients', n, 'source', 'member-quick-add:v1', 'estimate', true);
  elsif src = 'food' then
    fid := private.plan_uuid(p_meal -> 'foodId', 'food id');
    if p_stored.id is not null and p_stored.food_id is distinct from fid then raise exception 'The source of a meal item cannot change' using errcode = '22023'; end if;
    ver := case when p_meal -> 'foodVersion' is null or jsonb_typeof(p_meal -> 'foodVersion') = 'null' then p_stored.food_version
               else private.plan_int(p_meal -> 'foodVersion', 'food version', null) end;
    snap := private.food_snapshot(p_uid, fid, ver);
    if (snap ->> 'archived_now')::boolean and (p_stored.id is null or ver is distinct from p_stored.food_version) then
      raise exception 'This food is archived; restore it to log it' using errcode = '22023';
    end if;
    scaled := private.food_scaled(snap, amount);
    return jsonb_build_object('label', snap ->> 'name', 'foodId', fid, 'foodVersion', (snap ->> 'version')::integer, 'recipeId', null, 'recipeVersion', null,
      'quantity', scaled -> 'quantity', 'unit', scaled -> 'unit', 'portion', scaled -> 'portion', 'nutrients', scaled -> 'nutrients',
      'source', (snap ->> 'source') || ':' || (snap ->> 'source_version'), 'estimate', false);
  elsif src = 'recipe' then
    rid := private.plan_uuid(p_meal -> 'recipeId', 'recipe id');
    if p_stored.id is not null and p_stored.recipe_id is distinct from rid then raise exception 'The source of a meal item cannot change' using errcode = '22023'; end if;
    ver := case when p_meal -> 'recipeVersion' is null or jsonb_typeof(p_meal -> 'recipeVersion') = 'null' then p_stored.recipe_version
               else private.plan_int(p_meal -> 'recipeVersion', 'recipe version', null) end;
    select * into recipe from public.recipes where id = rid and owner_id = p_uid;
    if not found then raise exception 'Recipe not found' using errcode = '42501'; end if;
    select r.snapshot into rrow from public.recipe_revisions r where r.recipe_id = rid and r.version = coalesce(ver, recipe.version) and r.owner_id = p_uid;
    if rrow is null then raise exception 'Recipe not found' using errcode = '42501'; end if;
    if recipe.archived and (p_stored.id is null or ver is distinct from p_stored.recipe_version) then
      raise exception 'This recipe is archived; restore it to log it' using errcode = '22023';
    end if;
    if jsonb_typeof(amount) is distinct from 'object' or amount ->> 'kind' is distinct from 'reference' then raise exception 'Log a recipe by servings or cooked weight' using errcode = '22023'; end if;
    q := private.food_num(amount -> 'quantity', 'quantity', 0, 100000, true);
    u := private.plan_text(amount -> 'unit', 'unit', 1, 20);
    cooked := rrow -> 'cooked_yield';
    if u = 'serving' then
      if q > 1000 then raise exception 'Invalid portion' using errcode = '22023'; end if;
      servings := q;
    elsif jsonb_typeof(cooked) = 'object' and u = cooked ->> 'unit' then
      servings := q / (cooked ->> 'quantity')::numeric * (rrow ->> 'yield_servings')::numeric;
      if servings > 1000 then raise exception 'Invalid portion' using errcode = '22023'; end if;
    else
      raise exception 'Choose servings or the recipe cooked weight or volume' using errcode = '22023';
    end if;
    return jsonb_build_object('label', rrow ->> 'name', 'foodId', null, 'foodVersion', null, 'recipeId', rid, 'recipeVersion', (rrow ->> 'version')::integer,
      'quantity', q, 'unit', u, 'portion', null, 'nutrients', private.scale_nutrients(rrow -> 'nutrients', servings),
      'source', 'recipe:v' || (rrow ->> 'version'), 'estimate', false);
  end if;
  raise exception 'Invalid meal source' using errcode = '22023';
end $$;

create function private.meal_save(p_uid uuid, p_eid uuid, p_base integer, p_kind text, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m jsonb := p_payload -> 'meal'; stored public.meal_items; r jsonb; v_category text; tz text; consumed timestamptz; local_day date; n jsonb; rev integer;
begin
  if jsonb_typeof(m) is distinct from 'object' or private.plan_uuid(m -> 'id', 'meal id') <> p_eid then raise exception 'Invalid meal' using errcode = '22023'; end if;
  v_category := private.plan_text(m -> 'category', 'category', 1, 100);
  tz := private.food_zone(m -> 'timezone', 'time zone');
  if jsonb_typeof(m -> 'consumedAt') is distinct from 'string' then raise exception 'Invalid time' using errcode = '22023'; end if;
  begin
    consumed := (m ->> 'consumedAt')::timestamptz;
  exception when others then raise exception 'Invalid time' using errcode = '22023';
  end;
  local_day := private.food_date(m -> 'localDate', 'date');
  if p_kind = 'meal.log' then
    if p_base <> 0 then raise exception 'Invalid operation' using errcode = '22023'; end if;
    if exists (select 1 from public.meal_items where id = p_eid) then raise exception 'Meal item already exists' using errcode = '40001'; end if;
    r := private.meal_resolve(p_uid, m, null);
    n := r -> 'nutrients';
    insert into public.meal_items(id, owner_id, label, food_id, food_version, recipe_id, recipe_version, quantity, unit, portion, kcal, protein, carbs, fat, fibre,
      category, consumed_at, local_date, timezone, source, confirmed, estimate, revision)
    values (p_eid, p_uid, r ->> 'label', (r ->> 'foodId')::uuid, (r ->> 'foodVersion')::integer, (r ->> 'recipeId')::uuid, (r ->> 'recipeVersion')::integer,
      (r ->> 'quantity')::numeric, r ->> 'unit', nullif(r -> 'portion', 'null'::jsonb), private.nutrient_num(n, 'kcal'), private.nutrient_num(n, 'protein'),
      private.nutrient_num(n, 'carbs'), private.nutrient_num(n, 'fat'), private.nutrient_num(n, 'fibre'), v_category, consumed, local_day, tz, r ->> 'source',
      true, (r ->> 'estimate')::boolean, 1);
    rev := 1;
  else
    select * into stored from public.meal_items where id = p_eid and owner_id = p_uid for update;
    if not found then raise exception 'Meal item not found' using errcode = '42501'; end if;
    if stored.revision <> p_base then raise exception 'Meal item changed; review the current version' using errcode = '40001'; end if;
    if stored.deleted_at is not null then raise exception 'A deleted meal item cannot be edited; restore it first' using errcode = '40001'; end if;
    r := private.meal_resolve(p_uid, m, stored);
    n := r -> 'nutrients';
    update public.meal_items set label = r ->> 'label', food_version = (r ->> 'foodVersion')::integer, recipe_version = (r ->> 'recipeVersion')::integer,
      quantity = (r ->> 'quantity')::numeric, unit = r ->> 'unit', portion = nullif(r -> 'portion', 'null'::jsonb), kcal = private.nutrient_num(n, 'kcal'),
      protein = private.nutrient_num(n, 'protein'), carbs = private.nutrient_num(n, 'carbs'), fat = private.nutrient_num(n, 'fat'),
      fibre = private.nutrient_num(n, 'fibre'), category = v_category, consumed_at = consumed, local_date = local_day, timezone = tz, source = r ->> 'source',
      estimate = (r ->> 'estimate')::boolean, revision = stored.revision + 1
     where id = p_eid;
    rev := stored.revision + 1;
  end if;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', rev), case when r ->> 'source' = 'member-quick-add:v1' then private.food_warnings(n) else '[]'::jsonb end);
end $$;

create function private.meal_state(p_uid uuid, p_eid uuid, p_base integer, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare stored public.meal_items;
begin
  select * into stored from public.meal_items where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Meal item not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Meal item changed; review the current version' using errcode = '40001'; end if;
  if p_kind = 'meal.delete' then
    if stored.deleted_at is not null then raise exception 'Meal item already deleted' using errcode = '40001'; end if;
    update public.meal_items set deleted_at = now(), revision = stored.revision + 1 where id = p_eid;
  else
    if stored.deleted_at is null then raise exception 'Meal item is not deleted' using errcode = '40001'; end if;
    update public.meal_items set deleted_at = null, revision = stored.revision + 1 where id = p_eid;
  end if;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;

-- ---------------------------------------------------------------- copy
-- Copies a meal (one category) or a whole day (category null) onto a destination date, appending to what is there and never
-- overwriting. Each copy is a new confirmed item with its own id, derived from the operation and the source item so a retried
-- operation never doubles an entry, and with provenance in copied_from. The category is kept (or set) and the time of day is
-- kept in the destination time zone. A deleted item is not copied. Only confirmed items exist in this table, so no unconfirmed
-- proposal or raw photo can be copied.
create function private.copied_item_id(p_operation uuid, p_source uuid) returns uuid language sql immutable set search_path = '' as $$
  select (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 14, 3) || '-8' || substr(h, 18, 3) || '-' || substr(h, 21, 12))::uuid
    from (select md5(p_operation::text || ':' || p_source::text) h) s
$$;

create function private.meal_copy(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sd date; dd date; sc text; dc text; tz text; src public.meal_items; ids uuid[] := '{}'; moment timestamptz; has_dest boolean; new_id uuid;
begin
  if p_base <> 0 then raise exception 'Invalid operation' using errcode = '22023'; end if;
  sd := private.food_date(p_payload -> 'sourceDate', 'source date');
  dd := private.food_date(p_payload -> 'destinationDate', 'destination date');
  sc := case when p_payload -> 'sourceCategory' is null or jsonb_typeof(p_payload -> 'sourceCategory') = 'null' then null else private.plan_text(p_payload -> 'sourceCategory', 'source category', 1, 100) end;
  dc := case when p_payload -> 'destinationCategory' is null or jsonb_typeof(p_payload -> 'destinationCategory') = 'null' then null else private.plan_text(p_payload -> 'destinationCategory', 'destination category', 1, 100) end;
  tz := private.food_zone(p_payload -> 'timezone', 'time zone');
  if not exists (select 1 from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc)) then
    raise exception 'Nothing to copy' using errcode = '22023';
  end if;
  if (select count(*) from public.meal_items where owner_id = p_uid and local_date = dd and deleted_at is null)
     + (select count(*) from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc)) > 500 then
    raise exception 'A day holds at most 500 meal items' using errcode = '22023';
  end if;
  has_dest := exists (select 1 from public.meal_items where owner_id = p_uid and local_date = dd and deleted_at is null and (dc is null or category = dc));
  for src in select * from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc) order by consumed_at, id loop
    new_id := private.copied_item_id(p_oid, src.id);
    moment := (dd + (src.consumed_at at time zone src.timezone)::time)::timestamp at time zone tz;
    insert into public.meal_items(id, owner_id, label, food_id, food_version, recipe_id, recipe_version, quantity, unit, portion, kcal, protein, carbs, fat, fibre,
      category, consumed_at, local_date, timezone, source, confirmed, estimate, revision, copied_from)
    values (new_id, p_uid, src.label, src.food_id, src.food_version, src.recipe_id, src.recipe_version, src.quantity, src.unit, src.portion, src.kcal, src.protein,
      src.carbs, src.fat, src.fibre, coalesce(dc, src.category), moment, (moment at time zone tz)::date, tz, src.source, true, src.estimate, 1, src.id);
    ids := array_append(ids, new_id);
  end loop;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', 1, 'itemIds', to_jsonb(ids)),
    case when has_dest then '["destination_has_entries"]'::jsonb else '[]'::jsonb end);
end $$;

-- ---------------------------------------------------------------- favourites
create function private.favourite_set(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare subject text := private.plan_text(p_payload -> 'subject', 'subject', 1, 20); want boolean := private.food_bool(p_payload -> 'favourite', 'favourite');
begin
  if p_base <> 0 or subject not in ('food', 'recipe') then raise exception 'Invalid operation' using errcode = '22023'; end if;
  if subject = 'food' and not exists (select 1 from public.foods where id = p_eid and (owner_id is null or owner_id = p_uid)) then raise exception 'Food not found' using errcode = '42501'; end if;
  if subject = 'recipe' and not exists (select 1 from public.recipes where id = p_eid and owner_id = p_uid) then raise exception 'Recipe not found' using errcode = '42501'; end if;
  if want then
    insert into public.food_favourites(owner_id, kind, subject_id) values (p_uid, subject, p_eid) on conflict do nothing;
  else
    delete from public.food_favourites where owner_id = p_uid and kind = subject and subject_id = p_eid;
  end if;
  return jsonb_build_object('id', p_eid, 'revision', 1);
end $$;

-- ---------------------------------------------------------------- targets
-- Effective-dated targets (PRD 9.3). The default date is today. A date before today (a backdated target) and a second target
-- on the same date each need an explicit confirmation, after the member has seen target_preview_v1. Replacing keeps the row's
-- id and counts a revision. A target never touches logged intake.
create function private.target_save(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t jsonb := p_payload -> 'target'; ed date; t_kcal numeric; t_protein numeric; t_carbs numeric; t_fat numeric; t_fibre numeric; meth text; do_replace boolean; do_backdate boolean;
  existing public.nutrition_targets; n jsonb; stored_id uuid; revision integer;
begin
  if p_base <> 0 or jsonb_typeof(t) is distinct from 'object' or private.plan_uuid(t -> 'id', 'target id') <> p_eid then raise exception 'Invalid target' using errcode = '22023'; end if;
  do_replace := private.food_bool(p_payload -> 'replace', 'replace');
  do_backdate := private.food_bool(p_payload -> 'confirmBackdate', 'confirmBackdate');
  ed := private.food_date(t -> 'effectiveDate', 'effective date');
  if ed < date '2000-01-01' or ed > date '2100-01-01' then raise exception 'Invalid effective date' using errcode = '22023'; end if;
  t_kcal := private.food_num_or_null(t -> 'kcal', 'kcal', 0, 1000000000, true);
  t_protein := private.food_num_or_null(t -> 'protein', 'protein', 0, 1000000000);
  t_carbs := private.food_num_or_null(t -> 'carbs', 'carbs', 0, 1000000000);
  t_fat := private.food_num_or_null(t -> 'fat', 'fat', 0, 1000000000);
  t_fibre := private.food_num_or_null(t -> 'fibre', 'fibre', 0, 1000000000);
  if t_kcal is null and t_protein is null and t_carbs is null and t_fat is null and t_fibre is null then raise exception 'Give at least one target' using errcode = '22023'; end if;
  meth := private.plan_text(t -> 'method', 'method', 1, 20);
  if meth not in ('manual', 'estimate') then raise exception 'Invalid method' using errcode = '22023'; end if;
  n := jsonb_build_object('kcal', t_kcal, 'protein', t_protein, 'carbs', t_carbs, 'fat', t_fat, 'fibre', t_fibre);
  select * into existing from public.nutrition_targets where owner_id = p_uid and effective_date = ed for update;
  if found and not do_replace then raise exception 'A target already starts on this date; confirm to replace it' using errcode = '40001'; end if;
  if ed < private.member_today() and not do_backdate then raise exception 'This target starts before today; confirm to backdate it' using errcode = '40001'; end if;
  if found then
    update public.nutrition_targets set kcal = t_kcal, protein = t_protein, carbs = t_carbs, fat = t_fat,
      fibre = t_fibre, method = meth, revision = existing.revision + 1 where id = existing.id;
    stored_id := existing.id; revision := existing.revision + 1;
  else
    if exists (select 1 from public.nutrition_targets where id = p_eid) then raise exception 'Target already exists' using errcode = '40001'; end if;
    insert into public.nutrition_targets(id, owner_id, effective_date, kcal, protein, carbs, fat, fibre, method, revision)
    values (p_eid, p_uid, ed, t_kcal, t_protein, t_carbs, t_fat, t_fibre, meth, 1);
    stored_id := p_eid; revision := 1;
  end if;
  return private.with_warnings(jsonb_build_object('id', stored_id, 'revision', revision), private.food_warnings(n));
end $$;

-- ---------------------------------------------------------------- the command entry point
create function private.apply_food_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); oid uuid; eid uuid; base integer; kind text; payload jsonb; fingerprint text;
  previous public.mutation_outcomes; result jsonb; dep text;
begin
  if uid is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  begin
    oid := (p_operation ->> 'id')::uuid; eid := (p_operation ->> 'entityId')::uuid; base := (p_operation ->> 'baseRevision')::integer;
    if (p_operation ->> 'ownerId')::uuid is distinct from uid then raise exception 'Active verified account required' using errcode = '42501'; end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid operation' using errcode = '22023';
  end;
  kind := p_operation ->> 'kind'; payload := p_operation -> 'payload';
  if length(p_operation::text) > 1000000
     or jsonb_typeof(coalesce(p_operation -> 'dependencies', '[]'::jsonb)) is distinct from 'array'
     or jsonb_array_length(coalesce(p_operation -> 'dependencies', '[]'::jsonb)) > 50 then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  if oid is null or eid is null or base is null or base < 0 or kind is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  fingerprint := md5(jsonb_build_object('entity', eid, 'kind', kind, 'base', base, 'payload', payload)::text);
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select * into previous from public.mutation_outcomes where id = oid;
  if found then
    if previous.owner_id <> uid or previous.request_hash <> fingerprint then raise exception 'Operation ID reused with different input' using errcode = '22023'; end if;
    return previous.result;
  end if;
  for dep in select jsonb_array_elements_text(coalesce(p_operation -> 'dependencies', '[]'::jsonb)) loop
    if not exists (select 1 from public.mutation_outcomes where id = dep::uuid and owner_id = uid) then raise exception 'Operation dependency pending' using errcode = '40001'; end if;
  end loop;
  if kind = 'food.save' then result := private.food_save(uid, eid, base, payload);
  elsif kind = 'food.archive' then result := private.food_archive(uid, eid, base, payload);
  elsif kind = 'recipe.save' then result := private.recipe_save(uid, eid, base, payload);
  elsif kind = 'recipe.archive' then result := private.recipe_archive(uid, eid, base, payload);
  elsif kind in ('meal.log', 'meal.edit') then result := private.meal_save(uid, eid, base, kind, payload);
  elsif kind in ('meal.delete', 'meal.restore') then result := private.meal_state(uid, eid, base, kind);
  elsif kind = 'meal.copy' then result := private.meal_copy(uid, oid, eid, base, payload);
  elsif kind = 'favourite.set' then result := private.favourite_set(uid, eid, base, payload);
  elsif kind = 'target.save' then result := private.target_save(uid, eid, base, payload);
  else raise exception 'Unsupported operation' using errcode = '22023';
  end if;
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);
  return result;
end $$;

-- MB-2's router, with the food kinds added. The session and plan routes are unchanged.
create or replace function private.apply_member_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare kind text := p_operation ->> 'kind';
begin
  if kind in ('exercise.save', 'exercise.archive', 'programme.create', 'programme.update', 'programme.archive', 'programme.restore',
              'day.save', 'day.move', 'day.remove', 'prescription.save', 'prescription.move', 'prescription.remove') then
    return private.apply_plan_operation(p_operation);
  elsif kind = 'programme.save' then
    return private.apply_programme_save(p_operation);
  elsif kind in ('food.save', 'food.archive', 'recipe.save', 'recipe.archive', 'meal.log', 'meal.edit', 'meal.delete', 'meal.restore', 'meal.copy',
                 'favourite.set', 'target.save') then
    return private.apply_food_operation(p_operation);
  elsif kind in ('session.create', 'session.update', 'session.finish', 'session.delete', 'session.restore', 'set.commit', 'set.edit',
                 'set.delete', 'set.restore') then
    return private.apply_member_operation_sessions(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------- reads (invoker over RLS)
create function private.meal_json(m public.meal_items) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'label', m.label, 'category', m.category, 'consumedAt', m.consumed_at, 'localDate', m.local_date,
    'timezone', m.timezone, 'quantity', m.quantity, 'unit', m.unit,
    'nutrients', jsonb_build_object('kcal', m.kcal, 'protein', m.protein, 'carbs', m.carbs, 'fat', m.fat, 'fibre', m.fibre),
    'source', m.source, 'estimate', m.estimate, 'foodId', m.food_id, 'foodVersion', m.food_version, 'recipeId', m.recipe_id,
    'recipeVersion', m.recipe_version, 'portion', m.portion, 'copiedFrom', m.copied_from, 'revision', m.revision)
$$;

-- Foods and recipes as one searchable list, under the caller's own row-level security.
create view private.food_items with (security_invoker = true) as
  select 'food'::text as kind, f.id, f.version, f.name, f.aliases, f.brand, f.reference_quantity, f.reference_unit, f.nutrients, f.servings, f.source,
         f.source_version, f.owner_id, f.archived, false as incomplete, null::numeric as yield_servings, null::jsonb as cooked_yield
    from public.foods f
  union all
  select 'recipe', r.id, r.version, r.name, '{}'::text[], '', 1, 'serving', r.nutrients, '[]'::jsonb, 'recipe', r.version::text, r.owner_id, r.archived,
         r.incomplete, r.yield_servings, r.cooked_yield
    from public.recipes r;
revoke all on private.food_items from public, anon, authenticated;
grant select on private.food_items to authenticated;

create function private.food_item_json(i private.food_items) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('kind', i.kind, 'id', i.id, 'version', i.version, 'name', i.name, 'aliases', to_jsonb(i.aliases), 'brand', i.brand,
    'referenceQuantity', i.reference_quantity, 'referenceUnit', i.reference_unit, 'nutrients', i.nutrients, 'servings', i.servings, 'source', i.source,
    'sourceVersion', i.source_version, 'ownerId', i.owner_id, 'archived', i.archived, 'incomplete', i.incomplete, 'yieldServings', i.yield_servings,
    'cookedYield', i.cooked_yield,
    'favourite', exists (select 1 from public.food_favourites ff where ff.owner_id = (select auth.uid()) and ff.kind = i.kind and ff.subject_id = i.id))
$$;

-- Ranks private foods and recipes first, then exact names and aliases, then prefixes, then other matches, and global foods after
-- the member's own. Matching is case-insensitive and a wildcard in the text is literal.
create function public.search_foods_v1(p_query text default null, p_kind text default 'all', p_scope text default 'all', p_archived text default 'exclude',
  p_limit integer default 50) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare pattern text; q text := lower(btrim(coalesce(p_query, ''))); result jsonb;
begin
  if length(coalesce(p_query, '')) > 100 or p_kind is null or p_kind not in ('all', 'food', 'recipe') or p_scope is null or p_scope not in ('all', 'mine', 'catalogue')
     or p_archived is null or p_archived not in ('exclude', 'include', 'only') or p_limit is null or p_limit not between 1 and 200 then
    raise exception 'Invalid search' using errcode = '22023';
  end if;
  pattern := case when q = '' then null else '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  select coalesce(jsonb_agg(private.food_item_json(s.i) order by s.rank, lower((s.i).name), (s.i).id), '[]'::jsonb) into result from (
    select i, (case when i.owner_id is not null then 0 else 3 end) + case
        when q = '' then 2
        when lower(i.name) = q or exists (select 1 from unnest(i.aliases) a where lower(a) = q) then 0
        when starts_with(lower(i.name), q) or exists (select 1 from unnest(i.aliases) a where starts_with(lower(a), q)) then 1
        else 2 end as rank
      from private.food_items i
     where (pattern is null or lower(i.name) like pattern escape '\' or exists (select 1 from unnest(i.aliases) a where lower(a) like pattern escape '\'))
       and (p_kind = 'all' or i.kind = p_kind)
       and (p_scope = 'all' or (p_scope = 'mine' and i.owner_id is not null) or (p_scope = 'catalogue' and i.owner_id is null))
       and (p_archived = 'include' or (p_archived = 'exclude' and not i.archived) or (p_archived = 'only' and i.archived))
     order by 2, lower(i.name), i.id limit p_limit
  ) s;
  return result;
end $$;

create function public.list_favourites_v1() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(private.food_item_json(i) order by f.created_at desc, i.id), '[]'::jsonb)
    from public.food_favourites f join private.food_items i on i.kind = f.kind and i.id = f.subject_id
$$;

-- The latest distinct things the member logged, to reuse: reusing one still needs its own consumption Save.
create function public.recent_items_v1(p_limit integer default 20) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(row_json order by used desc, key), '[]'::jsonb) into result from (
    select * from (
      select distinct on (key) key, m.consumed_at as used,
        jsonb_build_object('kind', case when m.food_id is not null then 'food' when m.recipe_id is not null then 'recipe' else 'quick' end,
          'foodId', m.food_id, 'recipeId', m.recipe_id, 'label', m.label,
          'nutrients', jsonb_build_object('kcal', m.kcal, 'protein', m.protein, 'carbs', m.carbs, 'fat', m.fat, 'fibre', m.fibre),
          'quantity', m.quantity, 'unit', m.unit, 'portion', m.portion, 'category', m.category, 'lastUsedAt', m.consumed_at) as row_json
      from (select m.*, coalesce(m.food_id::text, m.recipe_id::text, 'quick:' || lower(m.label)) as key from public.meal_items m where m.deleted_at is null) m
      order by key, m.consumed_at desc, m.id
    ) latest order by used desc, key limit p_limit
  ) page;
  return result;
end $$;

create function public.copy_preview_v1(p_source_date date, p_source_category text default null, p_destination_date date default null,
  p_destination_category text default null, p_timezone text default 'Asia/Kolkata') returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare src jsonb; dest jsonb;
begin
  if p_source_date is null or p_destination_date is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Invalid copy' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(private.meal_json(m) order by m.consumed_at, m.id), '[]'::jsonb) into src from public.meal_items m
   where m.local_date = p_source_date and m.deleted_at is null and (p_source_category is null or m.category = p_source_category);
  select coalesce(jsonb_agg(private.meal_json(m) order by m.consumed_at, m.id), '[]'::jsonb) into dest from public.meal_items m
   where m.local_date = p_destination_date and m.deleted_at is null and (p_destination_category is null or m.category = p_destination_category);
  return jsonb_build_object('source', src, 'destination', dest, 'destinationHasEntries', jsonb_array_length(dest) > 0, 'timezone', p_timezone);
end $$;

create function private.target_json(t public.nutrition_targets) returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when t.id is null then null else jsonb_build_object('id', t.id, 'effectiveDate', t.effective_date, 'kcal', t.kcal, 'protein', t.protein,
    'carbs', t.carbs, 'fat', t.fat, 'fibre', t.fibre, 'method', t.method, 'revision', t.revision) end
$$;

-- What saving a target on a date would replace: the target on that date, the one in force, the next one, and how many logged
-- days fall under it until the next target begins.
create function public.target_preview_v1(p_effective date) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare existing public.nutrition_targets; in_effect public.nutrition_targets; later public.nutrition_targets; affected integer; today date := private.member_today();
begin
  if p_effective is null then raise exception 'Invalid date' using errcode = '22023'; end if;
  select * into existing from public.nutrition_targets where effective_date = p_effective;
  select * into in_effect from public.nutrition_targets where effective_date <= p_effective order by effective_date desc limit 1;
  select * into later from public.nutrition_targets where effective_date > p_effective order by effective_date limit 1;
  select count(distinct m.local_date) into affected from public.meal_items m
   where m.deleted_at is null and m.local_date >= p_effective and (later.id is null or m.local_date < later.effective_date);
  return jsonb_build_object('effectiveDate', p_effective, 'existingOnDate', private.target_json(existing), 'inEffect', private.target_json(in_effect),
    'laterTarget', private.target_json(later), 'loggedDaysAffected', affected, 'requiresReplace', existing.id is not null,
    'requiresBackdate', p_effective < today);
end $$;

-- ---------------------------------------------------------------- the diary summary (PRD 9.3, AC18)
-- One day's figure for one nutrient: the known subtotal (null when nothing states it), how many items state it, whether any is
-- unknown, the target, the remaining (negative when over) and a progress ratio only when nothing is unknown.
create function private.diary_nutrient(p_sum numeric, p_known bigint, p_items bigint, p_target numeric) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('known', p_sum, 'knownCount', p_known, 'unknownCount', p_items - p_known, 'incomplete', p_items - p_known > 0,
    'coverage', case when p_items > 0 then p_known::numeric / p_items end, 'target', p_target,
    'remaining', case when p_sum is null or p_target is null then null else p_target - p_sum end,
    'progress', case when p_sum is null or p_target is null or p_target <= 0 or p_items - p_known > 0 then null else p_sum / p_target end)
$$;

create function public.diary_summary_v1(p_from date, p_to date) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  calendar integer; days jsonb; k text; logged integer; nutrients jsonb := '{}'::jsonb; with_known integer; total numeric; complete integer; incomplete integer;
  kcal_eval integer; kcal_ok integer; protein_eval integer; protein_ok integer;
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 400 then raise exception 'Invalid date range' using errcode = '22023'; end if;
  calendar := p_to - p_from + 1;
  select jsonb_agg(jsonb_build_object('date', g.d, 'itemCount', a.n, 'logged', a.n > 0, 'nutrients', jsonb_build_object(
      'kcal', private.diary_nutrient(a.kcal_sum, a.kcal_n, a.n, t.kcal), 'protein', private.diary_nutrient(a.protein_sum, a.protein_n, a.n, t.protein),
      'carbs', private.diary_nutrient(a.carbs_sum, a.carbs_n, a.n, t.carbs), 'fat', private.diary_nutrient(a.fat_sum, a.fat_n, a.n, t.fat),
      'fibre', private.diary_nutrient(a.fibre_sum, a.fibre_n, a.n, t.fibre))) order by g.d)
    into days
    from (select d::date as d from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d) g
    cross join lateral (
      select count(*) as n, sum(m.kcal) as kcal_sum, count(m.kcal) as kcal_n, sum(m.protein) as protein_sum, count(m.protein) as protein_n,
             sum(m.carbs) as carbs_sum, count(m.carbs) as carbs_n, sum(m.fat) as fat_sum, count(m.fat) as fat_n, sum(m.fibre) as fibre_sum, count(m.fibre) as fibre_n
        from public.meal_items m where m.local_date = g.d and m.deleted_at is null and m.confirmed) a
    left join lateral (select nt.* from public.nutrition_targets nt where nt.effective_date <= g.d order by nt.effective_date desc limit 1) t on true;
  select count(*) into logged from jsonb_array_elements(days) d where (d ->> 'logged')::boolean;
  foreach k in array array['kcal', 'protein', 'carbs', 'fat', 'fibre'] loop
    select count(*) filter (where (d -> 'nutrients' -> k ->> 'known') is not null), sum((d -> 'nutrients' -> k ->> 'known')::numeric),
           count(*) filter (where not (d -> 'nutrients' -> k ->> 'incomplete')::boolean), count(*) filter (where (d -> 'nutrients' -> k ->> 'incomplete')::boolean)
      into with_known, total, complete, incomplete from jsonb_array_elements(days) d where (d ->> 'logged')::boolean;
    nutrients := nutrients || jsonb_build_object(k, jsonb_build_object('known', total, 'daysWithKnown', with_known, 'completeDays', complete, 'incompleteDays', incomplete,
      'average', case when with_known > 0 then total / with_known end, 'averageDenominator', with_known,
      'coverage', case when logged > 0 then with_known::numeric / logged end, 'calendarDayAverage', case when with_known > 0 then total / calendar end));
  end loop;
  select count(*) filter (where true), count(*) filter (where abs(known - target) <= 0.1 * target) into kcal_eval, kcal_ok from (
    select (d -> 'nutrients' -> 'kcal' ->> 'known')::numeric as known, (d -> 'nutrients' -> 'kcal' ->> 'target')::numeric as target
      from jsonb_array_elements(days) d where (d ->> 'logged')::boolean and not (d -> 'nutrients' -> 'kcal' ->> 'incomplete')::boolean) x
   where known is not null and target is not null and target > 0;
  select count(*) filter (where true), count(*) filter (where known >= target) into protein_eval, protein_ok from (
    select (d -> 'nutrients' -> 'protein' ->> 'known')::numeric as known, (d -> 'nutrients' -> 'protein' ->> 'target')::numeric as target
      from jsonb_array_elements(days) d where (d ->> 'logged')::boolean and not (d -> 'nutrients' -> 'protein' ->> 'incomplete')::boolean) x
   where known is not null and target is not null;
  return jsonb_build_object('days', days, 'range', jsonb_build_object('from', p_from, 'to', p_to, 'calendarDays', calendar, 'loggedDays', logged,
    'notLoggedDays', calendar - logged, 'nutrients', nutrients, 'adherence', jsonb_build_object(
      'kcal', jsonb_build_object('evaluatedDays', kcal_eval, 'adherentDays', kcal_ok, 'excludedDays', logged - kcal_eval, 'percent', case when kcal_eval > 0 then 100.0 * kcal_ok / kcal_eval end),
      'protein', jsonb_build_object('evaluatedDays', protein_eval, 'adherentDays', protein_ok, 'excludedDays', logged - protein_eval, 'percent', case when protein_eval > 0 then 100.0 * protein_ok / protein_eval end))));
end $$;

-- ---------------------------------------------------------------- execute rights
revoke all on function
  private.food_num(jsonb, text, numeric, numeric, boolean), private.food_num_or_null(jsonb, text, numeric, numeric, boolean), private.food_bool(jsonb, text),
  private.food_date(jsonb, text), private.food_zone(jsonb, text), private.food_nutrients(jsonb, text), private.nutrient_known(jsonb, text),
  private.nutrient_num(jsonb, text), private.scale_nutrients(jsonb, numeric), private.energy_mismatch(jsonb), private.has_energy_or_macro(jsonb),
  private.has_any_nutrient(jsonb), private.member_today(), private.food_snapshot(uuid, uuid, integer), private.food_amount(jsonb, jsonb),
  private.food_scaled(jsonb, jsonb), private.food_warnings(jsonb, boolean), private.with_warnings(jsonb, jsonb),
  private.food_save(uuid, uuid, integer, jsonb), private.food_archive(uuid, uuid, integer, jsonb), private.recipe_save(uuid, uuid, integer, jsonb),
  private.recipe_archive(uuid, uuid, integer, jsonb), private.meal_resolve(uuid, jsonb, public.meal_items), private.meal_save(uuid, uuid, integer, text, jsonb),
  private.meal_state(uuid, uuid, integer, text), private.copied_item_id(uuid, uuid), private.meal_copy(uuid, uuid, uuid, integer, jsonb),
  private.favourite_set(uuid, uuid, integer, jsonb), private.target_save(uuid, uuid, integer, jsonb), private.apply_food_operation(jsonb),
  private.meal_json(public.meal_items), private.food_item_json(private.food_items), private.target_json(public.nutrition_targets),
  private.diary_nutrient(numeric, bigint, bigint, numeric)
  from public, anon, authenticated;
-- The invoker reads call these as the member.
grant execute on function private.member_today(), private.meal_json(public.meal_items), private.food_item_json(private.food_items),
  private.target_json(public.nutrition_targets), private.diary_nutrient(numeric, bigint, bigint, numeric) to authenticated;
revoke all on function private.apply_member_operation(jsonb) from public, anon;
grant execute on function private.apply_member_operation(jsonb) to authenticated;
revoke all on function public.search_foods_v1(text, text, text, text, integer), public.list_favourites_v1(), public.recent_items_v1(integer),
  public.copy_preview_v1(date, text, date, text, text), public.target_preview_v1(date), public.diary_summary_v1(date, date) from public, anon;
grant execute on function public.search_foods_v1(text, text, text, text, integer), public.list_favourites_v1(), public.recent_items_v1(integer),
  public.copy_preview_v1(date, text, date, text, text), public.target_preview_v1(date), public.diary_summary_v1(date, date) to authenticated;
