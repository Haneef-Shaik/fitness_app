-- MB-3.merge: a new set merges (PRD 20.3).
--
-- "Different new set IDs may merge; same-set edits/deletes require matching revision." Until now every workout operation, a
-- set.commit with a brand-new set id included, was refused with 40001 when its base revision differed from the workout's, so a
-- second device that logged offline against an older revision could never sync its sets and "retry" sent the same base again.
--
-- set.commit now has its own command. A commit adds a set under a fresh id and changes no existing row, so it needs no matching
-- revision: it lands on whatever revision the workout has reached and moves it by one. Everything else about it is as before:
-- the caller's own active account, the stored outcome of an operation id (a replay returns it; changed input under a used id
-- is refused), operations that must wait for an earlier one, an in-progress workout, an exercise the workout holds, valid
-- values, and a unique set id (a set the server already holds is a 23505 conflict, never a second set). Two refusals are new
-- and conservative: a base below 1, and a base ahead of the workout (a revision it never reached), which is a conflict.
--
-- Everything that is not a new set keeps its revision check, in the functions that already hold it and are not touched here:
-- set.edit, set.delete and set.restore (the workout revision and the set's own), session.update, session.finish, session.delete
-- and session.restore. The result carries the revision the workout is at now, not base + 1, which differs when the base was stale.
create function private.apply_set_commit(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    insert into public.performed_sets(id, owner_id, session_id, instance_id, mutation_id, reps, load_kg, duration_seconds, distance_metres, rpe, rir, set_type, notes, performed_at)
      values ((new_set ->> 'id')::uuid, uid, eid, (new_set ->> 'instanceId')::uuid, oid, (new_set ->> 'reps')::integer, (new_set ->> 'loadKg')::numeric,
              (new_set ->> 'durationSeconds')::integer, (new_set ->> 'distanceMetres')::numeric, (new_set ->> 'rpe')::numeric, (new_set ->> 'rir')::integer,
              new_set ->> 'type', coalesce(new_set ->> 'notes', ''), (new_set ->> 'performedAt')::timestamptz);
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception 'Invalid performed set' using errcode = '22023';
  end;
  update public.workout_sessions set revision = revision + 1 where id = eid returning revision into new_revision;
  result := jsonb_build_object('id', eid, 'revision', new_revision);
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, 'set.commit', result, fingerprint);
  return result;
end $$;
revoke all on function private.apply_set_commit(jsonb) from public, anon, authenticated;

-- MB-6's router, with set.commit routed to its own command. Every other route is unchanged.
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
  elsif kind = 'set.commit' then
    return private.apply_set_commit(p_operation);
  elsif kind in ('session.create', 'session.update', 'session.finish', 'session.delete', 'session.restore', 'set.edit',
                 'set.delete', 'set.restore') then
    return private.apply_member_operation_sessions(p_operation);
  elsif kind = 'session.correct' then
    return private.apply_session_correction(p_operation);
  elsif kind in ('body.save', 'body.delete', 'goal.save', 'goal.delete', 'photo.save', 'photo.delete') then
    return private.apply_body_goal_operation(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;
