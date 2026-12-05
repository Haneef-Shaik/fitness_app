-- MB-2 (PRD 4.1, 6.1-6.3, 4.3): training-plan commands and reads.
-- Commands travel through apply_operation_v1 as new operation kinds, with the same envelope, idempotency, outcome replay and
-- base-revision rule as the session commands. entityId is the exercise or programme; baseRevision is the exercise's latest
-- version or the programme's version (0 creates). Reads are invoker functions over RLS, so a member sees only their own rows.
-- Every function is revoked from PUBLIC and anon first: new functions are executable by PUBLIC by default.

-- ---------------------------------------------------------------- small checked-input helpers
create function private.plan_uuid(p_value jsonb, p_label text) returns uuid language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_value) is distinct from 'string' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return (p_value #>> '{}')::uuid;
exception when invalid_text_representation then
  raise exception 'Invalid %', p_label using errcode = '22023';
end $$;

create function private.plan_text(p_value jsonb, p_label text, p_min integer, p_max integer) returns text language plpgsql immutable set search_path = '' as $$
declare trimmed text;
begin
  if jsonb_typeof(p_value) is distinct from 'string' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  trimmed := btrim(p_value #>> '{}');
  if length(trimmed) not between p_min and p_max then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return trimmed;
end $$;

-- A whole number, or `p_default` when the key is absent; anything else (text, fraction, null) is refused.
create function private.plan_int(p_value jsonb, p_label text, p_default integer) returns integer language plpgsql immutable set search_path = '' as $$
declare n numeric;
begin
  if p_value is null then
    if p_default is null then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
    return p_default;
  end if;
  if jsonb_typeof(p_value) is distinct from 'number' then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  n := (p_value #>> '{}')::numeric;
  if n <> trunc(n) or abs(n) > 1000000 then raise exception 'Invalid %', p_label using errcode = '22023'; end if;
  return n::integer;
end $$;

-- Position of the element whose "id" is p_id (0-based), or -1.
create function private.plan_index_of(p_array jsonb, p_id text) returns integer language sql immutable set search_path = '' as $$
  select coalesce((select (t.ord - 1)::integer from jsonb_array_elements(p_array) with ordinality t(e, ord) where t.e ->> 'id' = p_id), -1)
$$;
create function private.plan_remove_at(p_array jsonb, p_index integer) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(t.e order by t.ord), '[]'::jsonb) from jsonb_array_elements(p_array) with ordinality t(e, ord) where t.ord <> p_index + 1
$$;
create function private.plan_insert_at(p_array jsonb, p_index integer, p_item jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(s.e order by s.o), '[]'::jsonb) from (
    select t.e, t.ord * 2 as o from jsonb_array_elements(p_array) with ordinality t(e, ord) where t.ord <= p_index
    union all select p_item, p_index * 2 + 1
    union all select t.e, t.ord * 2 from jsonb_array_elements(p_array) with ordinality t(e, ord) where t.ord > p_index
  ) s
$$;
-- Weekdays: a list of distinct whole numbers 0..6 (0 = Sunday, as the schedule generator reads them).
create function private.plan_weekdays(p_value jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null then return '[]'::jsonb; end if;
  if jsonb_typeof(p_value) is distinct from 'array' or jsonb_array_length(p_value) > 7 then
    raise exception 'Invalid weekdays' using errcode = '22023';
  end if;
  -- A case, not an OR chain: SQL does not promise an evaluation order, and a text element must never reach the numeric cast.
  if exists (select 1 from jsonb_array_elements(p_value) e
              where case when jsonb_typeof(e) = 'number' then (e #>> '{}')::numeric not between 0 and 6 or (e #>> '{}')::numeric <> trunc((e #>> '{}')::numeric) else true end) then
    raise exception 'Invalid weekdays' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct (e #>> '{}')::numeric) from jsonb_array_elements(p_value) e) then
    raise exception 'Invalid weekdays' using errcode = '22023';
  end if;
  return p_value;
end $$;
revoke all on function private.plan_uuid(jsonb, text), private.plan_text(jsonb, text, integer, integer), private.plan_int(jsonb, text, integer),
  private.plan_index_of(jsonb, text), private.plan_remove_at(jsonb, integer), private.plan_insert_at(jsonb, integer, jsonb),
  private.plan_weekdays(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- schedule reconciliation
-- Recurrence edits affect future pending occurrences only (PRD 6.2). A pending, unreserved occurrence dated today or later is
-- cancelled when its day is gone, has no exercises left (the generator never schedules an empty day) or no longer recurs on its
-- weekday; history, reserved and completed occurrences are untouched. The programme's schedule then generates what is missing
-- within the rolling horizon.
create function private.reconcile_schedule(p_programme uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.programmes;
begin
  select * into p from public.programmes where id = p_programme and owner_id = uid;
  if not found then return; end if;
  update public.schedule_occurrences o set status = 'cancelled', revision = o.revision + 1
   where o.owner_id = uid and o.programme_id = p.id and o.status = 'pending' and o.session_id is null
     and o.local_date >= (now() at time zone o.timezone)::date
     and not exists (select 1 from jsonb_array_elements(p.days) d
       where d ->> 'id' = o.day_id::text and jsonb_array_length(d -> 'exercises') > 0
         and (d -> 'weekdays') @> jsonb_build_array(extract(dow from o.local_date)::integer));
  perform private.refresh_schedule(p.id);
end $$;
revoke all on function private.reconcile_schedule(uuid) from public, anon, authenticated;

-- The app's own refresh takes the per-member lock every command takes, so it cannot interleave with an archive or a day edit and
-- generate occurrences for a programme or day that command has just removed. (Same signature and grants as the scheduling migration.)
create or replace function private.refresh_my_schedules() returns void language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  if not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  for pid in select programme_id from public.programme_schedules where owner_id = auth.uid() loop perform private.refresh_schedule(pid); end loop;
end $$;

-- ---------------------------------------------------------------- exercise commands
create function private.plan_exercise_save(p_uid uuid, p_id uuid, p_base integer, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ex jsonb := p_payload -> 'exercise'; latest integer; cur public.exercises; draft jsonb; element text; list text;
begin
  if jsonb_typeof(ex) is distinct from 'object' or ex ->> 'id' is distinct from p_id::text then
    raise exception 'Invalid exercise' using errcode = '22023';
  end if;
  perform private.plan_text(ex -> 'name', 'exercise name', 1, 100);
  perform private.plan_text(ex -> 'equipment', 'equipment', 1, 100);
  draft := jsonb_build_object('id', ex -> 'id', 'version', p_base + 1, 'name', to_jsonb(private.plan_text(ex -> 'name', 'exercise name', 1, 100)),
    'type', ex -> 'type', 'loadBasis', ex -> 'loadBasis', 'multiplier', ex -> 'multiplier',
    'equipment', to_jsonb(private.plan_text(ex -> 'equipment', 'equipment', 1, 100)),
    'primaryMuscles', ex -> 'primaryMuscles', 'secondaryMuscles', ex -> 'secondaryMuscles',
    'instructions', ex -> 'instructions', 'aliases', ex -> 'aliases', 'ownerId', to_jsonb(p_uid), 'archived', false);
  perform private.assert_contract('exercise', draft);
  for list in select unnest(array['primaryMuscles', 'secondaryMuscles', 'aliases']) loop
    for element in select jsonb_array_elements_text(draft -> list) loop
      if length(btrim(element)) not between 1 and 100 then raise exception 'Invalid %', list using errcode = '22023'; end if;
    end loop;
  end loop;
  select max(version) into latest from public.exercises where id = p_id;
  if p_base = 0 then
    if latest is not null then raise exception 'Exercise already exists' using errcode = '40001'; end if;
  else
    select * into cur from public.exercises where id = p_id and version = latest;
    if latest is null or (cur.owner_id is not null and cur.owner_id <> p_uid) then raise exception 'Exercise not found' using errcode = '42501'; end if;
    if cur.owner_id is null then raise exception 'Catalogue exercises are read-only' using errcode = '42501'; end if;
    if latest <> p_base then raise exception 'Exercise changed; review the current version' using errcode = '40001'; end if;
    if cur.archived then raise exception 'Restore the exercise before editing it' using errcode = '22023'; end if;
  end if;
  insert into public.exercises(id, version, owner_id, name, logging_type, load_basis, multiplier, equipment, primary_muscles,
      secondary_muscles, instructions, aliases, archived, source)
  values (p_id, p_base + 1, p_uid, draft ->> 'name', draft ->> 'type', draft ->> 'loadBasis', (draft ->> 'multiplier')::integer,
      draft ->> 'equipment', array(select jsonb_array_elements_text(draft -> 'primaryMuscles')),
      array(select jsonb_array_elements_text(draft -> 'secondaryMuscles')), draft ->> 'instructions',
      array(select jsonb_array_elements_text(draft -> 'aliases')), false, 'member');
  return jsonb_build_object('id', p_id, 'revision', p_base + 1);
end $$;

create function private.plan_exercise_archive(p_uid uuid, p_id uuid, p_base integer, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare latest integer; cur public.exercises; flag boolean;
begin
  if jsonb_typeof(p_payload -> 'archived') is distinct from 'boolean' then raise exception 'Invalid archived flag' using errcode = '22023'; end if;
  flag := (p_payload ->> 'archived')::boolean;
  select max(version) into latest from public.exercises where id = p_id;
  select * into cur from public.exercises where id = p_id and version = latest;
  if latest is null or (cur.owner_id is not null and cur.owner_id <> p_uid) then raise exception 'Exercise not found' using errcode = '42501'; end if;
  if cur.owner_id is null then raise exception 'Catalogue exercises are read-only' using errcode = '42501'; end if;
  if latest <> p_base then raise exception 'Exercise changed; review the current version' using errcode = '40001'; end if;
  -- Every version carries the flag, so the default picker and the history agree. A session keeps its own snapshot.
  update public.exercises set archived = flag where id = p_id and owner_id = p_uid;
  return jsonb_build_object('id', p_id, 'revision', p_base);
end $$;
revoke all on function private.plan_exercise_save(uuid, uuid, integer, jsonb), private.plan_exercise_archive(uuid, uuid, integer, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- programme commands
-- The exercise snapshot a prescription stores is built here from the exercise row, never taken from the client.
create function private.plan_prescription(p_uid uuid, p_payload jsonb, p_existing jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ex public.exercises; eid uuid; ever integer; snapshot jsonb;
begin
  if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Invalid prescription' using errcode = '22023'; end if;
  eid := private.plan_uuid(p_payload -> 'exerciseId', 'exercise');
  ever := private.plan_int(p_payload -> 'exerciseVersion', 'exercise version', null);
  select * into ex from public.exercises where id = eid and version = ever and (owner_id is null or owner_id = p_uid);
  if not found then raise exception 'Exercise unavailable' using errcode = '22023'; end if;
  if ex.archived and not (p_existing is not null and p_existing #>> '{exercise,id}' = eid::text and (p_existing #>> '{exercise,version}')::integer = ever) then
    raise exception 'Restore the exercise before adding it' using errcode = '22023';
  end if;
  snapshot := jsonb_build_object('id', ex.id, 'version', ex.version, 'name', ex.name, 'type', ex.logging_type, 'loadBasis', ex.load_basis,
    'multiplier', ex.multiplier, 'equipment', ex.equipment, 'primaryMuscles', to_jsonb(ex.primary_muscles),
    'secondaryMuscles', to_jsonb(ex.secondary_muscles), 'instructions', ex.instructions, 'aliases', to_jsonb(ex.aliases),
    'ownerId', ex.owner_id, 'archived', ex.archived);
  return jsonb_build_object('id', private.plan_uuid(p_payload -> 'id', 'prescription id'), 'exercise', snapshot, 'sets', p_payload -> 'sets',
    'repsMin', p_payload -> 'repsMin', 'repsMax', p_payload -> 'repsMax', 'loadKg', p_payload -> 'loadKg',
    'durationSeconds', p_payload -> 'durationSeconds', 'distanceMetres', p_payload -> 'distanceMetres',
    'restSeconds', p_payload -> 'restSeconds', 'supersetId', p_payload -> 'supersetId');
end $$;
revoke all on function private.plan_prescription(uuid, jsonb, jsonb) from public, anon, authenticated;

create function private.plan_programme_edit(p_uid uuid, p_id uuid, p_base integer, p_kind text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.programmes; src jsonb; v_days jsonb; day jsonb; didx integer; pidx integer; pos integer; len integer;
  rx jsonb; old_rx jsonb; day_id text; rx_id text; new_name text; new_desc text; flag boolean; next_version integer;
begin
  if p_kind = 'programme.create' then
    src := p_payload -> 'programme';
    if p_base <> 0 or jsonb_typeof(src) is distinct from 'object' or src ->> 'id' is distinct from p_id::text then raise exception 'Invalid programme' using errcode = '22023'; end if;
    new_name := private.plan_text(src -> 'name', 'programme name', 1, 100);
    new_desc := coalesce(private.plan_text(coalesce(src -> 'description', '""'::jsonb), 'description', 0, 2000), '');
    if exists (select 1 from public.programmes where id = p_id) then raise exception 'Programme already exists' using errcode = '40001'; end if;
    insert into public.programmes(id, owner_id, name, description, version, days) values (p_id, p_uid, new_name, new_desc, 1, '[]'::jsonb);
    return jsonb_build_object('id', p_id, 'revision', 1);
  end if;

  select * into p from public.programmes where id = p_id and owner_id = p_uid for update;
  if not found then raise exception 'Programme not found' using errcode = '42501'; end if;
  if p.version <> p_base then raise exception 'Programme changed; review the current version' using errcode = '40001'; end if;
  next_version := p.version + 1;

  if p_kind = 'programme.restore' then
    if not p.archived then raise exception 'The programme is not archived' using errcode = '22023'; end if;
    -- Restoring brings the plan back, not its schedule: cancelled occurrences stay cancelled and the member schedules again.
    update public.programmes set archived = false, current = false, version = next_version, updated_at = now() where id = p_id;
    return jsonb_build_object('id', p_id, 'revision', next_version);
  elsif p_kind = 'programme.archive' then
    if p.archived then raise exception 'The programme is already archived' using errcode = '22023'; end if;
    update public.programmes set archived = true, current = false, version = next_version, updated_at = now() where id = p_id;
    update public.schedule_occurrences o set status = 'cancelled', revision = o.revision + 1
     where o.owner_id = p_uid and o.programme_id = p_id and o.status = 'pending' and o.session_id is null
       and o.local_date >= (now() at time zone o.timezone)::date;
    delete from public.programme_schedules where programme_id = p_id and owner_id = p_uid;
    return jsonb_build_object('id', p_id, 'revision', next_version);
  end if;
  if p.archived then raise exception 'Restore the programme before editing it' using errcode = '22023'; end if;

  v_days := p.days;
  if p_kind = 'programme.update' then
    if (p_payload -> 'name') is null and (p_payload -> 'description') is null and (p_payload -> 'current') is null then raise exception 'Nothing to update' using errcode = '22023'; end if;
    new_name := case when (p_payload -> 'name') is not null then private.plan_text(p_payload -> 'name', 'programme name', 1, 100) else p.name end;
    new_desc := case when (p_payload -> 'description') is not null then private.plan_text(p_payload -> 'description', 'description', 0, 2000) else p.description end;
    flag := p.current;
    if (p_payload -> 'current') is not null then
      if jsonb_typeof(p_payload -> 'current') is distinct from 'boolean' then raise exception 'Invalid current flag' using errcode = '22023'; end if;
      flag := (p_payload ->> 'current')::boolean;
    end if;
    if flag and not p.current then update public.programmes set current = false where owner_id = p_uid and current and id <> p_id; end if;
    update public.programmes set name = new_name, description = new_desc, current = flag, version = next_version, updated_at = now() where id = p_id;
    return jsonb_build_object('id', p_id, 'revision', next_version);

  elsif p_kind = 'day.save' then
    src := p_payload -> 'day';
    if jsonb_typeof(src) is distinct from 'object' then raise exception 'Invalid day' using errcode = '22023'; end if;
    day_id := private.plan_uuid(src -> 'id', 'day id')::text;
    didx := private.plan_index_of(v_days, day_id);
    len := jsonb_array_length(v_days);
    day := jsonb_build_object('id', day_id, 'name', private.plan_text(src -> 'name', 'day name', 1, 100),
      -- A field left out of an edit keeps its stored value (a new day starts empty), so a partial edit never wipes the recurrence.
      'notes', case when (src -> 'notes') is null and didx >= 0 then v_days -> didx -> 'notes'
                    else to_jsonb(coalesce(private.plan_text(coalesce(src -> 'notes', '""'::jsonb), 'notes', 0, 2000), '')) end,
      'exercises', case when didx >= 0 then v_days -> didx -> 'exercises' else '[]'::jsonb end,
      'weekdays', case when (src -> 'weekdays') is null and didx >= 0 then v_days -> didx -> 'weekdays'
                       else private.plan_weekdays(src -> 'weekdays') end);
    pos := private.plan_int(p_payload -> 'position', 'position', case when didx >= 0 then didx else len end);
    if pos < 0 or pos > (case when didx >= 0 then len - 1 else len end) then raise exception 'Invalid position' using errcode = '22023'; end if;
    if didx >= 0 then v_days := private.plan_remove_at(v_days, didx); end if;
    v_days := private.plan_insert_at(v_days, pos, day);

  elsif p_kind in ('day.move', 'day.remove') then
    day_id := private.plan_uuid(p_payload -> 'dayId', 'day id')::text;
    didx := private.plan_index_of(v_days, day_id);
    if didx < 0 then raise exception 'Day not found' using errcode = '22023'; end if;
    day := v_days -> didx;
    v_days := private.plan_remove_at(v_days, didx);
    if p_kind = 'day.move' then
      pos := private.plan_int(p_payload -> 'position', 'position', null);
      if pos < 0 or pos > jsonb_array_length(v_days) then raise exception 'Invalid position' using errcode = '22023'; end if;
      v_days := private.plan_insert_at(v_days, pos, day);
    end if;

  elsif p_kind in ('prescription.save', 'prescription.move', 'prescription.remove') then
    day_id := private.plan_uuid(p_payload -> 'dayId', 'day id')::text;
    didx := private.plan_index_of(v_days, day_id);
    if didx < 0 then raise exception 'Day not found' using errcode = '22023'; end if;
    day := v_days -> didx;
    if p_kind = 'prescription.save' then
      rx_id := private.plan_uuid(p_payload -> 'prescription' -> 'id', 'prescription id')::text;
      pidx := private.plan_index_of(day -> 'exercises', rx_id);
      old_rx := case when pidx >= 0 then day -> 'exercises' -> pidx else null end;
      if pidx < 0 and exists (select 1 from jsonb_array_elements(v_days) d, jsonb_array_elements(d -> 'exercises') x where x ->> 'id' = rx_id) then
        raise exception 'Prescription id already used in this programme' using errcode = '22023';
      end if;
      rx := private.plan_prescription(p_uid, p_payload -> 'prescription', old_rx);
      len := jsonb_array_length(day -> 'exercises');
      pos := private.plan_int(p_payload -> 'position', 'position', case when pidx >= 0 then pidx else len end);
      if pos < 0 or pos > (case when pidx >= 0 then len - 1 else len end) then raise exception 'Invalid position' using errcode = '22023'; end if;
      day := jsonb_set(day, '{exercises}', private.plan_insert_at(case when pidx >= 0 then private.plan_remove_at(day -> 'exercises', pidx) else day -> 'exercises' end, pos, rx));
    else
      rx_id := private.plan_uuid(p_payload -> 'prescriptionId', 'prescription id')::text;
      pidx := private.plan_index_of(day -> 'exercises', rx_id);
      if pidx < 0 then raise exception 'Prescription not found' using errcode = '22023'; end if;
      rx := day -> 'exercises' -> pidx;
      day := jsonb_set(day, '{exercises}', private.plan_remove_at(day -> 'exercises', pidx));
      if p_kind = 'prescription.move' then
        pos := private.plan_int(p_payload -> 'position', 'position', null);
        if pos < 0 or pos > jsonb_array_length(day -> 'exercises') then raise exception 'Invalid position' using errcode = '22023'; end if;
        day := jsonb_set(day, '{exercises}', private.plan_insert_at(day -> 'exercises', pos, rx));
      end if;
    end if;
    v_days := jsonb_set(v_days, array[didx::text], day);
  else
    raise exception 'Unsupported operation' using errcode = '22023';
  end if;

  update public.programmes set days = v_days, version = next_version, updated_at = now() where id = p_id;
  -- Prescriptions too: a day emptied of exercises stops being scheduled, and a day given its first exercise starts to be.
  if p_kind in ('day.save', 'day.remove', 'prescription.save', 'prescription.remove') then perform private.reconcile_schedule(p_id); end if;
  return jsonb_build_object('id', p_id, 'revision', next_version);
end $$;
revoke all on function private.plan_programme_edit(uuid, uuid, integer, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- the command entry points
create function private.apply_plan_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if kind = 'exercise.save' then result := private.plan_exercise_save(uid, eid, base, payload);
  elsif kind = 'exercise.archive' then result := private.plan_exercise_archive(uid, eid, base, payload);
  elsif kind in ('programme.create', 'programme.update', 'programme.archive', 'programme.restore', 'day.save', 'day.move', 'day.remove',
                 'prescription.save', 'prescription.move', 'prescription.remove') then
    result := private.plan_programme_edit(uid, eid, base, kind, payload);
  else raise exception 'Unsupported operation' using errcode = '22023';
  end if;
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);
  return result;
end $$;
revoke all on function private.apply_plan_operation(jsonb) from public, anon, authenticated;

-- programme.save (a whole programme at once, used by the offline outbox) stays, but archiving and restoring are commands with
-- their own effects on the schedule, and a changed set of days reconciles the schedule as day.save does.
create function private.apply_programme_save(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); eid uuid; src jsonb; was_archived boolean; result jsonb;
begin
  if uid is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  if not exists (select 1 from public.mutation_outcomes where id = (p_operation ->> 'id')::uuid) then
    eid := (p_operation ->> 'entityId')::uuid;
    src := p_operation -> 'payload' -> 'programme';
    select archived into was_archived from public.programmes where id = eid and owner_id = uid;
    if coalesce((src ->> 'archived')::boolean, false) is distinct from coalesce(was_archived, false) then
      raise exception 'Use programme.archive or programme.restore to change the archived state' using errcode = '22023';
    end if;
  end if;
  result := private.apply_member_operation_sessions(p_operation);
  perform private.reconcile_schedule((p_operation ->> 'entityId')::uuid);
  return result;
end $$;
revoke all on function private.apply_programme_save(jsonb) from public, anon, authenticated;

alter function private.apply_member_operation(jsonb) rename to apply_member_operation_sessions;
revoke all on function private.apply_member_operation_sessions(jsonb) from public, anon, authenticated;
create function private.apply_member_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare kind text := p_operation ->> 'kind';
begin
  if kind in ('exercise.save', 'exercise.archive', 'programme.create', 'programme.update', 'programme.archive', 'programme.restore',
              'day.save', 'day.move', 'day.remove', 'prescription.save', 'prescription.move', 'prescription.remove') then
    return private.apply_plan_operation(p_operation);
  elsif kind = 'programme.save' then
    return private.apply_programme_save(p_operation);
  elsif kind in ('session.create', 'session.update', 'session.finish', 'session.delete', 'session.restore', 'set.commit', 'set.edit',
                 'set.delete', 'set.restore') then
    return private.apply_member_operation_sessions(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;
revoke all on function private.apply_member_operation(jsonb) from public, anon;
grant execute on function private.apply_member_operation(jsonb) to authenticated;

-- ---------------------------------------------------------------- reads (invoker over RLS)
create function public.search_exercises_v1(p_query text default null, p_archived text default 'exclude', p_equipment text default null,
  p_muscle text default null, p_scope text default 'all', p_limit integer default 50) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare pattern text; result jsonb;
begin
  if length(coalesce(p_query, '')) > 100 or length(coalesce(p_equipment, '')) > 100 or length(coalesce(p_muscle, '')) > 100
     or p_archived is null or p_archived not in ('exclude', 'include', 'only') or p_scope is null or p_scope not in ('all', 'mine', 'catalogue')
     or p_limit is null or p_limit not between 1 and 200 then
    raise exception 'Invalid search' using errcode = '22023';
  end if;
  pattern := case when btrim(coalesce(p_query, '')) = '' then null
    else '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  select coalesce(jsonb_agg(row_json order by sort_name, id), '[]'::jsonb) into result from (
    select * from (
      select distinct on (e.id) lower(e.name) as sort_name, e.*,
        jsonb_build_object('id', e.id, 'version', e.version, 'name', e.name, 'type', e.logging_type, 'loadBasis', e.load_basis,
          'multiplier', e.multiplier, 'equipment', e.equipment, 'primaryMuscles', to_jsonb(e.primary_muscles),
          'secondaryMuscles', to_jsonb(e.secondary_muscles), 'instructions', e.instructions, 'aliases', to_jsonb(e.aliases),
          'ownerId', e.owner_id, 'archived', e.archived) as row_json
      from public.exercises e order by e.id, e.version desc
    ) latest
    where (pattern is null or latest.name ilike pattern escape '\' or exists (select 1 from unnest(latest.aliases) a where a ilike pattern escape '\'))
      and (p_archived = 'include' or (p_archived = 'exclude' and not latest.archived) or (p_archived = 'only' and latest.archived))
      and (p_equipment is null or lower(latest.equipment) = lower(p_equipment))
      and (p_muscle is null or exists (select 1 from unnest(latest.primary_muscles) m where lower(m) = lower(p_muscle)))
      and (p_scope = 'all' or (p_scope = 'mine' and latest.owner_id is not null) or (p_scope = 'catalogue' and latest.owner_id is null))
    order by latest.sort_name, latest.id limit p_limit
  ) page;
  return result;
end $$;

create function public.list_programmes_v1(p_archived text default 'exclude') returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_archived is null or p_archived not in ('exclude', 'include', 'only') then raise exception 'Invalid filter' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'version', p.version, 'days', p.days,
      'archived', p.archived, 'current', p.current, 'createdAt', p.created_at, 'updatedAt', p.updated_at) order by p.created_at, p.id), '[]'::jsonb)
    into result from public.programmes p
   where p_archived = 'include' or (p_archived = 'exclude' and not p.archived) or (p_archived = 'only' and p.archived);
  return result;
end $$;

-- One occurrence as the app shows it. A pending occurrence whose date has passed and that no workout holds reads as missed, so a
-- display never waits for the scheduler. A removed or renamed day still resolves, from the current programme or its history.
create function private.occurrence_json(o public.schedule_occurrences) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'programmeId', o.programme_id, 'dayId', o.day_id, 'date', o.local_date, 'timezone', o.timezone,
    'status', case when o.status = 'pending' and o.session_id is null and o.local_date < (now() at time zone o.timezone)::date then 'missed' else o.status end,
    'sessionId', o.session_id, 'revision', o.revision,
    -- The start date in the occurrence's own zone, as the window check uses, not the zone the session happened to record.
    'completedLate', coalesce(o.status = 'completed' and (s.started_at at time zone o.timezone)::date > o.local_date, false),
    'sessionLocalDate', (s.started_at at time zone o.timezone)::date,
    'programmeName', p.name,
    'dayName', coalesce(d.name, h.name),
    'dayRemoved', d.name is null)
  from (select 1) one
  left join public.programmes p on p.id = o.programme_id and p.owner_id = o.owner_id
  left join public.workout_sessions s on s.id = o.session_id and s.owner_id = o.owner_id
  left join lateral (select x ->> 'name' as name from jsonb_array_elements(p.days) x where x ->> 'id' = o.day_id::text limit 1) d on true
  left join lateral (select x ->> 'name' as name from public.programme_revisions r, jsonb_array_elements(r.snapshot -> 'days') x
    where d.name is null and r.programme_id = o.programme_id and r.owner_id = o.owner_id and x ->> 'id' = o.day_id::text order by r.version desc limit 1) h on true
$$;

create function public.schedule_v1(p_from date, p_to date) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'Invalid date range' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(private.occurrence_json(o) order by o.local_date, o.day_id, o.id), '[]'::jsonb) into result
    from public.schedule_occurrences o where o.local_date between p_from and p_to;
  return result;
end $$;

-- The occurrences a workout started at p_at may count toward (PRD 6.3): today's, and missed ones no more than seven calendar
-- days overdue; never cancelled, completed or held. Nothing is inferred: the member chooses.
create function public.occurrence_options_v1(p_at timestamptz default now()) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_at is null then raise exception 'Invalid time' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(private.occurrence_json(o) || jsonb_build_object('offer', case when o.local_date = (p_at at time zone o.timezone)::date then 'today' else 'missed' end)
      order by o.local_date desc, o.day_id, o.id), '[]'::jsonb) into result
    from public.schedule_occurrences o
   where o.status in ('pending', 'missed') and o.session_id is null
     and o.local_date <= (p_at at time zone o.timezone)::date and o.local_date >= (p_at at time zone o.timezone)::date - 7
     -- An archived programme offers nothing to start: archiving ends its schedule, and restoring does not bring it back.
     and exists (select 1 from public.programmes p where p.id = o.programme_id and p.owner_id = o.owner_id and not p.archived);
  return result;
end $$;

revoke all on function private.occurrence_json(public.schedule_occurrences) from public, anon;
grant execute on function private.occurrence_json(public.schedule_occurrences) to authenticated;
revoke all on function public.search_exercises_v1(text, text, text, text, text, integer), public.list_programmes_v1(text),
  public.schedule_v1(date, date), public.occurrence_options_v1(timestamptz) from public, anon;
grant execute on function public.search_exercises_v1(text, text, text, text, text, integer), public.list_programmes_v1(text),
  public.schedule_v1(date, date), public.occurrence_options_v1(timestamptz) to authenticated;
