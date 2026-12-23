-- AP-5: e1RM formula v2 (PRD 8.2 and 24). v2 estimates from 1-12 reps, v1 from 1-30; the load arithmetic is the same.
-- Every set stores the version it was logged under: rows that exist now are v1, so no stored or past estimate changes, and
-- new rows are v2. private.epley_e1rm_v1 is left as it is. A fact with no version is v1, so the AC03 fixtures pass unedited.
-- One shared fixture, packages/domain/fixtures/e1rm-v2.v1.json, checks this against packages/domain (verify-parity.mjs).

alter table public.performed_sets add column e1rm_formula text not null default 'epley.v1'
  constraint performed_sets_e1rm_formula check (e1rm_formula in ('epley.v1', 'epley.v2'));
alter table public.performed_sets alter column e1rm_formula set default 'epley.v2';

create function private.epley_e1rm(p_formula text, p_logging_type text, p_load_basis text, p_set_type text, p_reps integer,
  p_load_kg numeric, p_deleted boolean) returns numeric
language sql immutable parallel safe security invoker set search_path = '' as $$
  select case when p_formula = 'epley.v2' and p_reps > 12 then null
    else private.epley_e1rm_v1(p_logging_type, p_load_basis, p_set_type, p_reps, p_load_kg, p_deleted) end
$$;
revoke all on function private.epley_e1rm(text, text, text, text, integer, numeric, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- the member's facts carry the version
create or replace function private.training_facts_v1(p_from date default null, p_to date default null, p_before timestamptz default null,
  p_exercise uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', w.id, 'sessionStatus', w.status, 'sessionDeleted', w.deleted_at is not null, 'startedAt', w.started_at,
      'localDate', w.local_date, 'dayId', w.day_id, 'setId', s.id, 'setType', s.set_type, 'setDeleted', s.deleted_at is not null,
      'reps', s.reps, 'loadKg', s.load_kg, 'performedAt', s.performed_at, 'e1rmFormula', s.e1rm_formula,
      'exerciseId', i.x -> 'exercise' ->> 'id', 'exerciseVersion', (i.x -> 'exercise' ->> 'version')::integer,
      'exerciseName', i.x -> 'exercise' ->> 'name', 'loggingType', i.x -> 'exercise' ->> 'type',
      'loadBasis', i.x -> 'exercise' ->> 'loadBasis', 'multiplier', (i.x -> 'exercise' ->> 'multiplier')::integer,
      'primaryMuscles', coalesce(i.x -> 'exercise' -> 'primaryMuscles', '[]'::jsonb))), '[]'::jsonb)
  from public.workout_sessions w
  join public.performed_sets s on s.session_id = w.id and s.owner_id = w.owner_id
  cross join lateral (select e.x from jsonb_array_elements(w.instances) as e(x) where e.x ->> 'id' = s.instance_id::text limit 1) as i
  where w.owner_id = (select auth.uid()) and w.status = 'completed' and w.deleted_at is null and s.deleted_at is null
    and (p_from is null or w.local_date >= p_from) and (p_to is null or w.local_date <= p_to)
    and (p_before is null or w.started_at < p_before)
    and (p_exercise is null or i.x -> 'exercise' ->> 'id' = p_exercise::text)
$$;
revoke all on function private.training_facts_v1(date, date, timestamptz, uuid) from public, anon, authenticated;

-- The row type gains a column, so the function is dropped and made again. Its callers are SQL-text functions (no dependency).
drop function private.training_fact_rows_v1(jsonb, boolean);
create function private.training_fact_rows_v1(p_facts jsonb, p_counted boolean)
returns table(session_id text, started_at timestamptz, local_date date, day_id text, set_id text, reps integer, load_kg numeric,
  performed_at timestamptz, exercise_id text, exercise_version integer, exercise_name text, load_basis text, external_load boolean,
  primary_muscles text[], volume numeric, e1rm numeric, e1rm_formula text)
language sql stable parallel safe security invoker set search_path = '' as $$
  select f ->> 'sessionId', (f ->> 'startedAt')::timestamptz, (f ->> 'localDate')::date, f ->> 'dayId', f ->> 'setId',
    (f ->> 'reps')::integer, (f ->> 'loadKg')::numeric, (f ->> 'performedAt')::timestamptz, f ->> 'exerciseId',
    (f ->> 'exerciseVersion')::integer, f ->> 'exerciseName', f ->> 'loadBasis',
    -- External load: resistance, or bodyweight with a load on top; never assistance (PRD 8.2).
    coalesce(f ->> 'loggingType' in ('resistance', 'bodyweight') and f ->> 'loadBasis' in ('total', 'per_hand', 'none'), false),
    array(select distinct m from jsonb_array_elements_text(coalesce(f -> 'primaryMuscles', '[]'::jsonb)) as pm(m)),
    private.external_set_volume_v1(f ->> 'loggingType', f ->> 'loadBasis', (f ->> 'multiplier')::integer, f ->> 'setType',
      (f ->> 'reps')::integer, (f ->> 'loadKg')::numeric, false),
    private.epley_e1rm(f ->> 'e1rmFormula', f ->> 'loggingType', f ->> 'loadBasis', f ->> 'setType', (f ->> 'reps')::integer,
      (f ->> 'loadKg')::numeric, false),
    coalesce(f ->> 'e1rmFormula', 'epley.v1')
  from jsonb_array_elements(coalesce(p_facts, '[]'::jsonb)) as x(f)
  where f ->> 'sessionStatus' = 'completed' and f -> 'sessionDeleted' = 'false'::jsonb and f -> 'setDeleted' = 'false'::jsonb
    and (not p_counted or private.training_set_eligible_v1(f ->> 'setType', false))
$$;
revoke all on function private.training_fact_rows_v1(jsonb, boolean) from public, anon, authenticated;

-- As MB-4, except that a record names the version of the set that holds its e1RM; with no estimate, the newest among its sets.
create or replace function private.training_records_v1(p_facts jsonb) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  with f as (select * from private.training_fact_rows_v1(p_facts, true)),
  keys as (select exercise_id, exercise_version, min(load_basis) as load_basis, min(exercise_name) as exercise_name,
             bool_or(e1rm_formula = 'epley.v2') as has_v2
           from f group by exercise_id, exercise_version),
  max_load as (
    select distinct on (exercise_id, exercise_version) exercise_id, exercise_version,
      jsonb_build_object('sessionId', session_id, 'setId', set_id, 'performedAt', performed_at, 'loadKg', private.training_decimal_v1(load_kg)) as j
    from f where external_load and load_kg > 0
    order by exercise_id, exercise_version, round(load_kg, 6) desc, performed_at, set_id collate "C"),
  best_e1rm as (
    select distinct on (exercise_id, exercise_version) exercise_id, exercise_version, e1rm_formula as formula,
      jsonb_build_object('sessionId', session_id, 'setId', set_id, 'performedAt', performed_at, 'e1rmKg', private.training_decimal_v1(e1rm)) as j
    from f where e1rm is not null
    order by exercise_id, exercise_version, round(load_kg, 6) * (30 + reps) desc, performed_at, set_id collate "C"),
  reps_at as (
    select distinct on (exercise_id, exercise_version, round(load_kg, 6)) exercise_id, exercise_version, round(load_kg, 6) as load_key,
      jsonb_build_object('sessionId', session_id, 'setId', set_id, 'performedAt', performed_at,
        'loadKg', private.training_decimal_v1(load_kg), 'reps', reps) as j
    from f where external_load and reps is not null
    order by exercise_id, exercise_version, round(load_kg, 6), reps desc, performed_at, set_id collate "C"),
  session_volume as (
    select exercise_id, exercise_version, session_id, started_at, sum(volume) as volume
    from f where volume is not null group by exercise_id, exercise_version, session_id, started_at),
  best_volume as (
    select distinct on (exercise_id, exercise_version) exercise_id, exercise_version,
      jsonb_build_object('volumeKgReps', private.training_decimal_v1(volume), 'sessionId', session_id, 'startedAt', started_at) as j
    from session_volume order by exercise_id, exercise_version, volume desc, started_at, session_id collate "C"),
  records as (
    select k.exercise_id, k.exercise_version,
      jsonb_build_object('exerciseId', k.exercise_id, 'exerciseVersion', k.exercise_version,
        'loadBasis', k.load_basis, 'name', k.exercise_name,
        'e1rmFormula', coalesce(be.formula, case when k.has_v2 then 'epley.v2' else 'epley.v1' end),
        'maxLoad', ml.j, 'e1rm', be.j, 'volume', bv.j,
        'repsAtLoad', coalesce((select jsonb_agg(r.j order by r.load_key nulls first) from reps_at r
                                where r.exercise_id = k.exercise_id and r.exercise_version = k.exercise_version), '[]'::jsonb)) as j
    from keys k
    left join max_load ml on ml.exercise_id = k.exercise_id and ml.exercise_version = k.exercise_version
    left join best_e1rm be on be.exercise_id = k.exercise_id and be.exercise_version = k.exercise_version
    left join best_volume bv on bv.exercise_id = k.exercise_id and bv.exercise_version = k.exercise_version)
  select coalesce(jsonb_agg(j order by exercise_id collate "C", exercise_version), '[]'::jsonb) from records
  where j -> 'maxLoad' <> 'null'::jsonb or j -> 'e1rm' <> 'null'::jsonb or j -> 'volume' <> 'null'::jsonb or j -> 'repsAtLoad' <> '[]'::jsonb
$$;
revoke all on function private.training_records_v1(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- strength goals
create or replace function private.strength_facts_v1(p_exercise_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', w.id, 'sessionStatus', w.status, 'sessionDeleted', w.deleted_at is not null, 'timezone', w.timezone,
      'setId', s.id, 'setType', s.set_type, 'setDeleted', s.deleted_at is not null, 'reps', s.reps, 'loadKg', s.load_kg,
      'performedAt', s.performed_at, 'e1rmFormula', s.e1rm_formula, 'exerciseId', i.x -> 'exercise' ->> 'id',
      'exerciseVersion', (i.x -> 'exercise' ->> 'version')::integer,
      'loggingType', i.x -> 'exercise' ->> 'type', 'loadBasis', i.x -> 'exercise' ->> 'loadBasis')), '[]'::jsonb)
  from public.workout_sessions w
  join public.performed_sets s on s.session_id = w.id and s.owner_id = w.owner_id
  cross join lateral (select e.x from jsonb_array_elements(w.instances) as e(x) where e.x ->> 'id' = s.instance_id::text limit 1) as i
  where w.owner_id = (select auth.uid()) and w.status = 'completed' and w.deleted_at is null and s.deleted_at is null
    and i.x -> 'exercise' ->> 'id' = p_exercise_id::text
$$;
revoke all on function private.strength_facts_v1(uuid) from public, anon, authenticated;

create or replace function private.strength_fact_value_v1(p_goal jsonb, f jsonb) returns numeric
language sql immutable parallel safe security invoker set search_path = '' as $$
  select case when f ->> 'sessionStatus' = 'completed' and f -> 'sessionDeleted' = 'false'::jsonb and f -> 'setDeleted' = 'false'::jsonb
      and private.training_set_eligible_v1(f ->> 'setType', false)
      and f ->> 'exerciseId' = p_goal ->> 'exerciseId' and (f ->> 'exerciseVersion')::integer = (p_goal ->> 'exerciseVersion')::integer
      and f ->> 'loadBasis' = p_goal ->> 'loadBasis' and f ->> 'loggingType' in ('resistance', 'bodyweight') and (f ->> 'reps') is not null
    then case p_goal ->> 'metric'
      when 'max_load' then case when (f ->> 'loadKg')::numeric > 0 then (f ->> 'loadKg')::numeric end
      when 'e1rm' then private.epley_e1rm(f ->> 'e1rmFormula', f ->> 'loggingType', f ->> 'loadBasis', f ->> 'setType',
                                          (f ->> 'reps')::integer, (f ->> 'loadKg')::numeric, false)
      when 'reps' then case when p_goal ->> 'fixedLoadKg' is not null
                              and round(coalesce((f ->> 'loadKg')::numeric, 0), 6) = round((p_goal ->> 'fixedLoadKg')::numeric, 6)
                            then (f ->> 'reps')::numeric end
    end
  end
$$;
revoke all on function private.strength_fact_value_v1(jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- the previous-occurrence read returns each set's version
create or replace function private.previous_session_read(p_before timestamptz, p_exclude_session uuid, p_day_id uuid, p_exercise_id uuid,
  p_muscle text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare found_id text; result jsonb;
begin
  if (select auth.uid()) is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  if length(p_muscle) > 100 then raise exception 'Invalid muscle' using errcode = '22023'; end if;
  -- The input checks come before the history is read. The facts are not narrowed by exercise: a muscle may match any exercise
  -- of the session, as on the phone.
  if p_before is null then raise exception 'Choose the current start time' using errcode = '22023'; end if;
  if p_day_id is null and p_exercise_id is null and nullif(btrim(p_muscle), '') is null then
    raise exception 'Choose a plan day, exercise or muscle' using errcode = '22023';
  end if;
  found_id := private.previous_session_v1(private.training_facts_v1(p_before => p_before), p_before,
    p_exclude_session::text, p_day_id::text, p_exercise_id::text, nullif(btrim(p_muscle), ''));
  if found_id is null then return null; end if;
  select jsonb_build_object('id', w.id, 'name', w.name, 'programmeId', w.programme_id, 'dayId', w.day_id, 'occurrenceId', w.occurrence_id,
      'startedAt', w.started_at, 'endedAt', w.ended_at, 'localDate', w.local_date, 'timezone', w.timezone, 'notes', w.notes,
      'revision', w.revision, 'instances', w.instances,
      'sets', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'instanceId', s.instance_id, 'reps', s.reps, 'loadKg', s.load_kg,
          'durationSeconds', s.duration_seconds, 'distanceMetres', s.distance_metres, 'rpe', s.rpe, 'rir', s.rir, 'type', s.set_type,
          'notes', s.notes, 'performedAt', s.performed_at, 'revision', s.revision, 'e1rmFormula', s.e1rm_formula)
          order by s.performed_at, s.id)
        from public.performed_sets s where s.session_id = w.id and s.owner_id = w.owner_id and s.deleted_at is null), '[]'::jsonb))
    into result
    from public.workout_sessions w where w.id = found_id::uuid and w.owner_id = (select auth.uid());
  return result;
end $$;
revoke all on function private.previous_session_read(timestamptz, uuid, uuid, uuid, text) from public, anon;
grant execute on function private.previous_session_read(timestamptz, uuid, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- contract 0.28.0: a set may state its e1RM formula
update private.contracts set schema = $schema${"$schema":"http://json-schema.org/draft-07/schema#","additionalProperties":false,"properties":{"deletedAt":{"anyOf":[{"format":"date-time","pattern":"^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$","type":"string"},{"type":"null"}]},"distanceMetres":{"anyOf":[{"exclusiveMinimum":0,"maximum":1000000,"type":"number"},{"type":"null"}]},"durationSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"e1rmFormula":{"enum":["epley.v1","epley.v2"],"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"instanceId":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"loadKg":{"anyOf":[{"maximum":2000,"minimum":0,"type":"number"},{"type":"null"}]},"mutationId":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"notes":{"maxLength":2000,"type":"string"},"performedAt":{"format":"date-time","pattern":"^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$","type":"string"},"reps":{"anyOf":[{"maximum":1000,"minimum":1,"type":"integer"},{"type":"null"}]},"revision":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"},"rir":{"anyOf":[{"maximum":10,"minimum":0,"type":"integer"},{"type":"null"}]},"rpe":{"anyOf":[{"maximum":10,"minimum":0,"multipleOf":0.5,"type":"number"},{"type":"null"}]},"type":{"enum":["warmup","working","drop","failure"],"type":"string"}},"required":["id","mutationId","instanceId","reps","loadKg","durationSeconds","distanceMetres","rpe","rir","type","notes","performedAt","revision","deletedAt"],"type":"object"}$schema$::json where name = 'set';

-- ---------------------------------------------------------------- set.commit keeps the version the set was logged under
-- As 20261218090000_mb3_set_merge.sql, with the formula version stored.
create or replace function private.apply_set_commit(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); oid uuid; eid uuid; base integer; payload jsonb; new_set jsonb; fingerprint text; dep text;
  previous public.mutation_outcomes; w public.workout_sessions; instance jsonb; ex_type text; new_revision integer; result jsonb;
begin
  if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
  begin
    oid := (p_operation ->> 'id')::uuid; eid := (p_operation ->> 'entityId')::uuid; base := (p_operation ->> 'baseRevision')::integer;
    if (p_operation ->> 'ownerId')::uuid is distinct from uid then raise exception 'Active account required' using errcode = '42501'; end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid operation' using errcode = '22023';
  end;
  payload := p_operation -> 'payload'; new_set := payload -> 'set';
  if oid is null or eid is null or base is null or base < 1 or jsonb_typeof(new_set) is distinct from 'object' then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  -- The same input hash as the other workout commands, so an outcome stored before this migration still replays.
  fingerprint := md5(jsonb_build_object('entity', eid, 'kind', 'set.commit', 'base', base, 'payload', payload)::text);
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select * into previous from public.mutation_outcomes where id = oid;
  if found then
    if previous.owner_id <> uid or previous.request_hash <> fingerprint then raise exception 'Operation ID reused with different input' using errcode = '22023'; end if;
    return previous.result;
  end if;
  for dep in select jsonb_array_elements_text(coalesce(p_operation -> 'dependencies', '[]'::jsonb)) loop
    if not exists (select 1 from public.mutation_outcomes where id = dep::uuid and owner_id = uid) then raise exception 'Operation dependency pending' using errcode = '40001'; end if;
  end loop;

  select * into w from public.workout_sessions where id = eid and owner_id = uid for update;
  if not found then raise exception 'Workout not found' using errcode = '42501'; end if;
  if base > w.revision then raise exception 'Workout changed; review conflict' using errcode = '40001'; end if;
  if w.status <> 'in_progress' then raise exception 'Workout is no longer active' using errcode = '40001'; end if;
  begin
    if (new_set ->> 'mutationId')::uuid is distinct from oid or new_set ->> 'deletedAt' is not null then
      raise exception 'Invalid performed set' using errcode = '22023';
    end if;
  exception when invalid_text_representation then
    raise exception 'Invalid performed set' using errcode = '22023';
  end;
  select x into instance from jsonb_array_elements(w.instances) x where x ->> 'id' = new_set ->> 'instanceId';
  if instance is null then raise exception 'Exercise instance not found' using errcode = '22023'; end if;
  ex_type := instance -> 'exercise' ->> 'type';
  -- AP-5: a set keeps the formula it was logged under. An app that sends none computed v1.
  if coalesce(new_set ->> 'e1rmFormula', 'epley.v1') not in ('epley.v1', 'epley.v2') then
    raise exception 'Invalid performed set' using errcode = '22023';
  end if;
  if (ex_type in ('resistance', 'bodyweight') and new_set ->> 'reps' is null) or (ex_type = 'resistance' and new_set ->> 'loadKg' is null)
     or (ex_type in ('timed', 'distance') and new_set ->> 'durationSeconds' is null) or (ex_type = 'distance' and new_set ->> 'distanceMetres' is null) then
    raise exception 'Required set values missing' using errcode = '22023';
  end if;

  -- History keeps the revision this commit landed on, as every workout operation does (003 4.7).
  insert into public.workout_revisions(owner_id, session_id, revision, operation_id, snapshot)
    values (uid, eid, w.revision, oid, to_jsonb(w) || jsonb_build_object('sets',
      (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.performed_sets s where s.session_id = eid)))
    on conflict (session_id, revision) do nothing;
  begin
    insert into public.performed_sets(id, owner_id, session_id, instance_id, mutation_id, reps, load_kg, duration_seconds, distance_metres, rpe, rir, set_type, notes, performed_at, e1rm_formula)
      values ((new_set ->> 'id')::uuid, uid, eid, (new_set ->> 'instanceId')::uuid, oid, (new_set ->> 'reps')::integer, (new_set ->> 'loadKg')::numeric,
              (new_set ->> 'durationSeconds')::integer, (new_set ->> 'distanceMetres')::numeric, (new_set ->> 'rpe')::numeric, (new_set ->> 'rir')::integer,
              new_set ->> 'type', coalesce(new_set ->> 'notes', ''), (new_set ->> 'performedAt')::timestamptz,
              coalesce(new_set ->> 'e1rmFormula', 'epley.v1'));
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception 'Invalid performed set' using errcode = '22023';
  end;
  update public.workout_sessions set revision = revision + 1 where id = eid returning revision into new_revision;
  result := jsonb_build_object('id', eid, 'revision', new_revision);
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, 'set.commit', result, fingerprint);
  return result;
end $$;
