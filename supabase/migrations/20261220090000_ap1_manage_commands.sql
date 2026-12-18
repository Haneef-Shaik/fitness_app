-- AP-1: manage what a member owns. Three delete commands that refuse anything already used (history is never deleted, PRD 4.3),
-- and archive and restore for one plan day. Commands travel through apply_operation_v1 with the same envelope, idempotency,
-- outcome replay and base-revision rule as every other member command; entityId is the programme, the custom exercise or the
-- custom food, and baseRevision is its latest version.
--   * programme.delete   a programme no workout was ever started from; its schedule, occurrences and revisions go with it.
--   * exercise.delete    every version of a custom exercise no programme, workout or goal uses.
--   * food.delete        a custom food no meal and no recipe uses; its revisions and favourite go with it.
--   * day.archive / day.restore  flag one day of a programme (days[].archived); an archived day is not scheduled and its
--                        future pending occurrences are cancelled, as for a removed day; restoring puts the day back into the existing schedule at its next refresh,
--                        and days already cancelled stay cancelled.
--                        Old revision snapshots of a deleted item keep their copy of it; delete never rewrites history.
-- A refusal because the item is in use is SQLSTATE 23503 with a message that points to archiving; a missing or foreign item is
-- 42501, a stale version 40001. Contract 0.12.0 adds the optional archived flag to private.contracts 'days'.

-- ---------------------------------------------------------------- schedules skip archived days
create or replace function private.refresh_schedule(p_programme uuid) returns void language plpgsql security definer set search_path='' as $$
declare s public.programme_schedules; p public.programmes; d jsonb; dt date; until_date date;
begin
 select * into s from public.programme_schedules where programme_id=p_programme and owner_id=auth.uid();
 if not found then return; end if;
 select * into p from public.programmes where id=p_programme and owner_id=auth.uid() and not archived;
 if not found then return; end if;
 until_date:=(now() at time zone s.timezone)::date+366;
 for d in select jsonb_array_elements(p.days) loop
  if jsonb_array_length(d->'exercises')=0 or coalesce(d->>'archived','false')='true' then continue; end if;
  for dt in select generate_series(greatest(s.effective_date,(now() at time zone s.timezone)::date),until_date,interval '1 day')::date loop
   if (d->'weekdays') @> jsonb_build_array(extract(dow from dt)::integer) and not exists(select 1 from public.schedule_occurrences where programme_id=p.id and day_id=(d->>'id')::uuid and local_date=dt and status<>'cancelled') then
    insert into public.schedule_occurrences(id,owner_id,programme_id,day_id,local_date,timezone) values(gen_random_uuid(),s.owner_id,p.id,(d->>'id')::uuid,dt,s.timezone);
   end if;
  end loop;
 end loop;
 update public.schedule_occurrences set status='missed',revision=revision+1 where owner_id=s.owner_id and programme_id=p.id and status='pending' and session_id is null and local_date<(now() at time zone timezone)::date;
end $$;

create or replace function private.reconcile_schedule(p_programme uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.programmes;
begin
  select * into p from public.programmes where id = p_programme and owner_id = uid;
  if not found then return; end if;
  update public.schedule_occurrences o set status = 'cancelled', revision = o.revision + 1
   where o.owner_id = uid and o.programme_id = p.id and o.status = 'pending' and o.session_id is null
     and o.local_date >= (now() at time zone o.timezone)::date
     and not exists (select 1 from jsonb_array_elements(p.days) d
       where d ->> 'id' = o.day_id::text and jsonb_array_length(d -> 'exercises') > 0 and coalesce(d ->> 'archived', 'false') <> 'true'
         and (d -> 'weekdays') @> jsonb_build_array(extract(dow from o.local_date)::integer));
  perform private.refresh_schedule(p.id);
end $$;

-- ---------------------------------------------------------------- contract: an optional archived flag on a plan day
update private.contracts set schema = $schema${"$schema":"http://json-schema.org/draft-07/schema#","items":{"additionalProperties":false,"properties":{"archived":{"type":"boolean"},"exercises":{"items":{"additionalProperties":false,"properties":{"distanceMetres":{"anyOf":[{"exclusiveMinimum":0,"maximum":1000000,"type":"number"},{"type":"null"}]},"durationSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"exercise":{"additionalProperties":false,"properties":{"aliases":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"archived":{"type":"boolean"},"equipment":{"maxLength":100,"minLength":1,"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"instructions":{"maxLength":2000,"type":"string"},"loadBasis":{"enum":["total","per_hand","assistance","none"],"type":"string"},"multiplier":{"anyOf":[{"const":1,"type":"number"},{"const":2,"type":"number"}]},"name":{"maxLength":100,"minLength":1,"type":"string"},"ownerId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"primaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"minItems":1,"type":"array"},"secondaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"type":{"enum":["resistance","bodyweight","timed","distance"],"type":"string"},"version":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"}},"required":["id","version","name","type","loadBasis","multiplier","equipment","primaryMuscles","secondaryMuscles","instructions","aliases","ownerId","archived"],"type":"object"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"loadKg":{"anyOf":[{"maximum":2000,"minimum":0,"type":"number"},{"type":"null"}]},"repsMax":{"maximum":1000,"minimum":1,"type":"integer"},"repsMin":{"maximum":1000,"minimum":1,"type":"integer"},"restSeconds":{"maximum":3600,"minimum":0,"type":"integer"},"sets":{"maximum":50,"minimum":1,"type":"integer"},"supersetId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]}},"required":["id","exercise","sets","repsMin","repsMax","loadKg","durationSeconds","distanceMetres","restSeconds","supersetId"],"type":"object"},"type":"array"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"name":{"maxLength":100,"minLength":1,"type":"string"},"notes":{"maxLength":2000,"type":"string"},"weekdays":{"items":{"maximum":6,"minimum":0,"type":"integer"},"type":"array"}},"required":["id","name","notes","exercises","weekdays"],"type":"object"},"type":"array"}$schema$::json where name = 'days';

-- ---------------------------------------------------------------- the commands
create function private.manage_programme_delete(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.programmes;
begin
  if p_payload <> '{}'::jsonb then raise exception 'Invalid payload' using errcode = '22023'; end if;
  select * into p from public.programmes where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Programme not found' using errcode = '42501'; end if;
  if p.version <> p_base then raise exception 'Programme changed; review the current version' using errcode = '40001'; end if;
  -- A workout started from the programme keeps pointing at it, so a programme with any history is archived, never deleted.
  if exists (select 1 from public.workout_sessions s where s.owner_id = p_uid and s.programme_id = p_eid) then
    raise exception 'This programme has workouts in your history. Archive it instead.' using errcode = '23503';
  end if;
  delete from public.schedule_occurrences where owner_id = p_uid and programme_id = p_eid;
  delete from public.programme_schedules where owner_id = p_uid and programme_id = p_eid;
  delete from public.programmes where id = p_eid and owner_id = p_uid;
  return jsonb_build_object('id', p_eid, 'revision', p_base);
end $$;

create function private.manage_exercise_delete(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare latest integer; cur public.exercises;
begin
  if p_payload <> '{}'::jsonb then raise exception 'Invalid payload' using errcode = '22023'; end if;
  select max(version) into latest from public.exercises where id = p_eid;
  select * into cur from public.exercises where id = p_eid and version = latest;
  if latest is null or (cur.owner_id is not null and cur.owner_id <> p_uid) then raise exception 'Exercise not found' using errcode = '42501'; end if;
  if cur.owner_id is null then raise exception 'Catalogue exercises are read-only' using errcode = '42501'; end if;
  if latest <> p_base then raise exception 'Exercise changed; review the current version' using errcode = '40001'; end if;
  if exists (select 1 from public.programmes pr, jsonb_array_elements(pr.days) d, jsonb_array_elements(d -> 'exercises') x
              where pr.owner_id = p_uid and lower(x #>> '{exercise,id}') = p_eid::text)
     or exists (select 1 from public.workout_sessions s, jsonb_array_elements(s.instances) i
                 where s.owner_id = p_uid and lower(i #>> '{exercise,id}') = p_eid::text)
     or exists (select 1 from public.goals g where g.owner_id = p_uid and g.exercise_id = p_eid) then
    raise exception 'This exercise is used in a programme, a workout or a goal. Archive it instead.' using errcode = '23503';
  end if;
  delete from public.exercises where id = p_eid and owner_id = p_uid;
  return jsonb_build_object('id', p_eid, 'revision', p_base);
end $$;

create function private.manage_food_delete(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.foods;
begin
  if p_payload <> '{}'::jsonb then raise exception 'Invalid payload' using errcode = '22023'; end if;
  select * into f from public.foods where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Food not found' using errcode = '42501'; end if;
  if f.version <> p_base then raise exception 'Food changed; review the current version' using errcode = '40001'; end if;
  if exists (select 1 from public.meal_items m where m.owner_id = p_uid and m.food_id = p_eid)
     or exists (select 1 from public.recipes r, jsonb_array_elements(r.ingredients) i where r.owner_id = p_uid and lower(i ->> 'foodId') = p_eid::text) then
    raise exception 'This food is in a meal or a recipe. Archive it instead.' using errcode = '23503';
  end if;
  delete from public.food_favourites where owner_id = p_uid and kind = 'food' and subject_id = p_eid;
  delete from public.food_revisions where food_id = p_eid;
  delete from public.foods where id = p_eid and owner_id = p_uid;
  return jsonb_build_object('id', p_eid, 'revision', p_base);
end $$;

create function private.manage_day_state(p_uid uuid, p_eid uuid, p_base integer, p_kind text, p_payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.programmes; day_id text; didx integer; day jsonb; v_days jsonb; next_version integer;
begin
  if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload)) <> 1 then raise exception 'Invalid payload' using errcode = '22023'; end if;
  day_id := private.plan_uuid(p_payload -> 'dayId', 'day id')::text;
  select * into p from public.programmes where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Programme not found' using errcode = '42501'; end if;
  if p.version <> p_base then raise exception 'Programme changed; review the current version' using errcode = '40001'; end if;
  if p.archived then raise exception 'Restore the programme before editing it' using errcode = '22023'; end if;
  didx := private.plan_index_of(p.days, day_id);
  if didx < 0 then raise exception 'Day not found' using errcode = '22023'; end if;
  day := p.days -> didx;
  if p_kind = 'day.archive' then
    if coalesce(day ->> 'archived', 'false') = 'true' then raise exception 'The day is already archived' using errcode = '22023'; end if;
    day := jsonb_set(day, '{archived}', 'true'::jsonb);
  else
    if coalesce(day ->> 'archived', 'false') <> 'true' then raise exception 'The day is not archived' using errcode = '22023'; end if;
    day := day - 'archived';
  end if;
  v_days := jsonb_set(p.days, array[didx::text], day);
  next_version := p.version + 1;
  update public.programmes set days = v_days, version = next_version, updated_at = now() where id = p_eid;
  perform private.reconcile_schedule(p_eid);
  return jsonb_build_object('id', p_eid, 'revision', next_version);
end $$;

revoke all on function private.manage_programme_delete(uuid, uuid, integer, jsonb), private.manage_exercise_delete(uuid, uuid, integer, jsonb),
  private.manage_food_delete(uuid, uuid, integer, jsonb), private.manage_day_state(uuid, uuid, integer, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- the entry point (same envelope as the plan and food commands)
create function private.apply_manage_operation(p_operation jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if oid is null or eid is null or base is null or base < 1 or kind is null or jsonb_typeof(payload) is distinct from 'object' then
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
  if kind = 'programme.delete' then result := private.manage_programme_delete(uid, eid, base, payload);
  elsif kind = 'exercise.delete' then result := private.manage_exercise_delete(uid, eid, base, payload);
  elsif kind = 'food.delete' then result := private.manage_food_delete(uid, eid, base, payload);
  elsif kind in ('day.archive', 'day.restore') then result := private.manage_day_state(uid, eid, base, kind, payload);
  else raise exception 'Unsupported operation' using errcode = '22023';
  end if;
  insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);
  return result;
end $$;
revoke all on function private.apply_manage_operation(jsonb) from public, anon, authenticated;

-- MB-3's router with the five AP-1 kinds routed to their own entry point. Every other route is unchanged.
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
  elsif kind in ('body.save', 'body.delete', 'goal.save', 'goal.delete', 'photo.save', 'photo.delete') then
    return private.apply_body_goal_operation(p_operation);
  end if;
  raise exception 'Unsupported operation' using errcode = '22023';
end $$;
