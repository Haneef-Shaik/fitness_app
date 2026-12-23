-- AP-5: import a member's history from another app (PRD 21.4 and 24.1). The phone reads the file and sends this request;
-- import_history_v1(..., false) says what each item would do, and (..., true) does it, in one transaction.
--
--  * A record's id is derived from the member, the source and the file's own key, so a retry or a second import of the
--    same file writes nothing twice, and a record the member deleted stays deleted. The derivation is keyed by a secret
--    that only the database holds: a member's auth id is known to their gym's staff, and ids are global, so a plain hash
--    would let a stranger test for a record or take its id first.
--  * A record that differs from an earlier import is never overwritten unless the request names the revision the member
--    was shown (replaceRevision); the replaced workout is kept in workout_revisions and its old sets are soft-deleted.
--  * The server builds every exercise snapshot from its own rows. Imported meals are the member's figures (estimate).

create table private.import_secret (
  only_row boolean primary key default true check (only_row),
  secret bytea not null default extensions.gen_random_bytes(32)
);
alter table private.import_secret enable row level security;
revoke all on table private.import_secret from public, anon, authenticated;
insert into private.import_secret default values;

create function private.import_uuid(p_seed text) returns uuid language sql stable security definer set search_path = '' as $$
  select private.derived_uuid(encode(extensions.hmac(convert_to(p_seed, 'UTF8'), secret, 'sha256'), 'hex'))
  from private.import_secret
$$;
revoke all on function private.import_uuid(text) from public, anon, authenticated;

create function private.exercise_snapshot(e public.exercises) returns jsonb language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'version', e.version, 'name', e.name, 'type', e.logging_type, 'loadBasis', e.load_basis,
    'multiplier', e.multiplier, 'equipment', e.equipment, 'primaryMuscles', to_jsonb(e.primary_muscles),
    'secondaryMuscles', to_jsonb(e.secondary_muscles), 'instructions', e.instructions, 'aliases', to_jsonb(e.aliases),
    'ownerId', e.owner_id, 'archived', e.archived)
$$;
revoke all on function private.exercise_snapshot(public.exercises) from public, anon, authenticated;

-- Each name in the file as an exercise snapshot, keyed by ref. An existing exercise must be the catalogue's or the member's
-- own; a new one is the member's custom exercise, with an id derived from the name so it is made once.
create function private.import_exercises(p_uid uuid, p_source text, p_list jsonb, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare entry jsonb; v_ref text; eid uuid; ex public.exercises; made jsonb; refs jsonb := '{}'::jsonb; created integer := 0; wanted jsonb;
begin
  for entry in select value from jsonb_array_elements(p_list) loop
    v_ref := private.plan_text(entry -> 'ref', 'exercise name', 1, 100);
    wanted := entry -> 'create';
    if coalesce(jsonb_typeof(entry -> 'exerciseId'), 'null') <> 'null' then
      eid := private.plan_uuid(entry -> 'exerciseId', 'exercise id');
      select * into ex from public.exercises where id = eid and (owner_id is null or owner_id = p_uid) order by version desc limit 1;
      if not found then raise exception 'Exercise unavailable' using errcode = '42501'; end if;
      made := private.exercise_snapshot(ex);
    else
      if jsonb_typeof(wanted) is distinct from 'object' or jsonb_typeof(wanted -> 'primaryMuscles') is distinct from 'array'
         or jsonb_array_length(wanted -> 'primaryMuscles') > 10 then raise exception 'Invalid exercise' using errcode = '22023'; end if;
      eid := private.import_uuid(p_uid::text || ':' || p_source || ':x:' || lower(v_ref));
      select * into ex from public.exercises where id = eid and owner_id = p_uid order by version desc limit 1;
      if not found then
        made := jsonb_build_object('id', eid, 'name', v_ref, 'type', wanted -> 'type', 'loadBasis', wanted -> 'loadBasis',
          'multiplier', 1, 'equipment', 'other', 'primaryMuscles', wanted -> 'primaryMuscles', 'secondaryMuscles', '[]'::jsonb,
          'instructions', '', 'aliases', '[]'::jsonb);
        if p_apply then
          perform private.plan_exercise_save(p_uid, eid, 0, jsonb_build_object('exercise', made));
          select * into ex from public.exercises where id = eid and owner_id = p_uid order by version desc limit 1;
          made := private.exercise_snapshot(ex);
        else
          made := made || jsonb_build_object('version', 1, 'ownerId', p_uid, 'archived', false);
        end if;
        created := created + 1;
      else
        made := private.exercise_snapshot(ex);
      end if;
    end if;
    refs := refs || jsonb_build_object(v_ref, made);
  end loop;
  return jsonb_build_object('refs', refs, 'created', created);
end $$;
revoke all on function private.import_exercises(uuid, text, jsonb, boolean) from public, anon, authenticated;

-- One workout: what it would do, and with p_apply, do it.
create function private.import_workout(p_uid uuid, p_source text, p_workout jsonb, p_refs jsonb, p_zones jsonb, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_key text; v_name text; v_notes text; tz text; v_start timestamptz; v_end timestamptz; replace_rev integer; sid uuid;
  w public.workout_sessions; v_state text; v_revision integer; entry jsonb; performed jsonb; ex jsonb; iid uuid; set_id uuid;
  v_instances jsonb := '[]'::jsonb; flat jsonb := '[]'::jsonb; incoming jsonb; held jsonb; v_current jsonb; n integer := 0; v_done text := 'skipped';
  v_day date; date_only boolean := p_source = 'fitnotes';
begin
  v_key := private.plan_text(p_workout -> 'key', 'key', 1, 300);
  v_name := private.plan_text(p_workout -> 'name', 'name', 1, 100);
  tz := p_zones ->> (p_workout ->> 'timezone');
  if tz is null then raise exception 'Invalid time zone' using errcode = '22023'; end if;
  if jsonb_typeof(p_workout -> 'notes') is distinct from 'string' or length(p_workout ->> 'notes') > 2000 then
    raise exception 'Invalid notes' using errcode = '22023';
  end if;
  v_notes := p_workout ->> 'notes';
  v_start := (p_workout ->> 'startedAt')::timestamptz;
  v_end := (p_workout ->> 'endedAt')::timestamptz;
  -- The same five minutes of clock skew a new workout is allowed, here also for a replacement.
  if v_start is null or v_end is null or v_end < v_start or v_end - v_start > interval '1 day' or v_start > now() + interval '5 minutes' then
    raise exception 'Invalid workout time' using errcode = '22023';
  end if;
  v_day := (v_start at time zone tz)::date;
  -- Null means "do not replace"; anything else must be a whole number.
  if coalesce(jsonb_typeof(p_workout -> 'replaceRevision'), 'null') <> 'null' then
    replace_rev := private.plan_int(p_workout -> 'replaceRevision', 'revision', null);
  end if;
  sid := private.import_uuid(p_uid::text || ':' || p_source || ':w:' || v_key);
  if jsonb_typeof(p_workout -> 'exercises') is distinct from 'array' or jsonb_array_length(p_workout -> 'exercises') = 0 then
    raise exception 'A workout needs an exercise' using errcode = '22023';
  end if;

  for entry in select value from jsonb_array_elements(p_workout -> 'exercises') loop
    ex := p_refs -> (entry ->> 'ref');
    if ex is null then raise exception 'Unknown exercise' using errcode = '22023'; end if;
    iid := private.derived_uuid(sid::text || ':i:' || (entry ->> 'ref'));
    v_instances := v_instances || jsonb_build_array(jsonb_build_object('id', iid, 'exercise', ex, 'prescription', null, 'skipped', false));
    if jsonb_typeof(entry -> 'sets') is distinct from 'array' or jsonb_array_length(entry -> 'sets') = 0 then
      raise exception 'An exercise needs a set' using errcode = '22023';
    end if;
    if jsonb_array_length(flat) + jsonb_array_length(entry -> 'sets') > 1000 then
      raise exception 'A workout may hold at most 1,000 sets' using errcode = '22023';
    end if;
    for performed in select value from jsonb_array_elements(entry -> 'sets') loop
      -- As the logger requires (apply_set_commit): the values the exercise's type needs.
      if (ex ->> 'type' in ('resistance', 'bodyweight') and performed ->> 'reps' is null) or (ex ->> 'type' = 'resistance' and performed ->> 'loadKg' is null)
         or (ex ->> 'type' in ('timed', 'distance') and performed ->> 'durationSeconds' is null)
         or (ex ->> 'type' = 'distance' and performed ->> 'distanceMetres' is null) then
        raise exception 'Required set values missing' using errcode = '22023';
      end if;
      if length(performed ->> 'notes') > 2000 then raise exception 'Invalid notes' using errcode = '22023'; end if;
      -- Only the values a set has, so nothing else in the request is carried along.
      flat := flat || jsonb_build_array(jsonb_build_object('reps', performed -> 'reps', 'loadKg', performed -> 'loadKg',
        'durationSeconds', performed -> 'durationSeconds', 'distanceMetres', performed -> 'distanceMetres', 'rpe', performed -> 'rpe',
        'type', performed -> 'type', 'notes', performed -> 'notes', 'instanceId', iid, 'exerciseId', ex ->> 'id'));
    end loop;
  end loop;

  -- What the workout consists of, in an order that does not depend on how either side lists it.
  select jsonb_agg(x.v order by x.v::text) into incoming from (
    select jsonb_build_array(s ->> 'exerciseId', s ->> 'type', (s ->> 'reps')::integer, round((s ->> 'loadKg')::numeric, 6),
      (s ->> 'durationSeconds')::integer, round((s ->> 'distanceMetres')::numeric, 3)) as v
    from jsonb_array_elements(flat) s) x;

  select * into w from public.workout_sessions where id = sid and owner_id = p_uid for update;
  if found then
    v_revision := w.revision;
    if w.deleted_at is not null or w.status <> 'completed' then
      v_state := 'deleted';
    else
      select jsonb_agg(x.v order by x.v::text),
             jsonb_agg(jsonb_build_object('name', x.exercise_name, 'reps', x.reps, 'loadKg', x.load_kg,
               'durationSeconds', x.duration_seconds, 'distanceMetres', x.distance_metres) order by x.performed_at, x.id)
        into held, v_current
        from (select s.id, s.performed_at, s.reps, s.load_kg, s.duration_seconds, s.distance_metres, i.e -> 'exercise' ->> 'name' as exercise_name,
                jsonb_build_array(i.e -> 'exercise' ->> 'id', s.set_type, s.reps, round(s.load_kg, 6), s.duration_seconds,
                  round(s.distance_metres, 3)) as v
              from public.performed_sets s
              cross join lateral (select e from jsonb_array_elements(w.instances) e where e ->> 'id' = s.instance_id::text limit 1) i
              where s.session_id = sid and s.owner_id = p_uid and s.deleted_at is null) x;
      -- A date-only file (FitNotes) states no time, so only its day can differ.
      v_state := case when held is not distinct from incoming and (case when date_only then w.local_date = v_day
          else date_trunc('second', w.started_at) = date_trunc('second', v_start) end)
        then 'same' else 'changed' end;
    end if;
  else
    v_state := case when exists (select 1 from public.workout_sessions o where o.owner_id = p_uid and o.status = 'completed'
        and o.deleted_at is null and (case when date_only then o.local_date = v_day
          else date_trunc('minute', o.started_at) = date_trunc('minute', v_start) end))
      then 'overlap' else 'new' end;
  end if;

  if p_apply and (v_state in ('new', 'overlap') or (v_state = 'changed' and replace_rev is not null)) then
    if v_state = 'changed' then
      if w.revision <> replace_rev then raise exception 'This workout changed; preview the file again' using errcode = '40001'; end if;
      insert into public.workout_revisions(owner_id, session_id, revision, operation_id, snapshot)
        values (p_uid, sid, w.revision, gen_random_uuid(), to_jsonb(w) || jsonb_build_object('sets',
          (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.performed_sets s where s.session_id = sid)))
        on conflict (session_id, revision) do nothing;
      update public.performed_sets set deleted_at = now(), revision = revision + 1 where session_id = sid and owner_id = p_uid and deleted_at is null;
      -- An exercise the file no longer has stays listed, marked skipped, so its removed sets still resolve.
      v_instances := v_instances || coalesce((select jsonb_agg(o || jsonb_build_object('skipped', true)) from jsonb_array_elements(w.instances) o
        where not exists (select 1 from jsonb_array_elements(v_instances) i where i ->> 'id' = o ->> 'id')), '[]'::jsonb);
      v_revision := w.revision + 1;
      update public.workout_sessions set name = v_name, started_at = v_start, ended_at = v_end, timezone = tz,
          local_date = v_day, instances = v_instances, notes = v_notes, revision = v_revision where id = sid;
      v_done := 'replaced';
    else
      v_revision := 1;
      insert into public.workout_sessions(id, owner_id, name, started_at, ended_at, local_date, timezone, status, instances, notes)
        values (sid, p_uid, v_name, v_start, v_end, v_day, tz, 'completed', v_instances, v_notes);
      v_done := 'created';
    end if;
    for performed in select value from jsonb_array_elements(flat) loop
      set_id := private.derived_uuid(sid::text || ':' || v_revision || ':s:' || n);
      insert into public.performed_sets(id, owner_id, session_id, instance_id, mutation_id, reps, load_kg, duration_seconds,
          distance_metres, rpe, set_type, notes, performed_at)
        values (set_id, p_uid, sid, (performed ->> 'instanceId')::uuid, private.derived_uuid(set_id::text || ':m'),
          (performed ->> 'reps')::integer, (performed ->> 'loadKg')::numeric, (performed ->> 'durationSeconds')::integer,
          (performed ->> 'distanceMetres')::numeric, (performed ->> 'rpe')::numeric, performed ->> 'type',
          coalesce(performed ->> 'notes', ''), v_start + make_interval(secs => n));
      n := n + 1;
    end loop;
  end if;

  return jsonb_build_object('done', v_done, 'item', jsonb_build_object('key', v_key, 'state', v_state, 'revision', v_revision,
    'current', case when v_state = 'changed' then jsonb_build_object('sets', coalesce(v_current, '[]'::jsonb), 'meal', null) end));
end $$;
revoke all on function private.import_workout(uuid, text, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;

-- One meal item, the same way.
create function private.import_meal(p_uid uuid, p_source text, p_meal jsonb, p_zones jsonb, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_key text; v_label text; v_category text; v_unit text; v_quantity numeric; consumed timestamptz; tz text; n jsonb; replace_rev integer;
  mid uuid; m public.meal_items; v_state text; v_revision integer; v_done text := 'skipped';
begin
  v_key := private.plan_text(p_meal -> 'key', 'key', 1, 500);
  v_label := private.plan_text(p_meal -> 'label', 'food name', 1, 100);
  v_category := private.plan_text(p_meal -> 'category', 'meal name', 1, 100);
  v_unit := private.plan_text(p_meal -> 'unit', 'unit', 1, 100);
  v_quantity := private.food_num(p_meal -> 'quantity', 'quantity', 0, 100000, true);
  tz := p_zones ->> (p_meal ->> 'timezone');
  if tz is null then raise exception 'Invalid time zone' using errcode = '22023'; end if;
  consumed := (p_meal ->> 'consumedAt')::timestamptz;
  if consumed is null or consumed > now() + interval '1 day' then raise exception 'Invalid time' using errcode = '22023'; end if;
  n := private.food_nutrients(p_meal -> 'nutrients', 'nutrients');
  if not private.has_any_nutrient(n) then raise exception 'Give at least one value' using errcode = '22023'; end if;
  -- Null means "do not replace"; anything else must be a whole number.
  if coalesce(jsonb_typeof(p_meal -> 'replaceRevision'), 'null') <> 'null' then
    replace_rev := private.plan_int(p_meal -> 'replaceRevision', 'revision', null);
  end if;
  mid := private.import_uuid(p_uid::text || ':' || p_source || ':m:' || v_key);

  select * into m from public.meal_items where id = mid and owner_id = p_uid for update;
  if found then
    v_revision := m.revision;
    v_state := case
      when m.deleted_at is not null then 'deleted'
      when m.label = v_label and m.category = v_category and m.unit = v_unit and m.quantity = v_quantity and m.consumed_at = consumed
        and m.kcal is not distinct from private.nutrient_num(n, 'kcal') and m.protein is not distinct from private.nutrient_num(n, 'protein')
        and m.carbs is not distinct from private.nutrient_num(n, 'carbs') and m.fat is not distinct from private.nutrient_num(n, 'fat')
        and m.fibre is not distinct from private.nutrient_num(n, 'fibre') then 'same'
      else 'changed' end;
  else
    v_state := case when exists (select 1 from public.meal_items o where o.owner_id = p_uid and o.deleted_at is null
        and o.consumed_at = consumed and lower(o.label) = lower(v_label)) then 'overlap' else 'new' end;
  end if;

  if p_apply and v_state in ('new', 'overlap') then
    v_revision := 1;
    insert into public.meal_items(id, owner_id, label, quantity, unit, kcal, protein, carbs, fat, fibre, category, consumed_at,
        local_date, timezone, source, confirmed, estimate, revision)
      values (mid, p_uid, v_label, v_quantity, v_unit, private.nutrient_num(n, 'kcal'), private.nutrient_num(n, 'protein'),
        private.nutrient_num(n, 'carbs'), private.nutrient_num(n, 'fat'), private.nutrient_num(n, 'fibre'), v_category, consumed,
        (consumed at time zone tz)::date, tz, 'import:' || p_source || ':v1', true, true, 1);
    v_done := 'created';
  elsif p_apply and v_state = 'changed' and replace_rev is not null then
    if m.revision <> replace_rev then raise exception 'This meal changed; preview the file again' using errcode = '40001'; end if;
    v_revision := m.revision + 1;
    update public.meal_items set label = v_label, quantity = v_quantity, unit = v_unit, kcal = private.nutrient_num(n, 'kcal'),
        protein = private.nutrient_num(n, 'protein'), carbs = private.nutrient_num(n, 'carbs'), fat = private.nutrient_num(n, 'fat'),
        fibre = private.nutrient_num(n, 'fibre'), category = v_category, consumed_at = consumed,
        local_date = (consumed at time zone tz)::date, timezone = tz, revision = v_revision
      where id = mid;
    v_done := 'replaced';
  end if;

  return jsonb_build_object('done', v_done, 'item', jsonb_build_object('key', v_key, 'state', v_state, 'revision', v_revision,
    'current', case when v_state = 'changed' then jsonb_build_object('sets', null, 'meal', jsonb_build_object('quantity', m.quantity,
      'unit', m.unit, 'kcal', m.kcal, 'protein', m.protein, 'carbs', m.carbs, 'fat', m.fat, 'fibre', m.fibre)) end));
end $$;
revoke all on function private.import_meal(uuid, text, jsonb, jsonb, boolean) from public, anon, authenticated;

create function private.import_history(p_import jsonb, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); v_source text; resolved jsonb; zones jsonb; entry jsonb; out_one jsonb; items jsonb := '[]'::jsonb;
  created integer := 0; replaced integer := 0; skipped integer := 0; rows_sent integer;
begin
  if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
  if jsonb_typeof(p_import) is distinct from 'object' or p_apply is null or octet_length(p_import::text) > 10000000
     or jsonb_typeof(p_import -> 'exercises') is distinct from 'array' or jsonb_typeof(p_import -> 'workouts') is distinct from 'array'
     or jsonb_typeof(p_import -> 'meals') is distinct from 'array' then
    raise exception 'Invalid import' using errcode = '22023';
  end if;
  v_source := p_import ->> 'source';
  if v_source is null or v_source not in ('fitnotes', 'strong', 'hevy', 'food_csv') then
    raise exception 'Invalid import source' using errcode = '22023';
  end if;
  -- PRD 24.1: at most 2,000 rows, whether they are sets or meal items.
  select count(*) into rows_sent from jsonb_array_elements(p_import -> 'workouts') w
    cross join lateral jsonb_array_elements(case when jsonb_typeof(w -> 'exercises') = 'array' then w -> 'exercises' else '[]'::jsonb end) e
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e -> 'sets') = 'array' then e -> 'sets' else '[]'::jsonb end) s;
  if rows_sent + jsonb_array_length(p_import -> 'meals') > 2000 or jsonb_array_length(p_import -> 'workouts') > 2000
     or jsonb_array_length(p_import -> 'exercises') > 500 then
    raise exception 'A file may hold at most 2,000 rows' using errcode = '22023';
  end if;
  -- Each name once, and only names a workout uses.
  if (select count(*) <> count(distinct e ->> 'ref') from jsonb_array_elements(p_import -> 'exercises') e)
     or exists (select 1 from jsonb_array_elements(p_import -> 'exercises') e where not exists (
       select 1 from jsonb_array_elements(p_import -> 'workouts') w
         cross join lateral jsonb_array_elements(case when jsonb_typeof(w -> 'exercises') = 'array' then w -> 'exercises' else '[]'::jsonb end) used
       where used ->> 'ref' = e ->> 'ref')) then
    raise exception 'Invalid exercise' using errcode = '22023';
  end if;
  -- The zone list is read from disk on each query, so it is read once for every zone the request names.
  select coalesce(jsonb_object_agg(asked.zone, known.name), '{}'::jsonb) into zones
    from (select distinct x ->> 'timezone' as zone
          from jsonb_array_elements((p_import -> 'workouts') || (p_import -> 'meals')) x where x ->> 'timezone' is not null) asked
    join pg_catalog.pg_timezone_names known on lower(known.name) = lower(asked.zone);
  -- One import or schedule command at a time for a member.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  resolved := private.import_exercises(uid, v_source, p_import -> 'exercises', p_apply);
  for entry in select value from jsonb_array_elements(p_import -> 'workouts') loop
    out_one := private.import_workout(uid, v_source, entry, resolved -> 'refs', zones, p_apply);
    items := items || jsonb_build_array(out_one -> 'item');
    case out_one ->> 'done' when 'created' then created := created + 1; when 'replaced' then replaced := replaced + 1;
      else skipped := skipped + 1; end case;
  end loop;
  for entry in select value from jsonb_array_elements(p_import -> 'meals') loop
    out_one := private.import_meal(uid, v_source, entry, zones, p_apply);
    items := items || jsonb_build_array(out_one -> 'item');
    case out_one ->> 'done' when 'created' then created := created + 1; when 'replaced' then replaced := replaced + 1;
      else skipped := skipped + 1; end case;
  end loop;
  return jsonb_build_object('items', items, 'created', created, 'replaced', replaced, 'skipped', skipped,
    'exercisesCreated', (resolved ->> 'created')::integer);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range
    or check_violation or not_null_violation or unique_violation then
    raise exception 'Invalid import' using errcode = '22023';
end $$;
revoke all on function private.import_history(jsonb, boolean) from public, anon;
grant execute on function private.import_history(jsonb, boolean) to authenticated;

create function public.import_history_v1(p_import jsonb, p_apply boolean) returns jsonb
language sql security invoker set search_path = '' as $$ select private.import_history(p_import, p_apply) $$;
revoke all on function public.import_history_v1(jsonb, boolean) from public, anon;
grant execute on function public.import_history_v1(jsonb, boolean) to authenticated;
