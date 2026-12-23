-- AP-12 nutrition depth (PRD 24, FD10): the vitamins and minerals a source states, each with the unit it states it in.
-- A name that is absent is unknown; a stated zero is a value. packages/domain/src/micronutrients.ts holds the same names and
-- units. The five nutrients (kcal, protein, carbs, fat, fibre), targets and the diary summary are unchanged.
--  * foods.micronutrients: written by food_save; food_revisions snapshots it with the rest of the row.
--  * meal_items.micronutrients: derived by a trigger from the exact food or recipe version the item names, so every write
--    path (log, edit, copy, AI confirmation) carries it and none can state its own. Rows written before this hold none.
--  * A recipe states a value only when every ingredient does (PRD 9.2), never a partial sum.

create function private.micronutrients_valid(m jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(m) is distinct from 'object' then false else not exists (
    select 1 from jsonb_each(m) e
     where e.key <> all (array['sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'zinc', 'vitaminA', 'vitaminC', 'vitaminD', 'vitaminB12', 'folate'])
        or case when jsonb_typeof(e.value) <> 'object' then true
                when (select count(*) from jsonb_object_keys(e.value)) <> 2 or jsonb_typeof(e.value -> 'amount') is distinct from 'number'
                     or jsonb_typeof(e.value -> 'unit') is distinct from 'string' then true
                else e.value ->> 'unit' not in ('g', 'mg', 'ug') or (e.value ->> 'amount')::numeric < 0 end)
  end
$$;
revoke all on function private.micronutrients_valid(jsonb) from public, anon, authenticated;
grant execute on function private.micronutrients_valid(jsonb) to service_role;

alter table public.foods add column micronutrients jsonb not null default '{}'::jsonb
  constraint foods_micronutrients_valid check (private.micronutrients_valid(micronutrients));
alter table public.meal_items add column micronutrients jsonb not null default '{}'::jsonb
  constraint meal_items_micronutrients_valid check (private.micronutrients_valid(micronutrients));

-- A quantity of one food version, in that version's units. A quantity in another unit has no known ratio: nothing is stated.
create function private.food_item_micronutrients(p_food uuid, p_version integer, p_quantity numeric, p_unit text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_object_agg(e.key, jsonb_build_object('amount', (e.value ->> 'amount')::numeric * p_quantity / (r.snapshot ->> 'reference_quantity')::numeric,
                                                      'unit', e.value ->> 'unit'))
      from public.food_revisions r cross join lateral jsonb_each(coalesce(r.snapshot -> 'micronutrients', '{}'::jsonb)) e
     where r.food_id = p_food and r.version = p_version and r.snapshot ->> 'reference_unit' = p_unit), '{}'::jsonb)
$$;

-- A recipe item, by servings or cooked weight. A value counts only when every ingredient states it; the sum keeps the unit the
-- ingredients share and is in grams when they differ.
create function private.recipe_item_micronutrients(p_recipe uuid, p_version integer, p_quantity numeric, p_unit text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with recipe as (
    select r.snapshot s, case
        when p_unit = 'serving' then p_quantity
        when p_unit = r.snapshot -> 'cooked_yield' ->> 'unit'
          then p_quantity / (r.snapshot -> 'cooked_yield' ->> 'quantity')::numeric * (r.snapshot ->> 'yield_servings')::numeric
      end servings
      from public.recipe_revisions r where r.recipe_id = p_recipe and r.version = p_version
  ), parts as (
    select i.n, private.food_item_micronutrients((i.v ->> 'foodId')::uuid, (i.v ->> 'foodVersion')::integer, (i.v ->> 'quantity')::numeric, i.v ->> 'unit') m
      from recipe cross join lateral jsonb_array_elements(recipe.s -> 'ingredients') with ordinality i(v, n)
  ), sums as (
    select e.key, min(e.value ->> 'unit') low, max(e.value ->> 'unit') high, count(*) stated,
           sum((e.value ->> 'amount')::numeric * case e.value ->> 'unit' when 'g' then 1 when 'mg' then 0.001 else 0.000001 end) grams
      from parts cross join lateral jsonb_each(parts.m) e group by e.key
  )
  select coalesce(jsonb_object_agg(sums.key, jsonb_build_object(
      'amount', sums.grams / case when sums.low <> sums.high or sums.low = 'g' then 1 when sums.low = 'mg' then 0.001 else 0.000001 end
                / (recipe.s ->> 'yield_servings')::numeric * recipe.servings,
      'unit', case when sums.low = sums.high then sums.low else 'g' end)), '{}'::jsonb)
    from sums cross join recipe
   where recipe.servings is not null and sums.stated = (select count(*) from parts)
$$;

create function private.meal_item_micronutrients() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A write that leaves the amount and versions alone (delete, restore, a rename) keeps the snapshot: a food an older recipe
  -- revision named may be gone by now.
  if tg_op = 'UPDATE' and (new.quantity, new.unit, new.food_version, new.recipe_version)
       is not distinct from (old.quantity, old.unit, old.food_version, old.recipe_version) then
    new.micronutrients := old.micronutrients;
    return new;
  end if;
  new.micronutrients := case
    when new.food_id is not null then private.food_item_micronutrients(new.food_id, new.food_version, new.quantity, new.unit)
    when new.recipe_id is not null then private.recipe_item_micronutrients(new.recipe_id, new.recipe_version, new.quantity, new.unit)
    else '{}'::jsonb end;
  return new;
end $$;
revoke all on function private.food_item_micronutrients(uuid, integer, numeric, text), private.recipe_item_micronutrients(uuid, integer, numeric, text),
  private.meal_item_micronutrients() from public, anon, authenticated;
create trigger meal_item_micronutrients before insert or update on public.meal_items
  for each row execute function private.meal_item_micronutrients();

-- ---------------------------------------------------------------- food_save: the MB-5 function, plus micronutrients
create or replace function private.food_save(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := p_payload -> 'food'; current public.foods; n jsonb; nm text; v_aliases text[]; v_brand text; refq numeric; refu text;
  v_servings jsonb; v_source text; portion jsonb; ver_out integer; v_micro jsonb;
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
  -- Omitted: decided below from what the food already holds. A value is a mass of at most 100 000 of its unit.
  if d ? 'micronutrients' then
    v_micro := d -> 'micronutrients';
    if not private.micronutrients_valid(v_micro) then raise exception 'Invalid micronutrients' using errcode = '22023'; end if;
    if exists (select 1 from jsonb_each(v_micro) e where (e.value ->> 'amount')::numeric > 100000) then
      raise exception 'Invalid micronutrients' using errcode = '22023';
    end if;
  end if;
  v_source := coalesce(d ->> 'source', '');
  if jsonb_typeof(d -> 'source') is distinct from 'string' or length(v_source) > 2000 then raise exception 'Invalid source' using errcode = '22023'; end if;

  select * into current from public.foods where id = p_eid for update;
  if not found then
    if p_base <> 0 then raise exception 'Food not found' using errcode = '42501'; end if;
    insert into public.foods(id, owner_id, name, aliases, brand, reference_quantity, reference_unit, nutrients, micronutrients, servings, source, source_version, archived, version)
    values (p_eid, p_uid, nm, v_aliases, v_brand, refq, refu, n, coalesce(v_micro, '{}'::jsonb), v_servings, v_source, 'member:v1', false, 1);
    ver_out := 1;
  else
    if current.owner_id is distinct from p_uid then
      if p_base = 0 then raise exception 'Food already exists' using errcode = '40001'; end if;
      raise exception 'Food not found' using errcode = '42501';
    end if;
    if p_base = 0 then raise exception 'Food already exists' using errcode = '40001'; end if;
    if current.version <> p_base then raise exception 'Food changed; review the current version' using errcode = '40001'; end if;
    -- Values stated against one reference amount are not carried to another.
    v_micro := coalesce(v_micro, case when current.reference_quantity = refq and current.reference_unit = refu
      then current.micronutrients else '{}'::jsonb end);
    if (current.name, current.aliases, current.brand, current.reference_quantity, current.reference_unit, current.nutrients, current.micronutrients, current.servings, current.source)
       is not distinct from (nm, v_aliases, v_brand, refq, refu, n, v_micro, v_servings, v_source) then
      ver_out := current.version;  -- nothing changed: the same version, no conflict and no empty revision
    else
      update public.foods set name = nm, aliases = v_aliases, brand = v_brand, reference_quantity = refq, reference_unit = refu,
        nutrients = n, micronutrients = v_micro, servings = v_servings, source = v_source, version = current.version + 1 where id = p_eid;
      ver_out := current.version + 1;
    end if;
  end if;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', ver_out), private.food_warnings(n));
end $$;

-- Contract 0.31.0: the persisted food shape carries micronutrients.
update private.contracts set schema = $schema${"$schema":"http://json-schema.org/draft-07/schema#","additionalProperties":false,"properties":{"aliases":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"archived":{"type":"boolean"},"brand":{"maxLength":100,"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"micronutrients":{"additionalProperties":{"additionalProperties":false,"properties":{"amount":{"minimum":0,"type":"number"},"unit":{"enum":["g","mg","ug"],"type":"string"}},"required":["amount","unit"],"type":"object"},"propertyNames":{"enum":["sodium","potassium","calcium","iron","magnesium","zinc","vitaminA","vitaminC","vitaminD","vitaminB12","folate"],"type":"string"},"type":"object"},"name":{"maxLength":100,"minLength":1,"type":"string"},"nutrients":{"additionalProperties":false,"properties":{"carbs":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"fat":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"fibre":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"kcal":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"protein":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]}},"required":["kcal","protein","carbs","fat","fibre"],"type":"object"},"ownerId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"referenceQuantity":{"exclusiveMinimum":0,"type":"number"},"referenceUnit":{"enum":["g","ml","serving"],"type":"string"},"servings":{"items":{"additionalProperties":false,"properties":{"name":{"maxLength":100,"minLength":1,"type":"string"},"quantity":{"exclusiveMinimum":0,"type":"number"},"unit":{"enum":["g","ml","serving"],"type":"string"}},"required":["name","quantity","unit"],"type":"object"},"type":"array"},"source":{"maxLength":2000,"type":"string"},"sourceVersion":{"maxLength":100,"minLength":1,"type":"string"},"version":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"}},"required":["id","version","name","aliases","brand","referenceQuantity","referenceUnit","nutrients","servings","source","sourceVersion","ownerId","archived"],"type":"object"}$schema$::json where name = 'food';
