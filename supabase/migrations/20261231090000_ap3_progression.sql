-- AP-3, PRD 24.1: progression rules. Contract 0.23.0 lets a prescription carry an opt-in rule (`progression`) and a workout's
-- exercise carry what it was told and what the member decided (`progression`). Nothing here writes a performed set or a plan:
-- accepting a target is a session.update of the workout's own exercises, through the existing command and its checks.
--
-- private.progression_next is the SQL mirror of nextTarget in packages/domain/src/progression.ts: the same JSON in, the same
-- JSON out. packages/domain/fixtures/progression.v1.json is run against both. It is private and no route calls it: the app
-- works the target out offline from its own history. The rules come from PRD 24.1 and general strength-training practice.

create function private.progression_target(p_load numeric, p_reps integer, p_seconds integer) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('loadKg', trim_scale(p_load), 'reps', p_reps, 'durationSeconds', p_seconds)
$$;

create function private.progression_out(p_action text, p_reason text, p_target jsonb, p_base jsonb, p_used jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('action', p_action, 'reason', p_reason, 'target', p_target, 'base', p_base,
    'evidenceSessionIds', coalesce((select jsonb_agg(r.value -> 'sessionId' order by r.ord)
      from jsonb_array_elements(p_used) with ordinality as r(value, ord)), '[]'::jsonb),
    'evidenceSetIds', coalesce((select jsonb_agg(s.value -> 'id' order by r.ord, s.ord)
      from jsonb_array_elements(p_used) with ordinality as r(value, ord),
      lateral jsonb_array_elements(r.value -> 'sets') with ordinality as s(value, ord)), '[]'::jsonb))
$$;

-- The latest run of failures at one load or target since the last override or accepted deload, oldest first.
create function private.progression_stalled(p_reads jsonb, p_tolerance numeric) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  total integer := jsonb_array_length(p_reads);
  last_key numeric := (p_reads -> -1 ->> 'key')::numeric;
  run jsonb := '[]'::jsonb;
  r jsonb;
begin
  for i in reverse total - 1 .. 0 loop
    r := p_reads -> i;
    -- PRD 24.1: an override starts a new baseline. The declined session is not itself a miss.
    exit when (r ->> 'overridden')::boolean;
    -- An attempt with a set left out neither counts towards a stall nor ends one.
    if (r ->> 'complete')::boolean then
      exit when not (r ->> 'failed')::boolean or (r ->> 'key') is null or round(abs((r ->> 'key')::numeric - last_key), 6) > p_tolerance;
      run := jsonb_build_array(r) || run;
      exit when jsonb_array_length(run) = 3;
    end if;
    -- Accepting a deload reset the streak: that session is the first that can count.
    exit when (r ->> 'deload')::boolean;
  end loop;
  return run;
end $$;

create function private.progression_next(p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  rule jsonb := p -> 'rule';
  rx jsonb := p -> 'prescription';
  kind text := p #>> '{rule,kind}';
  ex_type text := p #>> '{exercise,type}';
  ex_basis text := p #>> '{exercise,loadBasis}';
  mode text := case p #>> '{rule,kind}' when 'timed' then 'seconds' when 'bodyweight' then 'reps' else 'load' end;
  wanted integer := (p #>> '{prescription,sets}')::integer;
  reps_min integer := (p #>> '{prescription,repsMin}')::integer;
  reps_max integer := (p #>> '{prescription,repsMax}')::integer;
  nothing jsonb := private.progression_target(null, null, null);
  reads jsonb := '[]'::jsonb;
  a jsonb; work jsonb; sets jsonb; last jsonb; used jsonb; run jsonb;
  required integer; complete boolean; failed boolean; key numeric; light boolean;
  reps integer; lowest numeric; highest numeric; asked numeric; loads_missing boolean;
  factor numeric; step numeric; in_unit numeric; down numeric; added numeric; up numeric; at_top integer;
  done integer; cap integer; top jsonb;
begin
  if kind = 'timed' then
    if ex_type <> 'timed' then return private.progression_out('hold', 'not_applicable', nothing, null, '[]'); end if;
  elsif ex_basis = 'assistance' then
    return private.progression_out('hold', 'assistance', nothing, null, '[]');
  elsif kind = 'bodyweight' then
    if ex_type <> 'bodyweight' then return private.progression_out('hold', 'not_applicable', nothing, null, '[]'); end if;
  elsif ex_type not in ('resistance', 'bodyweight') or ex_basis = 'none' then
    return private.progression_out('hold', 'not_applicable', nothing, null, '[]');
  end if;
  if mode = 'seconds' and (rx ->> 'durationSeconds') is null then
    return private.progression_out('hold', 'no_target_time', nothing, null, '[]');
  end if;

  for a in select value from jsonb_array_elements(p -> 'attempts') with ordinality as t(value, ord) order by ord loop
    select jsonb_agg(value order by ord) into work from jsonb_array_elements(a -> 'sets') with ordinality as t(value, ord)
      where value ->> 'type' in ('working', 'failure');
    continue when work is null;
    select jsonb_agg(value order by ord) into sets from jsonb_array_elements(work) with ordinality as t(value, ord)
      where ord <= wanted;
    required := case mode
      when 'seconds' then coalesce((a #>> '{accepted,durationSeconds}')::integer, (rx ->> 'durationSeconds')::integer)
      when 'reps' then coalesce((a #>> '{accepted,reps}')::integer, reps_min)
      else reps_min end;
    complete := jsonb_array_length(sets) >= wanted;
    select complete and coalesce(bool_or(coalesce((value ->> case mode when 'seconds' then 'durationSeconds' else 'reps' end)::numeric, 0) < required), false)
      into failed from jsonb_array_elements(sets);
    if mode = 'load' then
      select case when bool_or((value ->> 'loadKg') is null) then null else round(min((value ->> 'loadKg')::numeric), 6) end
        into key from jsonb_array_elements(sets);
      -- A set below the accepted load has not met the target, so the attempt counts at that load.
      asked := (a #>> '{accepted,loadKg}')::numeric;
      light := coalesce(round(asked - key, 6) > 0.005, false);
      failed := failed or (complete and light);
      key := case when light then asked else key end;
    else
      key := required;
    end if;
    reads := reads || jsonb_build_array(jsonb_build_object('sessionId', a -> 'sessionId', 'accepted', a -> 'accepted',
      'overridden', a -> 'overridden', 'deload', a -> 'deload', 'amrapSetId', a -> 'amrapSetId', 'work', work, 'sets', sets,
      'complete', complete, 'failed', failed, 'key', key, 'required', required));
  end loop;

  if jsonb_array_length(reads) = 0 then
    return private.progression_out('start', 'no_history', case mode
      when 'seconds' then private.progression_target(null, null, (rx ->> 'durationSeconds')::integer)
      when 'reps' then private.progression_target(null, reps_min, null)
      else private.progression_target((rx ->> 'loadKg')::numeric, reps_min, null) end, null, '[]');
  end if;
  last := reads -> -1;
  used := jsonb_build_array(last);

  if mode <> 'load' then
    select greatest(min(coalesce((value ->> case mode when 'seconds' then 'durationSeconds' else 'reps' end)::integer, 0)), 1)
      into done from jsonb_array_elements(last -> 'sets');
    required := (last ->> 'required')::integer;
    nothing := case mode when 'seconds' then private.progression_target(null, null, done)
      else private.progression_target(null, done, null) end;
    if not (last ->> 'complete')::boolean then
      return private.progression_out('hold', 'missed_sets', case mode when 'seconds' then private.progression_target(null, null, required)
        else private.progression_target(null, required, null) end, nothing, used);
    end if;
    if (last ->> 'failed')::boolean then
      run := private.progression_stalled(reads, 0);
      if jsonb_array_length(run) < 3 then
        cap := required;
        return private.progression_out('hold', 'below_minimum', case mode when 'seconds' then private.progression_target(null, null, cap)
          else private.progression_target(null, cap, null) end, nothing, used);
      end if;
      cap := greatest(1, (required * 90) / 100);
      return private.progression_out('deload', 'stall', case mode when 'seconds' then private.progression_target(null, null, cap)
        else private.progression_target(null, cap, null) end, nothing, run);
    end if;
    cap := case mode when 'seconds' then coalesce((rule ->> 'maxSeconds')::integer, 86400) else reps_max end;
    if done >= cap then
      return private.progression_out('hold', 'at_maximum', case mode when 'seconds' then private.progression_target(null, null, cap)
        else private.progression_target(null, cap, null) end, nothing, used);
    end if;
    cap := least(cap, done + case mode when 'seconds' then 5 else 1 end);
    return private.progression_out('increase', 'met_all', case mode when 'seconds' then private.progression_target(null, null, cap)
      else private.progression_target(null, cap, null) end, nothing, used);
  end if;

  select min(coalesce((value ->> 'reps')::integer, 0)), bool_or((value ->> 'loadKg') is null),
      round(min((value ->> 'loadKg')::numeric), 6), max((value ->> 'loadKg')::numeric)
    into reps, loads_missing, lowest, highest from jsonb_array_elements(last -> 'sets');
  asked := (last #>> '{accepted,loadKg}')::numeric;
  -- A load within rounding of the target is the target, so the next step is taken from the target's own figure.
  if asked is not null and round(abs(lowest - asked), 6) <= 0.005 then lowest := asked; end if;
  if loads_missing then
    return private.progression_out('hold', 'no_load', private.progression_target(null, reps_min, null),
      private.progression_target(null, greatest(reps, 1), null), used);
  end if;
  -- The load the attempt was at: the accepted one when a set fell below it.
  light := coalesce(round(asked - lowest, 6) > 0.005, false);
  if light then lowest := asked; end if;
  nothing := private.progression_target(lowest, greatest(reps, 1), null);
  if asked is null and round(highest - lowest, 6) > 0.005 then
    return private.progression_out('hold', 'mixed_loads', private.progression_target(null, reps_min, null), nothing, used);
  end if;
  if not (last ->> 'complete')::boolean then
    return private.progression_out('hold', case when light then 'load_short' else 'missed_sets' end,
      private.progression_target(lowest, reps_min, null), nothing, used);
  end if;

  factor := case rule ->> 'incrementUnit' when 'lb' then 0.45359237 else 1 end;
  step := (rule ->> 'step')::numeric;
  in_unit := round(lowest / factor, 4);

  if (last ->> 'failed')::boolean then
    run := private.progression_stalled(reads, 0.005);
    if jsonb_array_length(run) < 3 then
      return private.progression_out('hold', case when light then 'load_short' else 'below_minimum' end,
        private.progression_target(lowest, reps_min, null), nothing, used);
    end if;
    if step is null then
      return private.progression_out('hold', 'confirm_step', private.progression_target(lowest, reps_min, null), nothing, run);
    end if;
    down := round(floor(in_unit * 90 / 100 / step + 0.000000001) * step, 4);
    if down <= 0 then
      return private.progression_out('hold', 'deload_floor', private.progression_target(lowest, reps_min, null), nothing, run);
    end if;
    return private.progression_out('deload', 'stall', private.progression_target(round(down * factor, 6), reps_min, null), nothing, run);
  end if;
  if kind = 'double' and reps < reps_max then
    return private.progression_out('hold', 'add_reps',
      private.progression_target(lowest, least(reps_max, greatest(reps_min, reps + 1)), null), nothing, used);
  end if;
  if kind = 'amrap' then
    work := last -> 'work';
    top := work -> -1;
    if (last ->> 'amrapSetId') is distinct from (top ->> 'id') then
      return private.progression_out('hold', 'no_top_set', private.progression_target(lowest, reps_min, null), nothing, used);
    end if;
    if exists (select 1 from jsonb_array_elements(work) with ordinality as t(value, ord)
        where ord < jsonb_array_length(work) and coalesce((value ->> 'reps')::integer, 0) < reps_min) then
      return private.progression_out('hold', 'below_minimum', private.progression_target(lowest, reps_min, null), nothing, used);
    end if;
    -- An extra all-out set is outside the prescribed ones, so its load is checked here.
    if (top ->> 'loadKg') is null or round(lowest - (top ->> 'loadKg')::numeric, 6) > 0.005 then
      return private.progression_out('hold', 'top_short', private.progression_target(lowest, reps_min, null), nothing, used);
    end if;
    if coalesce((top ->> 'reps')::integer, 0) < coalesce((rule ->> 'threshold')::integer, reps_max) then
      return private.progression_out('hold', 'top_short', private.progression_target(lowest, reps_min, null), nothing, used);
    end if;
  end if;
  at_top := case when kind = 'double' then reps_max else reps_min end;
  if step is null then
    return private.progression_out('hold', 'confirm_step', private.progression_target(lowest, at_top, null), nothing, used);
  end if;
  added := floor(coalesce((rule ->> 'increment')::numeric, step) / step + 0.000000001) * step;
  if added <= 0 then
    return private.progression_out('hold', 'increment_unsupported', private.progression_target(lowest, at_top, null), nothing, used);
  end if;
  up := round(round(in_unit + added, 4) * factor, 6);
  if up > 2000 then
    return private.progression_out('hold', 'at_maximum', private.progression_target(lowest, at_top, null), nothing, used);
  end if;
  return private.progression_out('increase', 'met_all', private.progression_target(up, reps_min, null), nothing, used);
end $$;

revoke all on function private.progression_target(numeric, integer, integer), private.progression_out(text, text, jsonb, jsonb, jsonb),
  private.progression_stalled(jsonb, numeric), private.progression_next(jsonb) from public, anon, authenticated;

-- prescription.save builds the stored prescription from named fields: keep the rule too. The `days` contract below checks it.
create or replace function private.plan_prescription(p_uid uuid, p_payload jsonb, p_existing jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    'restSeconds', p_payload -> 'restSeconds', 'supersetId', p_payload -> 'supersetId')
    || case when coalesce(jsonb_typeof(p_payload -> 'progression'), 'null') = 'null' then '{}'::jsonb
         else jsonb_build_object('progression', p_payload -> 'progression') end;
end $$;

-- Contract 0.23.0: the persisted shapes private.contracts validates.
update private.contracts set schema = $schema${"$schema":"http://json-schema.org/draft-07/schema#","items":{"additionalProperties":false,"properties":{"archived":{"type":"boolean"},"exercises":{"items":{"additionalProperties":false,"properties":{"distanceMetres":{"anyOf":[{"exclusiveMinimum":0,"maximum":1000000,"type":"number"},{"type":"null"}]},"durationSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"exercise":{"additionalProperties":false,"properties":{"aliases":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"archived":{"type":"boolean"},"equipment":{"maxLength":100,"minLength":1,"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"instructions":{"maxLength":2000,"type":"string"},"loadBasis":{"enum":["total","per_hand","assistance","none"],"type":"string"},"multiplier":{"anyOf":[{"const":1,"type":"number"},{"const":2,"type":"number"}]},"name":{"maxLength":100,"minLength":1,"type":"string"},"ownerId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"primaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"minItems":1,"type":"array"},"secondaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"type":{"enum":["resistance","bodyweight","timed","distance"],"type":"string"},"version":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"}},"required":["id","version","name","type","loadBasis","multiplier","equipment","primaryMuscles","secondaryMuscles","instructions","aliases","ownerId","archived"],"type":"object"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"loadKg":{"anyOf":[{"maximum":2000,"minimum":0,"type":"number"},{"type":"null"}]},"progression":{"additionalProperties":false,"properties":{"increment":{"anyOf":[{"exclusiveMinimum":0,"maximum":100,"type":"number"},{"type":"null"}]},"incrementUnit":{"enum":["kg","lb"],"type":"string"},"kind":{"enum":["linear","double","amrap","timed","bodyweight"],"type":"string"},"maxSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"step":{"anyOf":[{"exclusiveMinimum":0,"maximum":100,"type":"number"},{"type":"null"}]},"threshold":{"anyOf":[{"maximum":1000,"minimum":1,"type":"integer"},{"type":"null"}]},"version":{"const":1,"type":"number"}},"required":["kind","version","increment","step","incrementUnit","threshold","maxSeconds"],"type":"object"},"repsMax":{"maximum":1000,"minimum":1,"type":"integer"},"repsMin":{"maximum":1000,"minimum":1,"type":"integer"},"restSeconds":{"maximum":3600,"minimum":0,"type":"integer"},"sets":{"maximum":50,"minimum":1,"type":"integer"},"supersetId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]}},"required":["id","exercise","sets","repsMin","repsMax","loadKg","durationSeconds","distanceMetres","restSeconds","supersetId"],"type":"object"},"type":"array"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"name":{"maxLength":100,"minLength":1,"type":"string"},"notes":{"maxLength":2000,"type":"string"},"weekdays":{"items":{"maximum":6,"minimum":0,"type":"integer"},"type":"array"}},"required":["id","name","notes","exercises","weekdays"],"type":"object"},"type":"array"}$schema$::json where name = 'days';
update private.contracts set schema = $schema${"$schema":"http://json-schema.org/draft-07/schema#","items":{"additionalProperties":false,"properties":{"exercise":{"additionalProperties":false,"properties":{"aliases":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"archived":{"type":"boolean"},"equipment":{"maxLength":100,"minLength":1,"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"instructions":{"maxLength":2000,"type":"string"},"loadBasis":{"enum":["total","per_hand","assistance","none"],"type":"string"},"multiplier":{"anyOf":[{"const":1,"type":"number"},{"const":2,"type":"number"}]},"name":{"maxLength":100,"minLength":1,"type":"string"},"ownerId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"primaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"minItems":1,"type":"array"},"secondaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"type":{"enum":["resistance","bodyweight","timed","distance"],"type":"string"},"version":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"}},"required":["id","version","name","type","loadBasis","multiplier","equipment","primaryMuscles","secondaryMuscles","instructions","aliases","ownerId","archived"],"type":"object"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"prescription":{"anyOf":[{"additionalProperties":false,"properties":{"distanceMetres":{"anyOf":[{"exclusiveMinimum":0,"maximum":1000000,"type":"number"},{"type":"null"}]},"durationSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"exercise":{"additionalProperties":false,"properties":{"aliases":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"archived":{"type":"boolean"},"equipment":{"maxLength":100,"minLength":1,"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"instructions":{"maxLength":2000,"type":"string"},"loadBasis":{"enum":["total","per_hand","assistance","none"],"type":"string"},"multiplier":{"anyOf":[{"const":1,"type":"number"},{"const":2,"type":"number"}]},"name":{"maxLength":100,"minLength":1,"type":"string"},"ownerId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"primaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"minItems":1,"type":"array"},"secondaryMuscles":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"type":{"enum":["resistance","bodyweight","timed","distance"],"type":"string"},"version":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"}},"required":["id","version","name","type","loadBasis","multiplier","equipment","primaryMuscles","secondaryMuscles","instructions","aliases","ownerId","archived"],"type":"object"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"loadKg":{"anyOf":[{"maximum":2000,"minimum":0,"type":"number"},{"type":"null"}]},"progression":{"additionalProperties":false,"properties":{"increment":{"anyOf":[{"exclusiveMinimum":0,"maximum":100,"type":"number"},{"type":"null"}]},"incrementUnit":{"enum":["kg","lb"],"type":"string"},"kind":{"enum":["linear","double","amrap","timed","bodyweight"],"type":"string"},"maxSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"step":{"anyOf":[{"exclusiveMinimum":0,"maximum":100,"type":"number"},{"type":"null"}]},"threshold":{"anyOf":[{"maximum":1000,"minimum":1,"type":"integer"},{"type":"null"}]},"version":{"const":1,"type":"number"}},"required":["kind","version","increment","step","incrementUnit","threshold","maxSeconds"],"type":"object"},"repsMax":{"maximum":1000,"minimum":1,"type":"integer"},"repsMin":{"maximum":1000,"minimum":1,"type":"integer"},"restSeconds":{"maximum":3600,"minimum":0,"type":"integer"},"sets":{"maximum":50,"minimum":1,"type":"integer"},"supersetId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]}},"required":["id","exercise","sets","repsMin","repsMax","loadKg","durationSeconds","distanceMetres","restSeconds","supersetId"],"type":"object"},{"type":"null"}]},"progression":{"additionalProperties":false,"properties":{"action":{"enum":["start","increase","hold","deload"],"type":"string"},"amrapSetId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"base":{"anyOf":[{"additionalProperties":false,"properties":{"durationSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"loadKg":{"anyOf":[{"maximum":2000,"minimum":0,"type":"number"},{"type":"null"}]},"reps":{"anyOf":[{"maximum":1000,"minimum":1,"type":"integer"},{"type":"null"}]}},"required":["loadKg","reps","durationSeconds"],"type":"object"},{"type":"null"}]},"decision":{"enum":["pending","accepted","overridden"],"type":"string"},"evidenceSessionIds":{"items":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"maxItems":10,"type":"array"},"evidenceSetIds":{"items":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"maxItems":200,"type":"array"},"proposed":{"additionalProperties":false,"properties":{"durationSeconds":{"anyOf":[{"maximum":86400,"minimum":1,"type":"integer"},{"type":"null"}]},"loadKg":{"anyOf":[{"maximum":2000,"minimum":0,"type":"number"},{"type":"null"}]},"reps":{"anyOf":[{"maximum":1000,"minimum":1,"type":"integer"},{"type":"null"}]}},"required":["loadKg","reps","durationSeconds"],"type":"object"},"reason":{"enum":["no_history","met_all","add_reps","below_minimum","missed_sets","load_short","mixed_loads","no_load","no_top_set","top_short","confirm_step","increment_unsupported","at_maximum","no_target_time","assistance","not_applicable","stall","deload_floor"],"type":"string"},"ruleVersion":{"const":1,"type":"number"}},"required":["ruleVersion","action","reason","proposed","base","decision","evidenceSessionIds","evidenceSetIds","amrapSetId"],"type":"object"},"skipped":{"type":"boolean"}},"required":["id","exercise","prescription","skipped"],"type":"object"},"type":"array"}$schema$::json where name = 'instances';
