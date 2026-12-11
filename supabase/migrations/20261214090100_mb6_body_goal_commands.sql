-- MB-6: body and goal commands and reads (PRD 11.1, 11.2; AC05 Today sources, AC19, AC42).
--
-- Every member write to body_entries and goals is a command now, as MB-5 made meals and targets (003 3.2, 4.7): direct
-- INSERT and UPDATE are revoked and their policies dropped. A command carries an operation id (replay returns the first
-- result), a base revision (a stale one is 40001) and a payload; the owner comes from the session, never the body.
--   body.save    create (base 0) or replace a body entry; the local date is derived from the time and time zone
--   body.delete  soft-delete it; history keeps the earlier versions
--   goal.save    create (base 0) or revise a goal; a revision keeps the earlier goal, so a target edit never rewrites the
--                baseline records (PRD 11.2), and a member confirms a revised baseline the same way
--   goal.delete  soft-delete a goal; measurements and sessions are untouched
--   photo.save, photo.delete  progress photo metadata (20261214090200_mb6_private_photos.sql)
-- Gym staff reach none of this: every policy names the owner and the live-session check, with no gym, staff, consent or
-- sharing branch (PRD 16.1). The reads derive everything with the pure functions of 20261214090000_mb6_body_goals.sql.

-- ---------------------------------------------------------------- tables
alter table public.body_entries add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
alter table public.goals add column baseline_set_id uuid, add column deleted_at timestamptz,
  add column created_at timestamptz not null default now(), add column updated_at timestamptz not null default now();

-- One snapshot of each earlier version, written by the command that replaced or deleted it (003 4.7).
create table public.body_entry_revisions (
  body_entry_id uuid not null references public.body_entries(id),
  revision integer not null check (revision > 0),
  owner_id uuid not null references public.profiles(id),
  operation_id uuid not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  primary key (body_entry_id, revision)
);
create table public.goal_revisions (
  goal_id uuid not null references public.goals(id),
  revision integer not null check (revision > 0),
  owner_id uuid not null references public.profiles(id),
  operation_id uuid not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  primary key (goal_id, revision)
);
create index body_entry_revisions_owner_idx on public.body_entry_revisions(owner_id);
create index goal_revisions_owner_idx on public.goal_revisions(owner_id);
alter table public.body_entry_revisions enable row level security;
alter table public.goal_revisions enable row level security;
revoke all on public.body_entry_revisions, public.goal_revisions from public, anon, authenticated;
grant select on public.body_entry_revisions, public.goal_revisions to authenticated;
create policy owner_read on public.body_entry_revisions for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));
create policy owner_read on public.goal_revisions for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

revoke insert, update on public.body_entries, public.goals from authenticated;
drop policy if exists owner_insert on public.body_entries;
drop policy if exists owner_update on public.body_entries;
drop policy if exists owner_insert on public.goals;
drop policy if exists owner_update on public.goals;

-- ---------------------------------------------------------------- payload helpers
-- An ISO 8601 instant (Postgres alone would also take words such as 'yesterday' or 'infinity').
create function private.member_instant(p_value jsonb, p_label text) returns timestamptz
language plpgsql stable security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_value) is distinct from 'string' or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' then
    raise exception 'Invalid %', p_label using errcode = '22023';
  end if;
  return (p_value #>> '{}')::timestamptz;
exception when invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
  raise exception 'Invalid %', p_label using errcode = '22023';
end $$;
revoke all on function private.member_instant(jsonb, text) from public, anon, authenticated;

-- A JSON number, or null when the key is absent or null; anything else (a string, a boolean) is refused.
create function private.member_number(p_value jsonb, p_label text) returns numeric
language plpgsql immutable security invoker set search_path = '' as $$
begin
  if p_value is null or p_value = 'null'::jsonb then return null; end if;
  if jsonb_typeof(p_value) <> 'number' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return (p_value #>> '{}')::numeric;
end $$;
revoke all on function private.member_number(jsonb, text) from public, anon, authenticated;

create function private.member_date(p_value jsonb, p_label text) returns date
language plpgsql immutable security invoker set search_path = '' as $$
begin
  if p_value is null or p_value = 'null'::jsonb then return null; end if;
  if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return (p_value #>> '{}')::date;
exception when invalid_datetime_format or datetime_field_overflow then
  raise exception 'Invalid %', p_label using errcode = '22023';
end $$;
revoke all on function private.member_date(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- body.save, body.delete
create function private.body_save(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  stored public.body_entries; measured timestamptz; tz text; weight numeric; fat numeric; meas jsonb; note text; k text; v jsonb;
begin
  if exists (select 1 from jsonb_object_keys(p) as x(k) where x.k not in ('measuredAt', 'timezone', 'weightKg', 'bodyFat', 'measurements', 'notes')) then
    raise exception 'Invalid body entry' using errcode = '22023';
  end if;
  measured := private.member_instant(p -> 'measuredAt', 'measurement time');
  if measured > now() + interval '5 minutes' then raise exception 'The measurement time is in the future' using errcode = '22023'; end if;
  tz := p ->> 'timezone';
  if jsonb_typeof(p -> 'timezone') is distinct from 'string' or not exists (select 1 from pg_timezone_names where name = tz) then
    raise exception 'Invalid time zone' using errcode = '22023';
  end if;
  weight := private.member_number(p -> 'weightKg', 'weight');
  fat := private.member_number(p -> 'bodyFat', 'body fat');
  -- PRD 11.1: weight above 0 to 500 kg, length above 0 to 500 cm, body fat 0 to 100 %.
  if weight is not null and (weight <= 0 or weight > 500) then raise exception 'Weight must be above 0 and at most 500 kg' using errcode = '22023'; end if;
  if fat is not null and (fat < 0 or fat > 100) then raise exception 'Body fat must be from 0 to 100 %%' using errcode = '22023'; end if;
  meas := coalesce(nullif(p -> 'measurements', 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(meas) <> 'object' or (select count(*) from jsonb_object_keys(meas)) > 20 then raise exception 'Invalid measurements' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(meas) loop
    if k !~ '^[a-z][a-z0-9_]{0,39}$' or jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <= 0 or (v #>> '{}')::numeric > 500 then
      raise exception 'Measurements must be above 0 and at most 500' using errcode = '22023';
    end if;
  end loop;
  if p ? 'notes' and jsonb_typeof(p -> 'notes') is distinct from 'string' then raise exception 'Invalid notes' using errcode = '22023'; end if;
  note := coalesce(p ->> 'notes', '');
  if length(note) > 2000 then raise exception 'Notes are limited to 2,000 characters' using errcode = '22023'; end if;
  if weight is null and fat is null and meas = '{}'::jsonb and btrim(note) = '' then
    raise exception 'Enter a measurement or a note' using errcode = '22023';
  end if;

  if p_base = 0 then
    if exists (select 1 from public.body_entries where id = p_eid) then raise exception 'Body entry already exists' using errcode = '40001'; end if;
    insert into public.body_entries(id, owner_id, measured_at, local_date, timezone, weight_kg, body_fat, measurements, notes, revision)
      values (p_eid, p_uid, measured, (measured at time zone tz)::date, tz, weight, fat, meas, note, 1);
    return jsonb_build_object('id', p_eid, 'revision', 1);
  end if;
  select * into stored from public.body_entries where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Body entry not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Body entry changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'A deleted body entry cannot be edited' using errcode = '40001'; end if;
  insert into public.body_entry_revisions(body_entry_id, revision, owner_id, operation_id, snapshot)
    values (p_eid, stored.revision, p_uid, p_oid, to_jsonb(stored));
  update public.body_entries set measured_at = measured, local_date = (measured at time zone tz)::date, timezone = tz, weight_kg = weight,
    body_fat = fat, measurements = meas, notes = note, revision = stored.revision + 1, updated_at = now() where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;
revoke all on function private.body_save(uuid, uuid, uuid, integer, jsonb) from public, anon, authenticated;

create function private.body_delete(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare stored public.body_entries;
begin
  select * into stored from public.body_entries where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Body entry not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Body entry changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'Body entry already deleted' using errcode = '40001'; end if;
  insert into public.body_entry_revisions(body_entry_id, revision, owner_id, operation_id, snapshot)
    values (p_eid, stored.revision, p_uid, p_oid, to_jsonb(stored));
  update public.body_entries set deleted_at = now(), revision = stored.revision + 1, updated_at = now() where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;
revoke all on function private.body_delete(uuid, uuid, uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- the caller's facts
-- The caller's body entries in the pure functions' shape. Only the definers below call these; the owner filter is explicit.
create function private.body_entries_v1() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'measuredAt', b.measured_at, 'localDate', b.local_date, 'weightKg', b.weight_kg,
      'bodyFat', b.body_fat, 'measurements', b.measurements, 'deleted', b.deleted_at is not null)), '[]'::jsonb)
  from public.body_entries b where b.owner_id = (select auth.uid())
$$;
revoke all on function private.body_entries_v1() from public, anon, authenticated;

-- The caller's live sets of one exercise in completed, non-deleted sessions, as strength facts (the session's time zone gives
-- each set its local date). A deleted set is absent, so a baseline taken from it reads as gone.
create function private.strength_facts_v1(p_exercise_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', w.id, 'sessionStatus', w.status, 'sessionDeleted', w.deleted_at is not null, 'timezone', w.timezone,
      'setId', s.id, 'setType', s.set_type, 'setDeleted', s.deleted_at is not null, 'reps', s.reps, 'loadKg', s.load_kg,
      'performedAt', s.performed_at, 'exerciseId', i.x -> 'exercise' ->> 'id', 'exerciseVersion', (i.x -> 'exercise' ->> 'version')::integer,
      'loggingType', i.x -> 'exercise' ->> 'type', 'loadBasis', i.x -> 'exercise' ->> 'loadBasis')), '[]'::jsonb)
  from public.workout_sessions w
  join public.performed_sets s on s.session_id = w.id and s.owner_id = w.owner_id
  cross join lateral (select e.x from jsonb_array_elements(w.instances) as e(x) where e.x ->> 'id' = s.instance_id::text limit 1) as i
  where w.owner_id = (select auth.uid()) and w.status = 'completed' and w.deleted_at is null and s.deleted_at is null
    and i.x -> 'exercise' ->> 'id' = p_exercise_id::text
$$;
revoke all on function private.strength_facts_v1(uuid) from public, anon, authenticated;

-- A goal row in the pure functions' shape.
create function private.goal_input_v1(g public.goals) returns jsonb
language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_object('type', g.goal_type, 'metric', g.metric, 'exerciseId', g.exercise_id, 'exerciseVersion', g.exercise_version,
    'loadBasis', g.load_basis, 'fixedLoadKg', g.fixed_load_kg, 'baseline', g.baseline, 'baselineSetId', g.baseline_set_id,
    'baselineCutoff', g.baseline_cutoff, 'startDate', g.start_date, 'deadline', g.deadline, 'target', g.target,
    'rangeMin', g.range_min, 'rangeMax', g.range_max)
$$;
revoke all on function private.goal_input_v1(public.goals) from public, anon, authenticated;

-- ---------------------------------------------------------------- goal.save, goal.delete
create function private.goal_save(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  stored public.goals; g public.goals; ex public.exercises; source jsonb; source_value numeric; set_time timestamptz;
begin
  if exists (select 1 from jsonb_object_keys(p) as x(k) where x.k not in ('name', 'type', 'metric', 'exerciseId', 'exerciseVersion', 'loadBasis',
      'fixedLoadKg', 'baseline', 'baselineSetId', 'baselineCutoff', 'startDate', 'deadline', 'target', 'rangeMin', 'rangeMax', 'status', 'notes')) then
    raise exception 'Invalid goal' using errcode = '22023';
  end if;
  g.id := p_eid; g.owner_id := p_uid;
  if jsonb_typeof(p -> 'name') is distinct from 'string' or length(btrim(p ->> 'name')) not between 1 and 100 then raise exception 'Name the goal (up to 100 characters)' using errcode = '22023'; end if;
  g.name := btrim(p ->> 'name');
  g.goal_type := p ->> 'type'; g.metric := p ->> 'metric'; g.status := coalesce(p ->> 'status', 'active');
  if g.goal_type is null or g.goal_type not in ('loss', 'gain', 'maintenance', 'strength', 'custom') then raise exception 'Invalid goal type' using errcode = '22023'; end if;
  if g.status not in ('active', 'paused', 'completed') then raise exception 'Invalid goal status' using errcode = '22023'; end if;
  -- Only a metric the system tracks (PRD 11.2): body goals follow weight, strength goals one supported set metric, custom goals
  -- are manual checklists.
  if g.metric is null or (g.goal_type in ('loss', 'gain', 'maintenance') and g.metric <> 'weight')
     or (g.goal_type = 'strength' and g.metric not in ('max_load', 'e1rm', 'reps')) or (g.goal_type = 'custom' and g.metric <> 'manual') then
    raise exception 'That metric is not available for this goal type' using errcode = '22023';
  end if;
  if p ? 'notes' and jsonb_typeof(p -> 'notes') is distinct from 'string' then raise exception 'Invalid notes' using errcode = '22023'; end if;
  g.notes := coalesce(p ->> 'notes', '');
  if length(g.notes) > 2000 then raise exception 'Notes are limited to 2,000 characters' using errcode = '22023'; end if;
  g.baseline := private.member_number(p -> 'baseline', 'baseline');
  g.target := private.member_number(p -> 'target', 'target');
  g.range_min := private.member_number(p -> 'rangeMin', 'range');
  g.range_max := private.member_number(p -> 'rangeMax', 'range');
  g.fixed_load_kg := private.member_number(p -> 'fixedLoadKg', 'fixed load');
  g.start_date := private.member_date(p -> 'startDate', 'start date');
  g.deadline := private.member_date(p -> 'deadline', 'target date');
  g.baseline_cutoff := private.member_instant(p -> 'baselineCutoff', 'baseline time');
  if g.baseline is null or g.target is null or g.start_date is null then raise exception 'Enter the baseline, target and start date' using errcode = '22023'; end if;
  if g.deadline is not null and g.deadline < g.start_date then raise exception 'The target date must be on or after the start date' using errcode = '22023'; end if;
  if abs(g.baseline) > 100000 or abs(g.target) > 100000 then raise exception 'Invalid goal value' using errcode = '22023'; end if;
  if g.goal_type = 'loss' and g.target > g.baseline then raise exception 'A loss goal''s target must not be above its baseline' using errcode = '22023'; end if;
  if g.goal_type = 'gain' and g.target < g.baseline then raise exception 'A gain goal''s target must not be below its baseline' using errcode = '22023'; end if;
  if g.goal_type = 'maintenance' then
    if g.range_min is null or g.range_max is null or g.range_min > g.range_max then raise exception 'Enter the range, lower bound first' using errcode = '22023'; end if;
  elsif g.range_min is not null or g.range_max is not null then raise exception 'Only a maintenance goal has a range' using errcode = '22023';
  end if;
  if g.goal_type in ('loss', 'gain', 'maintenance') and (g.baseline <= 0 or g.baseline > 500 or g.target <= 0 or g.target > 500
      or g.range_min <= 0 or g.range_max > 500) then
    raise exception 'Weight must be above 0 and at most 500 kg' using errcode = '22023';
  end if;

  if g.goal_type = 'strength' then
    -- PRD 11.2: an exercise id and version the member may use, its own load basis (never assistance), and for reps a fixed
    -- canonical load that is zero only for an unloaded bodyweight exercise.
    begin
      g.exercise_id := (p ->> 'exerciseId')::uuid; g.exercise_version := (p ->> 'exerciseVersion')::integer;
    exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Choose an exercise' using errcode = '22023';
    end;
    select * into ex from public.exercises e where e.id = g.exercise_id and e.version = g.exercise_version and (e.owner_id is null or e.owner_id = p_uid);
    if not found then raise exception 'Choose an exercise' using errcode = '22023'; end if;
    g.load_basis := p ->> 'loadBasis';
    if g.load_basis is distinct from ex.load_basis or ex.load_basis = 'assistance' or ex.logging_type not in ('resistance', 'bodyweight') then
      raise exception 'That exercise''s load basis does not support this goal' using errcode = '22023';
    end if;
    if g.metric = 'e1rm' and ex.logging_type <> 'resistance' then raise exception 'e1RM needs a loaded exercise' using errcode = '22023'; end if;
    if g.metric = 'reps' then
      if g.fixed_load_kg is null or g.fixed_load_kg < 0 or g.fixed_load_kg > 2000 or (g.fixed_load_kg = 0 and ex.load_basis <> 'none') then
        raise exception 'Enter the fixed load for the reps target' using errcode = '22023';
      end if;
    elsif g.fixed_load_kg is not null then raise exception 'Only a reps goal has a fixed load' using errcode = '22023';
    end if;
    if g.baseline < 0 or g.target <= 0 then raise exception 'Invalid goal value' using errcode = '22023'; end if;
    -- A baseline from a set is that set's value for this goal; its cutoff is no earlier than the set.
    if p -> 'baselineSetId' is not null and p -> 'baselineSetId' <> 'null'::jsonb then
      begin
        g.baseline_set_id := (p ->> 'baselineSetId')::uuid;
      exception when invalid_text_representation then raise exception 'Choose the baseline set' using errcode = '22023';
      end;
      select f.x, (f.x ->> 'performedAt')::timestamptz into source, set_time
        from jsonb_array_elements(private.strength_facts_v1(g.exercise_id)) as f(x) where f.x ->> 'setId' = g.baseline_set_id::text;
      source_value := private.strength_fact_value_v1(private.goal_input_v1(g), source);
      if source is null or source_value is null then raise exception 'Choose the baseline set' using errcode = '22023'; end if;
      if round(source_value, 6) <> round(g.baseline, 6) then raise exception 'The baseline does not match the chosen set' using errcode = '22023'; end if;
      if g.baseline_cutoff < set_time then raise exception 'The baseline time is before the chosen set' using errcode = '22023'; end if;
    end if;
  elsif coalesce(p -> 'exerciseId', 'null'::jsonb) <> 'null'::jsonb or coalesce(p -> 'exerciseVersion', 'null'::jsonb) <> 'null'::jsonb
     or coalesce(p -> 'loadBasis', 'null'::jsonb) <> 'null'::jsonb or g.fixed_load_kg is not null
     or coalesce(p -> 'baselineSetId', 'null'::jsonb) <> 'null'::jsonb then
    raise exception 'Only a strength goal names an exercise' using errcode = '22023';
  end if;

  if p_base = 0 then
    if exists (select 1 from public.goals where id = p_eid) then raise exception 'Goal already exists' using errcode = '40001'; end if;
    insert into public.goals(id, owner_id, name, goal_type, metric, exercise_id, exercise_version, load_basis, fixed_load_kg, baseline, baseline_set_id,
      baseline_cutoff, start_date, deadline, target, range_min, range_max, status, notes, revision)
    values (p_eid, p_uid, g.name, g.goal_type, g.metric, g.exercise_id, g.exercise_version, g.load_basis, g.fixed_load_kg, g.baseline, g.baseline_set_id,
      g.baseline_cutoff, g.start_date, g.deadline, g.target, g.range_min, g.range_max, g.status, g.notes, 1);
    return jsonb_build_object('id', p_eid, 'revision', 1);
  end if;
  select * into stored from public.goals where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Goal not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Goal changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'A deleted goal cannot be edited' using errcode = '40001'; end if;
  insert into public.goal_revisions(goal_id, revision, owner_id, operation_id, snapshot) values (p_eid, stored.revision, p_uid, p_oid, to_jsonb(stored));
  update public.goals set name = g.name, goal_type = g.goal_type, metric = g.metric, exercise_id = g.exercise_id, exercise_version = g.exercise_version,
    load_basis = g.load_basis, fixed_load_kg = g.fixed_load_kg, baseline = g.baseline, baseline_set_id = g.baseline_set_id,
    baseline_cutoff = g.baseline_cutoff, start_date = g.start_date, deadline = g.deadline, target = g.target, range_min = g.range_min,
    range_max = g.range_max, status = g.status, notes = g.notes, revision = stored.revision + 1, updated_at = now()
   where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;
revoke all on function private.goal_save(uuid, uuid, uuid, integer, jsonb) from public, anon, authenticated;

create function private.goal_delete(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare stored public.goals;
begin
  select * into stored from public.goals where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Goal not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Goal changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'Goal already deleted' using errcode = '40001'; end if;
  insert into public.goal_revisions(goal_id, revision, owner_id, operation_id, snapshot) values (p_eid, stored.revision, p_uid, p_oid, to_jsonb(stored));
  update public.goals set deleted_at = now(), revision = stored.revision + 1, updated_at = now() where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;
revoke all on function private.goal_delete(uuid, uuid, uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- the command entry point
create function private.apply_body_goal_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if length(p_operation::text) > 100000
     or jsonb_typeof(coalesce(p_operation -> 'dependencies', '[]'::jsonb)) is distinct from 'array'
     or jsonb_array_length(coalesce(p_operation -> 'dependencies', '[]'::jsonb)) > 50 then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  if oid is null or eid is null or base is null or base < 0 or kind is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  if kind in ('body.delete', 'goal.delete', 'photo.delete') and base < 1 then raise exception 'Invalid operation' using errcode = '22023'; end if;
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
  if kind = 'body.save' then result := private.body_save(uid, oid, eid, base, payload);
  elsif kind = 'body.delete' then result := private.body_delete(uid, oid, eid, base);
  elsif kind = 'goal.save' then result := private.goal_save(uid, oid, eid, base, payload);
  elsif kind = 'goal.delete' then result := private.goal_delete(uid, oid, eid, base);
  -- Defined in 20261214090200_mb6_private_photos.sql (PL/pgSQL binds them when first called).
  elsif kind = 'photo.save' then result := private.photo_save(uid, eid, base, payload);
  elsif kind = 'photo.delete' then result := private.photo_delete(uid, eid, base);
  else raise exception 'Unsupported operation' using errcode = '22023';
  end if;
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);
  return result;
end $$;
revoke all on function private.apply_body_goal_operation(jsonb) from public, anon, authenticated;

-- MB-4's router, with the body and goal kinds added. Every other route is unchanged.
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
  elsif kind in ('body.save', 'body.delete', 'goal.save', 'goal.delete', 'photo.save', 'photo.delete') then
    return private.apply_body_goal_operation(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------- reads
-- Private definers (the pure functions stay closed to the API roles), each behind a public invoker wrapper. Each one requires
-- an active member and reads only that member's rows; "today" is the member's own (private.member_today).
create function private.body_trend_read(p_metric text, p_date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare entries jsonb; d date;
begin
  if (select auth.uid()) is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  if p_metric is null or p_metric !~ '^(weight|bodyFat|measurement:[a-z][a-z0-9_]{0,39})$' then raise exception 'Invalid metric' using errcode = '22023'; end if;
  d := coalesce(p_date, private.member_today());
  entries := private.body_entries_v1();
  return jsonb_build_object('metric', p_metric, 'date', d,
    'latest', private.body_latest_v1(entries, p_metric),
    'sevenDay', private.body_moving_average_v1(entries, p_metric, d),
    'week', private.body_week_mean_v1(entries, p_metric, d),
    'daily', (select coalesce(jsonb_agg(x.v order by x.v ->> 'localDate'), '[]'::jsonb)
              from jsonb_array_elements(private.body_daily_values_v1(entries, p_metric)) as x(v)
              where (x.v ->> 'localDate')::date between d - 6 and d));
end $$;

create function private.goal_progress_read() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare entries jsonb; today date;
begin
  if (select auth.uid()) is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  today := private.member_today();
  entries := private.body_entries_v1();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'revision', g.revision, 'name', g.name, 'type', g.goal_type, 'metric', g.metric,
      'status', g.status, 'startDate', g.start_date, 'deadline', g.deadline, 'baseline', private.training_decimal_v1(g.baseline),
      'target', private.training_decimal_v1(g.target),
      'progress', case
        when g.goal_type = 'custom' then jsonb_build_object('state', 'manual')
        when g.goal_type = 'strength' then private.strength_goal_status_v1(private.goal_input_v1(g), private.strength_facts_v1(g.exercise_id), today)
        else private.numeric_goal_status_v1(private.goal_input_v1(g), private.body_latest_v1(entries, 'weight')) end)
      order by g.created_at, g.id), '[]'::jsonb)
    from public.goals g where g.owner_id = (select auth.uid()) and g.deleted_at is null);
end $$;

revoke all on function private.body_trend_read(text, date), private.goal_progress_read() from public, anon;
grant execute on function private.body_trend_read(text, date), private.goal_progress_read() to authenticated;

-- The latest daily value, the seven-day mean with its count, the Monday-to-Sunday week and the week's daily values of one body
-- metric on a date (the member's today by default). Values are decimal strings (003 4.9).
create function public.body_trend_v1(p_metric text default 'weight', p_date date default null) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.body_trend_read(p_metric, p_date) $$;
-- Every live goal with its progress: not_measured, progress, in_range, outside_range, baseline_only, baseline_needs_review or
-- manual.
create function public.goal_progress_v1() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.goal_progress_read() $$;
revoke all on function public.body_trend_v1(text, date), public.goal_progress_v1() from public, anon;
grant execute on function public.body_trend_v1(text, date), public.goal_progress_v1() to authenticated;
