-- training.v1 fixture check (AR-1 box 4, MB-4 box 1; docs/architecture/003 4.13). It reads the one shared fixture,
-- packages/domain/fixtures/ac03-training.v1.json, which packages/domain/src/fixtures.test.ts also reads, from the psql variable
-- `fixture`, and checks the private.*_v1 functions of supabase/migrations/20261025234317_training_formula_v1.sql and
-- 20261213090000_mb4_training_history.sql against it. From the repository root:
--   psql -X -v ON_ERROR_STOP=1 -v fixture="$(cat packages/domain/fixtures/ac03-training.v1.json)" -f scripts/backend/sql/training-fixtures.sql
-- It holds no expected values: every expectation comes from the fixture. It names only the vector ids the AC02, AC03 and AC17
-- claims require. Everything runs in one transaction that is always rolled back, so it creates and changes nothing (the helper
-- below lives in pg_temp and goes with the rollback).
\set ON_ERROR_STOP on
\if :{?fixture}
\else
do $$ begin raise exception 'Pass the fixture text: psql -v fixture="$(cat packages/domain/fixtures/ac03-training.v1.json)"'; end $$;
\endif

begin;
set local search_path = '';
select pg_catalog.set_config('fitlog.training_fixture', :'fixture', true) is not null as fixture_loaded;

-- A history as training facts, after a vector's corrections (the fixture's historyRules): the n-th set of a session is performed
-- n minutes after its start; delete marks a set deleted; edit replaces its reps and load. Names stand for ids.
create function pg_temp.fixture_facts(f jsonb, p_history text, p_corrections jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', s.item ->> 'id', 'sessionStatus', s.item ->> 'status', 'sessionDeleted', s.item -> 'deleted',
      'startedAt', s.item ->> 'startedAt', 'localDate', s.item ->> 'localDate', 'dayId', s.item -> 'day',
      'setId', t.x ->> 'id', 'setType', t.x ->> 'setType',
      'setDeleted', to_jsonb((t.x ->> 'deleted')::boolean or coalesce(p_corrections -> 'delete' ? (t.x ->> 'id'), false)),
      'reps', coalesce(ed.edit -> 'reps', t.x -> 'reps'), 'loadKg', case when ed.edit is null then t.x -> 'loadKg' else ed.edit -> 'loadKg' end,
      'performedAt', (s.item ->> 'startedAt')::timestamptz + t.n * interval '1 minute',
      'exerciseId', e.ex ->> 'lineage', 'exerciseVersion', e.ex -> 'version', 'exerciseName', e.ex ->> 'name', 'loggingType', e.ex ->> 'type',
      'loadBasis', e.ex ->> 'loadBasis', 'multiplier', e.ex -> 'multiplier', 'primaryMuscles', e.ex -> 'primaryMuscles')), '[]'::jsonb)
  from jsonb_array_elements(f -> 'histories' -> p_history -> 'sessions') as s(item)
  cross join lateral jsonb_array_elements(s.item -> 'sets') with ordinality as t(x, n)
  cross join lateral (select f -> 'exercises' -> (t.x ->> 'exercise')) as e(ex)
  left join lateral (select c from jsonb_array_elements(coalesce(p_corrections -> 'edit', '[]'::jsonb)) as c(c) where c.c ->> 'set' = t.x ->> 'id' limit 1) as ed(edit) on true
$$;
-- The fixture exercise key for a lineage and version.
create function pg_temp.fixture_key(f jsonb, p_lineage text, p_version integer) returns text language sql immutable as $$
  select k.key from jsonb_each(f -> 'exercises') as k(key, ex) where k.ex ->> 'lineage' = p_lineage and (k.ex ->> 'version')::integer = p_version
$$;

do $$
declare
 f jsonb := current_setting('fitlog.training_fixture')::jsonb;
 by_id jsonb; vec jsonb; ex jsonb; fn regprocedure; grantee text; failures text[] := '{}'; label text;
 got text; volume numeric; working bigint; bad bigint; facts jsonb; actual jsonb; expected jsonb;
begin
 raise notice 'training.v1 fixture text sha256 %', encode(sha256(convert_to(current_setting('fitlog.training_fixture'), 'UTF8')), 'hex');
 if coalesce(f->>'fixture' <> 'ac03-training' or f->>'formula' <> 'training.v1' or f->'fixtureVersion' <> '2'::jsonb
   or jsonb_typeof(f->'exercises') <> 'object' or jsonb_array_length(f->'setVectors') < 10 or jsonb_array_length(f->'sessionVectors') < 1
   or jsonb_typeof(f->'histories') <> 'object' or jsonb_array_length(f->'recordVectors') < 1 or jsonb_array_length(f->'summaryVectors') < 1
   or jsonb_array_length(f->'previousVectors') < 1 or jsonb_array_length(f->'adherenceVectors') < 1, true) then
  raise exception 'Not the training.v1 fixture version 2, or it has too few vectors';
 end if;

 -- The formula functions are pure (immutable, or stable where they cast text to time), security invoker, with an empty
 -- search_path, and closed to PUBLIC and the API roles (a role this database lacks is skipped). A missing function stops the
 -- check here with "does not exist".
 foreach fn in array array['private.training_set_eligible_v1(text,boolean)'::regprocedure,
   'private.external_set_volume_v1(text,text,integer,text,integer,numeric,boolean)'::regprocedure,
   'private.epley_e1rm_v1(text,text,text,integer,numeric,boolean)'::regprocedure,
   'private.training_decimal_v1(numeric)'::regprocedure,
   'private.training_fact_rows_v1(jsonb,boolean)'::regprocedure,
   'private.training_records_v1(jsonb)'::regprocedure,
   'private.training_summary_v1(jsonb,date,date)'::regprocedure,
   'private.training_adherence_v1(jsonb,date,date,date)'::regprocedure,
   'private.previous_session_v1(jsonb,timestamptz,text,text,text,text)'::regprocedure] loop
  if not exists (select 1 from pg_proc p where p.oid = fn and p.provolatile in ('i', 's') and not p.prosecdef and p.proconfig = array['search_path=""']) then
   failures := failures || format('%s must be immutable or stable and security invoker with an empty search_path', fn);
  end if;
  if fn in ('private.training_set_eligible_v1(text,boolean)'::regprocedure, 'private.external_set_volume_v1(text,text,integer,text,integer,numeric,boolean)'::regprocedure,
      'private.epley_e1rm_v1(text,text,text,integer,numeric,boolean)'::regprocedure, 'private.training_decimal_v1(numeric)'::regprocedure)
    and not exists (select 1 from pg_proc p where p.oid = fn and p.provolatile = 'i') then
   failures := failures || format('%s must be immutable', fn);
  end if;
  for grantee in select r.role_name from unnest(array['public', 'anon', 'authenticated']) as r(role_name)
    where r.role_name = 'public' or exists (select 1 from pg_roles where rolname = r.role_name) loop
   if has_function_privilege(grantee::name, fn::oid, 'execute') then failures := failures || format('%s is executable by %s', fn, grantee); end if;
  end loop;
 end loop;

 select jsonb_object_agg(x.item->>'id', x.item), count(*) - count(distinct x.item->>'id')
   into by_id, bad from jsonb_array_elements(f->'setVectors') as x(item);
 if bad <> 0 then failures := failures || 'set vector ids are not unique'::text; end if;
 -- The AC claims need their own vectors, so a fixture without them fails even when every other vector passes.
 -- These are ids only; their expected values stay in the fixture.
 foreach label in array array['setVectors:ac03-working-80x8', 'sessionVectors:ac03-session', 'sessionVectors:no-eligible-session',
   'recordVectors:records-bench-history', 'recordVectors:ac17-delete-strongest-e1rm', 'recordVectors:ac17-delete-two-strongest', 'recordVectors:ac17-edit-strongest', 'recordVectors:records-edge-history',
   'summaryVectors:ac03-day-summary', 'summaryVectors:ac17-month-summary-after-delete', 'summaryVectors:ac17-month-summary-after-edit', 'summaryVectors:nothing-counted-summary',
   'previousVectors:ac02-previous-plan-day', 'previousVectors:ac02-last-chest-without-date', 'previousVectors:ac02-draft-excluded-by-status',
   'previousVectors:ac02-strictly-before-same-instant', 'previousVectors:ac02-no-match', 'previousVectors:ac02-identical-start-tie-break', 'previousVectors:ac02-muscle-trimmed-any-case',
   'adherenceVectors:adherence-through-today', 'adherenceVectors:adherence-not-scheduled'] loop
  if not exists (select 1 from jsonb_array_elements(f -> split_part(label, ':', 1)) as x(item) where x.item ->> 'id' = split_part(label, ':', 2)) then
   failures := failures || format('%s vector %s is missing', split_part(label, ':', 1), split_part(label, ':', 2));
  end if;
 end loop;
 select count(*) - count(distinct x.item->>'id') into bad from jsonb_array_elements(f->'sessionVectors' || f->'recordVectors' || f->'summaryVectors'
   || f->'previousVectors' || f->'adherenceVectors') as x(item);
 if bad <> 0 then failures := failures || 'vector ids are missing or not unique'::text; end if;

 for vec in select x.item from jsonb_array_elements(f->'setVectors') as x(item) loop
  ex := f->'exercises'->(vec->>'exercise');
  -- Nullable is not optional: a missing key is malformed instead of reading as null.
  if coalesce(ex is null or jsonb_typeof(ex->'type') <> 'string' or jsonb_typeof(ex->'loadBasis') <> 'string' or jsonb_typeof(ex->'multiplier') <> 'number'
    or jsonb_typeof(vec->'setType') <> 'string' or jsonb_typeof(vec->'deleted') <> 'boolean' or jsonb_typeof(vec->'reps') not in ('number', 'null')
    or jsonb_typeof(vec->'loadKg') not in ('string', 'null') or jsonb_typeof(vec->'expect'->'volumeKgReps') not in ('string', 'null')
    or jsonb_typeof(vec->'expect'->'e1rmKg') not in ('string', 'null'), true) then
   failures := failures || format('%s: malformed set vector', coalesce(vec->>'id', '(no id)'));
   continue;
  end if;
  got := private.training_decimal_v1(private.external_set_volume_v1(ex->>'type', ex->>'loadBasis', (ex->>'multiplier')::integer, vec->>'setType',
    (vec->>'reps')::integer, (vec->>'loadKg')::numeric, (vec->>'deleted')::boolean));
  if got is distinct from vec->'expect'->>'volumeKgReps' then
   failures := failures || format('%s volumeKgReps: expected %s, got %s', vec->>'id', coalesce(vec->'expect'->>'volumeKgReps', 'null'), coalesce(got, 'null'));
  end if;
  got := private.training_decimal_v1(private.epley_e1rm_v1(ex->>'type', ex->>'loadBasis', vec->>'setType',
    (vec->>'reps')::integer, (vec->>'loadKg')::numeric, (vec->>'deleted')::boolean));
  if got is distinct from vec->'expect'->>'e1rmKg' then
   failures := failures || format('%s e1rmKg: expected %s, got %s', vec->>'id', coalesce(vec->'expect'->>'e1rmKg', 'null'), coalesce(got, 'null'));
  end if;
 end loop;

 -- Session vectors name set vectors by id; a session with no eligible kg volume sums to null, never 0.
 for vec in select x.item from jsonb_array_elements(f->'sessionVectors') as x(item) loop
  select count(*) filter (where not coalesce(by_id ? r.ref, false)) into bad from jsonb_array_elements_text(vec->'sets') as r(ref);
  if coalesce(bad <> 0 or jsonb_array_length(vec->'sets') = 0 or jsonb_typeof(vec->'expect'->'volumeKgReps') not in ('string', 'null')
    or jsonb_typeof(vec->'expect'->'workingSets') <> 'number', true) then
   failures := failures || format('%s: malformed session vector', coalesce(vec->>'id', '(no id)'));
   continue;
  end if;
  select sum(private.external_set_volume_v1(e.exercise->>'type', e.exercise->>'loadBasis', (e.exercise->>'multiplier')::integer, s.set_vector->>'setType',
           (s.set_vector->>'reps')::integer, (s.set_vector->>'loadKg')::numeric, (s.set_vector->>'deleted')::boolean)),
         count(*) filter (where private.training_set_eligible_v1(s.set_vector->>'setType', (s.set_vector->>'deleted')::boolean))
    into volume, working
    from jsonb_array_elements_text(vec->'sets') as r(ref)
    cross join lateral (select by_id->r.ref) as s(set_vector)
    cross join lateral (select f->'exercises'->(s.set_vector->>'exercise')) as e(exercise);
  got := private.training_decimal_v1(volume);
  if got is distinct from vec->'expect'->>'volumeKgReps' then
   failures := failures || format('%s volumeKgReps: expected %s, got %s', vec->>'id', coalesce(vec->'expect'->>'volumeKgReps', 'null'), coalesce(got, 'null'));
  end if;
  if working is distinct from (vec->'expect'->>'workingSets')::bigint then
   failures := failures || format('%s workingSets: expected %s, got %s', vec->>'id', vec->'expect'->>'workingSets', working);
  end if;
 end loop;

 -- Records (PRs and versioned e1RM; AC17 corrections), read back in the fixture's terms: exercise keys and set and session names.
 for vec in select x.item from jsonb_array_elements(f->'recordVectors') as x(item) loop
  if f->'histories'->(vec->>'history') is null then failures := failures || format('%s: unknown history', vec->>'id'); continue; end if;
  facts := pg_temp.fixture_facts(f, vec->>'history', vec->'corrections');
  select coalesce(jsonb_agg(jsonb_build_object('exercise', pg_temp.fixture_key(f, r->>'exerciseId', (r->>'exerciseVersion')::integer),
      'maxLoad', case when r->'maxLoad' = 'null'::jsonb then null else jsonb_build_object('loadKg', r->'maxLoad'->'loadKg', 'set', r->'maxLoad'->'setId') end,
      'e1rm', case when r->'e1rm' = 'null'::jsonb then null else jsonb_build_object('e1rmKg', r->'e1rm'->'e1rmKg', 'set', r->'e1rm'->'setId') end,
      'volume', case when r->'volume' = 'null'::jsonb then null else jsonb_build_object('volumeKgReps', r->'volume'->'volumeKgReps', 'session', r->'volume'->'sessionId') end,
      'repsAtLoad', (select coalesce(jsonb_agg(jsonb_build_object('loadKg', a->'loadKg', 'reps', a->'reps', 'set', a->'setId') order by o), '[]'::jsonb)
                     from jsonb_array_elements(r->'repsAtLoad') with ordinality as ra(a, o)))
      order by pg_temp.fixture_key(f, r->>'exerciseId', (r->>'exerciseVersion')::integer) collate "C"), '[]'::jsonb)
    into actual from jsonb_array_elements(private.training_records_v1(facts)) as rr(r);
  if exists (select 1 from jsonb_array_elements(private.training_records_v1(facts)) as rr(r) where r->>'e1rmFormula' is distinct from 'epley.v1') then
   failures := failures || format('%s: a record does not name e1RM formula epley.v1', vec->>'id');
  end if;
  select coalesce(jsonb_agg(e order by e->>'exercise' collate "C"), '[]'::jsonb) into expected from jsonb_array_elements(vec->'expect') as x(e);
  if actual is distinct from expected then failures := failures || format('%s records: expected %s, got %s', vec->>'id', expected, actual); end if;
 end loop;

 -- Summaries: volume, frequency, muscle allocation (AC03 day; AC17 recompute).
 for vec in select x.item from jsonb_array_elements(f->'summaryVectors') as x(item) loop
  if f->'histories'->(vec->>'history') is null then failures := failures || format('%s: unknown history', vec->>'id'); continue; end if;
  actual := private.training_summary_v1(pg_temp.fixture_facts(f, vec->>'history', vec->'corrections'), (vec->>'from')::date, (vec->>'to')::date);
  actual := jsonb_set(actual, '{exercises}', (select coalesce(jsonb_agg(jsonb_build_object('exercise', pg_temp.fixture_key(f, e->>'exerciseId', (e->>'exerciseVersion')::integer),
      'sessions', e->'sessions', 'workingSets', e->'workingSets', 'volumeKgReps', e->'volumeKgReps')
      order by pg_temp.fixture_key(f, e->>'exerciseId', (e->>'exerciseVersion')::integer) collate "C"), '[]'::jsonb)
    from jsonb_array_elements(actual->'exercises') as x(e)));
  expected := jsonb_set(vec->'expect', '{exercises}', (select coalesce(jsonb_agg(e order by e->>'exercise' collate "C"), '[]'::jsonb)
    from jsonb_array_elements(vec->'expect'->'exercises') as x(e)));
  if actual is distinct from expected then failures := failures || format('%s summary: expected %s, got %s', vec->>'id', expected, actual); end if;
 end loop;

 -- Previous occurrence (AC02).
 for vec in select x.item from jsonb_array_elements(f->'previousVectors') as x(item) loop
  if f->'histories'->(vec->>'history') is null then failures := failures || format('%s: unknown history', vec->>'id'); continue; end if;
  got := private.previous_session_v1(pg_temp.fixture_facts(f, vec->>'history', null), (vec->>'before')::timestamptz, vec->>'excludeSession',
    vec->>'day', f->'exercises'->(vec->>'exercise')->>'lineage', vec->>'muscle');
  if got is distinct from vec->'expect'->>'session' then
   failures := failures || format('%s previous: expected %s, got %s', vec->>'id', coalesce(vec->'expect'->>'session', 'null'), coalesce(got, 'null'));
  end if;
 end loop;

 -- Adherence through today.
 for vec in select x.item from jsonb_array_elements(f->'adherenceVectors') as x(item) loop
  actual := coalesce(private.training_adherence_v1(vec->'occurrences', (vec->>'today')::date, (vec->>'from')::date, (vec->>'to')::date), 'null'::jsonb);
  if actual is distinct from vec->'expect' then failures := failures || format('%s adherence: expected %s, got %s', vec->>'id', vec->'expect', actual); end if;
 end loop;

 if cardinality(failures) > 0 then raise exception 'training.v1 fixture failed in SQL: %', array_to_string(failures, '; '); end if;
 raise notice 'training.v1: % set vectors and % session vectors passed in SQL; % record, % summary, % previous and % adherence vectors passed',
  jsonb_array_length(f->'setVectors'), jsonb_array_length(f->'sessionVectors'), jsonb_array_length(f->'recordVectors'),
  jsonb_array_length(f->'summaryVectors'), jsonb_array_length(f->'previousVectors'), jsonb_array_length(f->'adherenceVectors');
end $$;
rollback;
