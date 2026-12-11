-- MB-4: training history, corrections and analytics (PRD 8.1, 8.2; AC02, AC03, AC17).
--
-- Pure functions over "training facts" (one JSON object per performed set, with its session and its snapshotted exercise) hold
-- every rule. The shared fixture packages/domain/fixtures/ac03-training.v1.json checks them through
-- scripts/backend/sql/training-fixtures.sql, as packages/domain/src/fixtures.test.ts checks the TypeScript twins in
-- packages/domain/src/training.ts (003 4.13). The read RPCs build the facts from the caller's own rows (explicit owner filter) and call
-- the same functions, so the fixture proves the code the API runs. Nothing is cached: records and summaries are derived on every
-- read, so a deleted or edited set can never leave a stale record behind (PRD 8.1).
--
-- session.correct is the explicit action that changes a completed session's times (PRD 8.1: past edits keep the original
-- timestamps and duration unless the member corrects them). It writes one history row with the session fields only (003 4.7).
--
-- A fact: {sessionId, sessionStatus, sessionDeleted, startedAt, localDate, dayId, setId, setType, setDeleted, reps, loadKg,
-- performedAt, exerciseId, exerciseVersion, exerciseName, loggingType, loadBasis, multiplier, primaryMuscles}. Ids are text and
-- compare in code-unit order (collate "C"), as the TypeScript does.

-- ---------------------------------------------------------------- pure formula functions
-- Decimal text as the wire carries derived values: rounded half away from zero to 6 places, trailing zeros trimmed (003 4.9).
create function private.training_decimal_v1(p_value numeric) returns text
language sql immutable parallel safe security invoker set search_path = '' as $$
  select trim_scale(round(p_value, 6))::text
$$;
revoke all on function private.training_decimal_v1(numeric) from public, anon, authenticated;

-- The live sets of completed, non-deleted sessions, with their set volume and Epley v1 e1RM. p_counted keeps only working, drop
-- and failure sets (volume, records, frequency); without it warm-ups stay too (previous occurrence: any performed work).
create function private.training_fact_rows_v1(p_facts jsonb, p_counted boolean)
returns table(session_id text, started_at timestamptz, local_date date, day_id text, set_id text, reps integer, load_kg numeric,
  performed_at timestamptz, exercise_id text, exercise_version integer, exercise_name text, load_basis text, external_load boolean,
  primary_muscles text[], volume numeric, e1rm numeric)
language sql stable parallel safe security invoker set search_path = '' as $$
  select f ->> 'sessionId', (f ->> 'startedAt')::timestamptz, (f ->> 'localDate')::date, f ->> 'dayId', f ->> 'setId',
    (f ->> 'reps')::integer, (f ->> 'loadKg')::numeric, (f ->> 'performedAt')::timestamptz, f ->> 'exerciseId',
    (f ->> 'exerciseVersion')::integer, f ->> 'exerciseName', f ->> 'loadBasis',
    -- External load: resistance, or bodyweight with a load on top; never assistance (PRD 8.2).
    coalesce(f ->> 'loggingType' in ('resistance', 'bodyweight') and f ->> 'loadBasis' in ('total', 'per_hand', 'none'), false),
    array(select distinct m from jsonb_array_elements_text(coalesce(f -> 'primaryMuscles', '[]'::jsonb)) as pm(m)),
    private.external_set_volume_v1(f ->> 'loggingType', f ->> 'loadBasis', (f ->> 'multiplier')::integer, f ->> 'setType',
      (f ->> 'reps')::integer, (f ->> 'loadKg')::numeric, false),
    private.epley_e1rm_v1(f ->> 'loggingType', f ->> 'loadBasis', f ->> 'setType', (f ->> 'reps')::integer, (f ->> 'loadKg')::numeric, false)
  from jsonb_array_elements(coalesce(p_facts, '[]'::jsonb)) as x(f)
  where f ->> 'sessionStatus' = 'completed' and f -> 'sessionDeleted' = 'false'::jsonb and f -> 'setDeleted' = 'false'::jsonb
    and (not p_counted or private.training_set_eligible_v1(f ->> 'setType', false))
$$;
revoke all on function private.training_fact_rows_v1(jsonb, boolean) from public, anon, authenticated;

-- Current records per exercise version (PRD 8.2). Loads and e1RMs compare exactly: loads at 6 places, e1RMs as
-- load x (30 + reps), volumes as exact sums. An equal value is not a new record: the earliest holder keeps it.
create function private.training_records_v1(p_facts jsonb) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  with f as (select * from private.training_fact_rows_v1(p_facts, true)),
  keys as (select exercise_id, exercise_version, min(load_basis) as load_basis, min(exercise_name) as exercise_name
           from f group by exercise_id, exercise_version),
  max_load as (
    select distinct on (exercise_id, exercise_version) exercise_id, exercise_version,
      jsonb_build_object('sessionId', session_id, 'setId', set_id, 'performedAt', performed_at, 'loadKg', private.training_decimal_v1(load_kg)) as j
    from f where external_load and load_kg > 0
    order by exercise_id, exercise_version, round(load_kg, 6) desc, performed_at, set_id collate "C"),
  best_e1rm as (
    select distinct on (exercise_id, exercise_version) exercise_id, exercise_version,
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
        'e1rmFormula', 'epley.v1', 'maxLoad', ml.j, 'e1rm', be.j, 'volume', bv.j,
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

-- Volume, frequency and muscle exposure for completed sessions whose local date is in [p_from, p_to] (PRD 8.2). Frequency is
-- distinct sessions with a counted set; muscle volume is allocated equally across distinct primary muscles; working sets count
-- once per primary muscle. A sum over nothing is null.
create function private.training_summary_v1(p_facts jsonb, p_from date, p_to date) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  with f as (select * from private.training_fact_rows_v1(p_facts, true) where local_date between p_from and p_to),
  shares as (
    select f.session_id, m.muscle, f.volume / cardinality(f.primary_muscles) as volume
    from f cross join lateral unnest(f.primary_muscles) as m(muscle)),
  exercises as (
    select exercise_id, exercise_version, jsonb_build_object('exerciseId', exercise_id, 'exerciseVersion', exercise_version,
      'name', min(exercise_name), 'sessions', count(distinct session_id), 'workingSets', count(*),
      'volumeKgReps', private.training_decimal_v1(sum(volume))) as j
    from f group by exercise_id, exercise_version),
  muscles as (
    select muscle, jsonb_build_object('muscle', muscle, 'sessions', count(distinct session_id), 'workingSets', count(*),
      'volumeKgReps', private.training_decimal_v1(sum(volume))) as j
    from shares group by muscle)
  select jsonb_build_object('sessions', (select count(distinct session_id) from f), 'workingSets', (select count(*) from f),
    'volumeKgReps', (select private.training_decimal_v1(sum(volume)) from f),
    'exercises', coalesce((select jsonb_agg(j order by exercise_id collate "C", exercise_version) from exercises), '[]'::jsonb),
    'muscles', coalesce((select jsonb_agg(j order by muscle collate "C") from muscles), '[]'::jsonb))
$$;
revoke all on function private.training_summary_v1(jsonb, date, date) from public, anon, authenticated;

-- Adherence through today (PRD 8.2): completed / due x 100, where due is every non-cancelled occurrence of an ended day plus
-- today's completed ones in [p_from, p_to]. A past pending occurrence is due and not completed (missed). Null: Not scheduled.
create function private.training_adherence_v1(p_occurrences jsonb, p_today date, p_from date, p_to date) returns jsonb
language sql immutable parallel safe security invoker set search_path = '' as $$
  select case when count(*) = 0 then null else jsonb_build_object('completed', count(*) filter (where status = 'completed'),
    'due', count(*), 'percent', private.training_decimal_v1(100.0 * count(*) filter (where status = 'completed') / count(*))) end
  from (select (o ->> 'date')::date as day, o ->> 'status' as status from jsonb_array_elements(coalesce(p_occurrences, '[]'::jsonb)) as x(o)) d
  where day between p_from and p_to and status is distinct from 'cancelled'
    and (day < p_today or (day = p_today and status = 'completed'))
$$;
revoke all on function private.training_adherence_v1(jsonb, date, date, date) from public, anon, authenticated;

-- The previous occurrence (PRD 8.1, AC02): the latest completed, non-deleted session with performed work that starts strictly
-- before p_before, is not p_exclude (the current draft), and matches every criterion given: plan day, any version of an exercise,
-- or a primary muscle without case or surrounding blanks (a blank muscle is none). Identical starts resolve by the greater id.
-- Null when nothing matches.
create function private.previous_session_v1(p_facts jsonb, p_before timestamptz, p_exclude text, p_day text, p_exercise text, p_muscle text)
returns text language plpgsql stable parallel safe security invoker set search_path = '' as $$
declare found_id text; muscle text := lower(nullif(btrim(p_muscle), ''));
begin
  if p_before is null then raise exception 'Choose the current start time' using errcode = '22023'; end if;
  if p_day is null and p_exercise is null and muscle is null then
    raise exception 'Choose a plan day, exercise or muscle' using errcode = '22023';
  end if;
  select f.session_id into found_id
  from private.training_fact_rows_v1(p_facts, false) f
  where f.started_at < p_before and f.session_id is distinct from p_exclude
  group by f.session_id, f.started_at, f.day_id
  having (p_day is null or f.day_id = p_day)
    and (p_exercise is null or bool_or(f.exercise_id = p_exercise))
    and (muscle is null or bool_or(muscle = any (array(select lower(m) from unnest(f.primary_muscles) as pm(m)))))
  order by f.started_at desc, f.session_id collate "C" desc
  limit 1;
  return found_id;
end $$;
revoke all on function private.previous_session_v1(jsonb, timestamptz, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- the caller's facts
-- The caller's live sets in completed, non-deleted sessions, narrowed by local date, start or exercise when given. Only the read
-- definers below call it; the owner filter is explicit because they bypass RLS.
create function private.training_facts_v1(p_from date default null, p_to date default null, p_before timestamptz default null,
  p_exercise uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', w.id, 'sessionStatus', w.status, 'sessionDeleted', w.deleted_at is not null, 'startedAt', w.started_at,
      'localDate', w.local_date, 'dayId', w.day_id, 'setId', s.id, 'setType', s.set_type, 'setDeleted', s.deleted_at is not null,
      'reps', s.reps, 'loadKg', s.load_kg, 'performedAt', s.performed_at,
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

-- ---------------------------------------------------------------- reads
-- Private definers (the formula functions stay closed to the API roles), each behind a public invoker wrapper, as the commands
-- are. Each one requires an active member and reads only that member's rows.
create function private.training_records_read(p_exercise_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  return private.training_records_v1(private.training_facts_v1(p_exercise => p_exercise_id));
end $$;

create function private.training_summary_read(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare occurrences jsonb;
begin
  if (select auth.uid()) is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'Invalid date range' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('date', o.local_date, 'status', o.status)), '[]'::jsonb) into occurrences
    from public.schedule_occurrences o where o.owner_id = (select auth.uid()) and o.local_date between p_from and p_to;
  return jsonb_build_object('from', p_from, 'to', p_to)
    || private.training_summary_v1(private.training_facts_v1(p_from, p_to), p_from, p_to)
    || jsonb_build_object('adherence', private.training_adherence_v1(occurrences, private.member_today(), p_from, p_to));
end $$;

create function private.previous_session_read(p_before timestamptz, p_exclude_session uuid, p_day_id uuid, p_exercise_id uuid, p_muscle text)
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
          'notes', s.notes, 'performedAt', s.performed_at, 'revision', s.revision) order by s.performed_at, s.id)
        from public.performed_sets s where s.session_id = w.id and s.owner_id = w.owner_id and s.deleted_at is null), '[]'::jsonb))
    into result
    from public.workout_sessions w where w.id = found_id::uuid and w.owner_id = (select auth.uid());
  return result;
end $$;

revoke all on function private.training_records_read(uuid), private.training_summary_read(date, date),
  private.previous_session_read(timestamptz, uuid, uuid, uuid, text) from public, anon;
grant execute on function private.training_records_read(uuid), private.training_summary_read(date, date),
  private.previous_session_read(timestamptz, uuid, uuid, uuid, text) to authenticated;

-- Current records, all exercises or one exercise's versions. Derived values are decimal strings (003 4.9).
create function public.training_records_v1(p_exercise_id uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.training_records_read(p_exercise_id) $$;
-- Volume, frequency, muscle exposure and adherence through the member's today for an inclusive local-date range (p_to at most
-- 400 days after p_from).
create function public.training_summary_v1(p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.training_summary_read(p_from, p_to) $$;
-- The previous occurrence with its live sets, or null when there is none (AC02). The current draft is never returned: only
-- completed sessions qualify, and p_exclude_session names it besides.
create function public.previous_session_v1(p_before timestamptz, p_exclude_session uuid default null, p_day_id uuid default null,
  p_exercise_id uuid default null, p_muscle text default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.previous_session_read(p_before, p_exclude_session, p_day_id, p_exercise_id, p_muscle)
$$;

revoke all on function public.training_records_v1(uuid), public.training_summary_v1(date, date),
  public.previous_session_v1(timestamptz, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.training_records_v1(uuid), public.training_summary_v1(date, date),
  public.previous_session_v1(timestamptz, uuid, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- session.correct
-- The explicit correction of a completed session's start, end and pauses (PRD 8.1). Sets, their times and the occurrence link
-- stay as they are; the new start must stay inside the linked occurrence's window (its day to seven days late, PRD 6.3).
create function private.apply_session_correction(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); oid uuid; eid uuid; base integer; kind text; payload jsonb; fingerprint text;
  previous public.mutation_outcomes; dep text; w public.workout_sessions; occ public.schedule_occurrences;
  new_start timestamptz; new_end timestamptz; new_pauses jsonb; pauses_outside boolean; result jsonb;
begin
  if uid is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  begin
    oid := (p_operation ->> 'id')::uuid; eid := (p_operation ->> 'entityId')::uuid; base := (p_operation ->> 'baseRevision')::integer;
    if (p_operation ->> 'ownerId')::uuid is distinct from uid then raise exception 'Active verified account required' using errcode = '42501'; end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid operation' using errcode = '22023';
  end;
  kind := p_operation ->> 'kind'; payload := p_operation -> 'payload';
  if oid is null or eid is null or base is null or base < 1 or kind is distinct from 'session.correct' or jsonb_typeof(payload) is distinct from 'object' then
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

  select * into w from public.workout_sessions where id = eid and owner_id = uid for update;
  if not found then raise exception 'Workout not found' using errcode = '42501'; end if;
  if w.revision <> base then raise exception 'Workout changed; review current version' using errcode = '40001'; end if;
  if w.status <> 'completed' or w.deleted_at is not null then raise exception 'Completed workout required' using errcode = '22023'; end if;
  -- The casts only, inside the handler; the checks after it, in the phone's order (timeCorrectionProblem) with its messages.
  begin
    -- ISO 8601 instants only, as the phone sends and checks them: Postgres would also take words such as 'yesterday' or
    -- 'infinity'. A pause may be open (no end), which the containment check below refuses.
    new_pauses := coalesce(payload -> 'pauses', w.pauses);
    if coalesce(payload ->> 'startedAt', '') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' or coalesce(payload ->> 'endedAt', '') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}'
        or jsonb_typeof(new_pauses) <> 'array' or exists (select 1 from jsonb_array_elements(new_pauses) p
          where jsonb_typeof(p) = 'object' and (coalesce(p ->> 'startedAt', '') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}'
            or (p ->> 'endedAt') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}')) then
      raise exception using errcode = 'invalid_text_representation';
    end if;
    new_start := (payload ->> 'startedAt')::timestamptz; new_end := (payload ->> 'endedAt')::timestamptz;
    pauses_outside := exists (select 1 from jsonb_array_elements(new_pauses) p
        where jsonb_typeof(p) <> 'object' or (p ->> 'startedAt') is null or (p ->> 'endedAt') is null
          or (p ->> 'endedAt')::timestamptz < (p ->> 'startedAt')::timestamptz
          or (p ->> 'startedAt')::timestamptz < new_start or (p ->> 'endedAt')::timestamptz > new_end);
  exception when invalid_datetime_format or datetime_field_overflow or invalid_parameter_value or invalid_text_representation then
    raise exception 'Invalid corrected time' using errcode = '22023';
  end;
  if new_end <= new_start then raise exception 'The end must be after the start' using errcode = '22023'; end if;
  if new_end > now() + interval '5 minutes' then raise exception 'The corrected time is in the future; check the date and time' using errcode = '22023'; end if;
  if pauses_outside then raise exception 'Pauses must lie inside the corrected time' using errcode = '22023'; end if;
  if w.occurrence_id is not null then
    select * into occ from public.schedule_occurrences where id = w.occurrence_id and owner_id = uid;
    if found and (new_start at time zone occ.timezone)::date not between occ.local_date and occ.local_date + 7 then
      raise exception 'The corrected start is outside the planned day''s window' using errcode = '22023';
    end if;
  end if;

  -- History holds the session fields only, never the sets (003 4.7).
  insert into public.workout_revisions(owner_id, session_id, revision, operation_id, snapshot)
    values (uid, eid, w.revision, oid, to_jsonb(w)) on conflict (session_id, revision) do nothing;
  update public.workout_sessions set started_at = new_start, ended_at = new_end, local_date = (new_start at time zone w.timezone)::date,
    pauses = new_pauses, revision = revision + 1 where id = eid;
  result := jsonb_build_object('id', eid, 'revision', base + 1);
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);
  return result;
end $$;
revoke all on function private.apply_session_correction(jsonb) from public, anon, authenticated;

-- MB-5's router, with session.correct added. Every other route is unchanged.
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
  elsif kind = 'session.correct' then
    return private.apply_session_correction(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;
