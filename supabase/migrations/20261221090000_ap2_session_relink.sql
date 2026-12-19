-- AP-2.relink: session.relink, an explicit, reviewed move of a finished workout to another planned day (PRD 6.3, 20.3, AC38).
-- It travels through apply_operation_v1 with the same envelope, idempotency, outcome replay and base-revision rule as
-- session.correct. entityId is the workout; baseRevision is the workout's revision the member saw; the payload names the target
-- occurrence and the revision of it the member saw:  { "occurrenceId": uuid, "occurrenceRevision": integer >= 1 }.
--   * The workout must be completed and not deleted, and the target occurrence must be free: not cancelled, not held by another
--     workout (a finished one or the active one's reservation), and the workout's own start date, in the occurrence's own zone,
--     must be the occurrence date or up to seven days after it (PRD 6.3). The window is measured from the workout, never from
--     today, so time passing never undoes a valid late completion.
--   * The old occurrence (when the workout is linked to one) is reset exactly as deleting the workout resets it: Cancelled stays
--     Cancelled, otherwise Pending when due today or later, otherwise Missed. The target becomes Completed and holds the workout.
--   * The workout's programme and day follow the occurrence it now counts toward (session.create requires them to match).
--   * Both affected Monday-to-Sunday weeks' adherence is recomputed in the same transaction (private.training_adherence_v1, the
--     function every adherence read uses) and returned, so a replayed command returns the original outcome with the weeks as
--     they were then.
-- Refusals: a stale workout or target revision, or a target another workout holds, is SQLSTATE 40001 (a conflict, HTTP 409:
-- the member reviews the choices, nothing is overwritten); a missing or foreign workout or occurrence is 42501; a cancelled,
-- out-of-window or same target, or a workout that is not completed, is 22023. Every refusal carries a machine-readable hint.

create function private.apply_session_relink(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); oid uuid; eid uuid; base integer; kind text; payload jsonb; fingerprint text;
  previous public.mutation_outcomes; dep text; w public.workout_sessions; old_occ public.schedule_occurrences;
  new_occ public.schedule_occurrences; target uuid; target_rev integer; today date; weeks jsonb := '[]'::jsonb; result jsonb;
  d date; wk_from date; wk_to date; seen date[] := array[]::date[]; old_id uuid; old_date date;
begin
  if uid is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  begin
    oid := (p_operation ->> 'id')::uuid; eid := (p_operation ->> 'entityId')::uuid; base := (p_operation ->> 'baseRevision')::integer;
    if (p_operation ->> 'ownerId')::uuid is distinct from uid then raise exception 'Active verified account required' using errcode = '42501'; end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid operation' using errcode = '22023';
  end;
  kind := p_operation ->> 'kind'; payload := p_operation -> 'payload';
  if oid is null or eid is null or base is null or base < 1 or kind is distinct from 'session.relink' or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  -- Exactly the two keys; the casts only inside the handler.
  begin
    if (select count(*) from jsonb_object_keys(payload)) <> 2 or not (payload ? 'occurrenceId') or not (payload ? 'occurrenceRevision')
       or jsonb_typeof(payload -> 'occurrenceId') <> 'string' or jsonb_typeof(payload -> 'occurrenceRevision') <> 'number' then
      raise exception using errcode = 'invalid_text_representation';
    end if;
    target := (payload ->> 'occurrenceId')::uuid; target_rev := (payload ->> 'occurrenceRevision')::integer;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid payload' using errcode = '22023', hint = 'invalid-payload';
  end;
  if target_rev < 1 then raise exception 'Invalid payload' using errcode = '22023', hint = 'invalid-payload'; end if;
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
  if w.revision <> base then raise exception 'Workout changed; review current version' using errcode = '40001', hint = 'workout-changed'; end if;
  if w.status <> 'completed' or w.deleted_at is not null then raise exception 'Completed workout required' using errcode = '22023', hint = 'workout-not-completed'; end if;
  select * into new_occ from public.schedule_occurrences where id = target and owner_id = uid for update;
  if not found then raise exception 'Planned day not found' using errcode = '42501'; end if;
  if new_occ.revision <> target_rev then raise exception 'The planned day changed; review the days' using errcode = '40001', hint = 'occurrence-changed'; end if;
  if new_occ.session_id = eid then raise exception 'The workout is already on that day' using errcode = '22023', hint = 'same-occurrence'; end if;
  if new_occ.status = 'cancelled' then raise exception 'A cancelled day cannot take a workout' using errcode = '22023', hint = 'occurrence-cancelled'; end if;
  if (w.started_at at time zone new_occ.timezone)::date not between new_occ.local_date and new_occ.local_date + 7 then
    raise exception 'The workout is outside that planned day''s window' using errcode = '22023', hint = 'outside-window';
  end if;
  if new_occ.session_id is not null then
    raise exception 'That planned day already has a workout; review the choices' using errcode = '40001', hint = 'occurrence-occupied';
  end if;

  if w.occurrence_id is not null then
    select * into old_occ from public.schedule_occurrences where id = w.occurrence_id and owner_id = uid and session_id = eid for update;
    if found then
      old_id := old_occ.id; old_date := old_occ.local_date;
      update public.schedule_occurrences set session_id = null, revision = revision + 1,
        status = case when status = 'cancelled' then 'cancelled' when local_date < (now() at time zone timezone)::date then 'missed' else 'pending' end
        where id = old_occ.id;
    end if;
  end if;
  update public.schedule_occurrences set status = 'completed', session_id = eid, revision = revision + 1 where id = new_occ.id;
  -- History holds the session fields only, never the sets (003 4.7).
  insert into public.workout_revisions(owner_id, session_id, revision, operation_id, snapshot)
    values (uid, eid, w.revision, oid, to_jsonb(w)) on conflict (session_id, revision) do nothing;
  update public.workout_sessions set occurrence_id = new_occ.id, programme_id = new_occ.programme_id, day_id = new_occ.day_id,
    revision = revision + 1 where id = eid;

  -- Both affected weeks, Monday to Sunday, recomputed from the rows as they now stand: the old day's week first, then the new one's.
  today := private.member_today();
  foreach d in array array[old_date, new_occ.local_date] loop
    continue when d is null;
    wk_from := date_trunc('week', d)::date; wk_to := wk_from + 6;
    continue when wk_from = any (seen);
    seen := seen || wk_from;
    weeks := weeks || jsonb_build_array(jsonb_build_object('from', wk_from, 'to', wk_to, 'adherence',
      private.training_adherence_v1((select coalesce(jsonb_agg(jsonb_build_object('date', o.local_date, 'status', o.status)), '[]'::jsonb)
        from public.schedule_occurrences o where o.owner_id = uid and o.local_date between wk_from and wk_to), today, wk_from, wk_to)));
  end loop;
  result := jsonb_build_object('id', eid, 'revision', base + 1, 'fromOccurrenceId', old_id, 'toOccurrenceId', new_occ.id, 'weeks', weeks);
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);
  return result;
end $$;
revoke all on function private.apply_session_relink(jsonb) from public, anon, authenticated;

-- AP-1's router with session.relink routed to its own entry point. Every other route is unchanged.
create or replace function private.apply_member_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare kind text := p_operation ->> 'kind';
begin
  if kind in ('exercise.save', 'exercise.archive', 'programme.create', 'programme.update', 'programme.archive', 'programme.restore',
              'day.save', 'day.move', 'day.remove', 'prescription.save', 'prescription.move', 'prescription.remove') then
    return private.apply_plan_operation(p_operation);
  elsif kind in ('programme.delete', 'exercise.delete', 'food.delete', 'day.archive', 'day.restore') then
    return private.apply_manage_operation(p_operation);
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
  elsif kind = 'session.relink' then
    return private.apply_session_relink(p_operation);
  elsif kind in ('body.save', 'body.delete', 'goal.save', 'goal.delete', 'photo.save', 'photo.delete') then
    return private.apply_body_goal_operation(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;
