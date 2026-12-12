-- body-goals.v1 fixture check (MB-6 box 1; docs/architecture/003 4.13). It reads the one shared fixture,
-- packages/domain/fixtures/body-goals.v1.json, which packages/domain/src/progress.test.ts also reads, from the psql variable
-- `fixture`, and checks the pure private.*_v1 functions of supabase/migrations/20261214090000_mb6_body_goals.sql against it:
-- AC19 (the latest daily value, means of measured days with their count, no interpolation, the 80 -> 75 goal at 78) and AC42
-- (the strength goal's window, load basis and baseline). From the repository root:
--   psql -X -v ON_ERROR_STOP=1 -v fixture="$(cat packages/domain/fixtures/body-goals.v1.json)" -f scripts/backend/sql/body-goals-fixtures.sql
-- It holds no expected values: every expectation comes from the fixture. It names only the vector ids the AC19 and AC42 claims
-- require. Everything runs in one transaction that is always rolled back, so it creates and changes nothing.
\set ON_ERROR_STOP on
\if :{?fixture}
\else
do $$ begin raise exception 'Pass the fixture text: psql -v fixture="$(cat packages/domain/fixtures/body-goals.v1.json)"'; end $$;
\endif

begin;
set local search_path = '';
select pg_catalog.set_config('fitlog.body_fixture', :'fixture', true) is not null as fixture_loaded;

-- A body history after a vector's corrections: delete marks an entry deleted; edit replaces its weight.
create function pg_temp.fixture_entries(f jsonb, p_history text, p_corrections jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(e.item
      || jsonb_build_object('deleted', to_jsonb((e.item ->> 'deleted')::boolean
           or exists (select 1 from jsonb_array_elements(p_corrections) c(c) where c.c ->> 'delete' = e.item ->> 'id')))
      || coalesce((select jsonb_build_object('weightKg', c.c -> 'weightKg') from jsonb_array_elements(p_corrections) c(c)
                   where c.c ->> 'edit' = e.item ->> 'id' limit 1), '{}'::jsonb)), '[]'::jsonb)
  from jsonb_array_elements(f -> 'bodyHistories' -> p_history -> 'entries') as e(item)
$$;
-- A strength history as facts after a vector's corrections: delete marks a set deleted; edit replaces its reps and load.
create function pg_temp.fixture_facts(f jsonb, p_history text, p_corrections jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', s.item ->> 'id', 'sessionStatus', s.item ->> 'status', 'sessionDeleted', s.item -> 'deleted', 'timezone', s.item ->> 'timezone',
      'setId', t.x ->> 'id', 'setType', t.x ->> 'setType',
      'setDeleted', to_jsonb((t.x ->> 'deleted')::boolean
        or exists (select 1 from jsonb_array_elements(p_corrections) c(c) where c.c ->> 'delete' = t.x ->> 'id')),
      'reps', coalesce(ed.edit -> 'reps', t.x -> 'reps'), 'loadKg', case when ed.edit is null then t.x -> 'loadKg' else ed.edit -> 'loadKg' end,
      'performedAt', t.x ->> 'performedAt', 'exerciseId', e.ex ->> 'id', 'exerciseVersion', e.ex -> 'version',
      'loggingType', e.ex ->> 'type', 'loadBasis', e.ex ->> 'loadBasis')), '[]'::jsonb)
  from jsonb_array_elements(f -> 'strengthHistories' -> p_history -> 'sessions') as s(item)
  cross join lateral jsonb_array_elements(s.item -> 'sets') as t(x)
  cross join lateral (select f -> 'exercises' -> (t.x ->> 'exercise')) as e(ex)
  left join lateral (select c.c from jsonb_array_elements(p_corrections) as c(c) where c.c ->> 'edit' = t.x ->> 'id' limit 1) as ed(edit) on true
$$;
-- A span or a daily list as the fixture writes it.
create function pg_temp.span(p jsonb) returns jsonb language sql immutable as $$
  select case when p is null or p = 'null'::jsonb then 'null'::jsonb
    else jsonb_build_object('value', p -> 'value', 'count', p -> 'count', 'from', p -> 'from', 'to', p -> 'to') end
$$;
create function pg_temp.measure(p jsonb) returns jsonb language sql immutable as $$
  select case when p is null or p = 'null'::jsonb then 'null'::jsonb else jsonb_build_object('value', p -> 'value', 'set', p -> 'setId') end
$$;

do $$
declare
 f jsonb := current_setting('fitlog.body_fixture')::jsonb;
 vec jsonb; g jsonb; ex jsonb; fn regprocedure; grantee text; failures text[] := '{}'; label text; bad bigint;
 entries jsonb; actual jsonb; expected jsonb; got jsonb;
begin
 raise notice 'body-goals.v1 fixture text sha256 %', encode(sha256(convert_to(current_setting('fitlog.body_fixture'), 'UTF8')), 'hex');
 if coalesce(f ->> 'fixture' <> 'body-goals.v1' or f -> 'fixtureVersion' <> '1'::jsonb or jsonb_typeof(f -> 'bodyHistories') <> 'object'
   or jsonb_typeof(f -> 'strengthHistories') <> 'object' or jsonb_array_length(f -> 'dailyVectors') < 1 or jsonb_array_length(f -> 'averageVectors') < 1
   or jsonb_array_length(f -> 'weeklyVectors') < 1 or jsonb_array_length(f -> 'goalVectors') < 1 or jsonb_array_length(f -> 'strengthVectors') < 1, true) then
  raise exception 'Not the body-goals.v1 fixture version 1, or it has too few vectors';
 end if;

 -- The functions are pure (immutable, or stable where they cast text to time), security invoker, with an empty search_path,
 -- and closed to PUBLIC and the API roles. A missing function stops the check here with "does not exist".
 foreach fn in array array['private.body_metric_value_v1(jsonb,text)'::regprocedure,
   'private.body_daily_rows_v1(jsonb,text)'::regprocedure,
   'private.body_daily_values_v1(jsonb,text)'::regprocedure,
   'private.body_latest_v1(jsonb,text)'::regprocedure,
   'private.body_span_v1(jsonb,text,date,date)'::regprocedure,
   'private.body_moving_average_v1(jsonb,text,date)'::regprocedure,
   'private.body_week_mean_v1(jsonb,text,date)'::regprocedure,
   'private.goal_ratio_v1(numeric,numeric,numeric)'::regprocedure,
   'private.numeric_goal_status_v1(jsonb,jsonb)'::regprocedure,
   'private.strength_fact_value_v1(jsonb,jsonb)'::regprocedure,
   'private.strength_goal_status_v1(jsonb,jsonb,date)'::regprocedure] loop
  if not exists (select 1 from pg_proc p where p.oid = fn and p.provolatile in ('i', 's') and not p.prosecdef and p.proconfig = array['search_path=""']) then
   failures := failures || format('%s must be immutable or stable and security invoker with an empty search_path', fn);
  end if;
  for grantee in select r.role_name from unnest(array['public', 'anon', 'authenticated']) as r(role_name)
    where r.role_name = 'public' or exists (select 1 from pg_roles where rolname = r.role_name) loop
   if has_function_privilege(grantee::name, fn::oid, 'execute') then failures := failures || format('%s is executable by %s', fn, grantee); end if;
  end loop;
 end loop;

 -- The AC claims need their own vectors, so a fixture without them fails even when every other vector passes.
 foreach label in array array['dailyVectors:ac19-latest-daily-weight', 'dailyVectors:notes-only-no-value', 'dailyVectors:edit-and-delete-recompute-daily',
   'averageVectors:ac19-seven-day-mean-full-week', 'averageVectors:ac19-seven-day-mean-gaps', 'averageVectors:ac19-seven-day-mean-one-sample',
   'averageVectors:ac19-seven-day-mean-none', 'weeklyVectors:ac19-week-of-5-october', 'weeklyVectors:ac19-week-of-12-october',
   'goalVectors:ac19-loss-80-to-75-at-78', 'goalVectors:equal-target-and-baseline-met', 'goalVectors:maintenance-in-range',
   'goalVectors:maintenance-outside-range', 'goalVectors:not-measured',
   'strengthVectors:ac42-max-load-50-percent', 'strengthVectors:ac42-no-new-measurement', 'strengthVectors:ac42-e1rm-differs-from-max-load',
   'strengthVectors:ac42-reps-at-fixed-load', 'strengthVectors:ac42-wrong-load-basis', 'strengthVectors:ac42-per-hand-goal-uses-per-hand-load',
   'strengthVectors:ac42-deleted-baseline-needs-review', 'strengthVectors:ac42-corrected-baseline-needs-review',
   'strengthVectors:ac42-cutoff-is-strict', 'strengthVectors:ac42-no-deadline-runs-to-today'] loop
  if not exists (select 1 from jsonb_array_elements(f -> split_part(label, ':', 1)) as x(item) where x.item ->> 'id' = split_part(label, ':', 2)) then
   failures := failures || format('%s vector %s is missing', split_part(label, ':', 1), split_part(label, ':', 2));
  end if;
 end loop;
 select count(*) - count(distinct x.item ->> 'id') into bad from jsonb_array_elements(f -> 'dailyVectors' || f -> 'averageVectors'
   || f -> 'weeklyVectors' || f -> 'goalVectors' || f -> 'strengthVectors') as x(item);
 if bad <> 0 then failures := failures || 'vector ids are missing or not unique'::text; end if;

 -- Daily values (AC19: the latest of the day, by instant then id; note-only and other-metric entries never displace it).
 for vec in select x.item from jsonb_array_elements(f -> 'dailyVectors') as x(item) loop
  if f -> 'bodyHistories' -> (vec ->> 'history') is null then failures := failures || format('%s: unknown history', vec ->> 'id'); continue; end if;
  entries := pg_temp.fixture_entries(f, vec ->> 'history', vec -> 'corrections');
  select coalesce(jsonb_agg(jsonb_build_object('localDate', d -> 'localDate', 'value', d -> 'value', 'entry', d -> 'entryId') order by o), '[]'::jsonb)
    into actual from jsonb_array_elements(private.body_daily_values_v1(entries, vec ->> 'metric')) with ordinality as x(d, o);
  if actual is distinct from vec -> 'expect' then failures := failures || format('%s daily: expected %s, got %s', vec ->> 'id', vec -> 'expect', actual); end if;
 end loop;

 -- Seven-day means (AC19: measured days only, with the count; nothing measured is null).
 for vec in select x.item from jsonb_array_elements(f -> 'averageVectors') as x(item) loop
  entries := pg_temp.fixture_entries(f, vec ->> 'history', vec -> 'corrections');
  actual := pg_temp.span(private.body_moving_average_v1(entries, vec ->> 'metric', (vec ->> 'date')::date));
  if actual is distinct from vec -> 'expect' then failures := failures || format('%s seven-day: expected %s, got %s', vec ->> 'id', vec -> 'expect', actual); end if;
 end loop;

 -- Weekly means (Monday to Sunday).
 for vec in select x.item from jsonb_array_elements(f -> 'weeklyVectors') as x(item) loop
  entries := pg_temp.fixture_entries(f, vec ->> 'history', vec -> 'corrections');
  actual := pg_temp.span(private.body_week_mean_v1(entries, vec ->> 'metric', (vec ->> 'date')::date));
  if actual is distinct from vec -> 'expect' then failures := failures || format('%s week: expected %s, got %s', vec ->> 'id', vec -> 'expect', actual); end if;
 end loop;

 -- Numeric goals over the latest daily value (AC19: 80 -> 75 at 78 is 40%).
 for vec in select x.item from jsonb_array_elements(f -> 'goalVectors') as x(item) loop
  entries := pg_temp.fixture_entries(f, vec ->> 'history', vec -> 'corrections');
  got := private.numeric_goal_status_v1(vec -> 'goal', private.body_latest_v1(entries, vec ->> 'metric'));
  actual := case when got ->> 'state' = 'not_measured' then jsonb_build_object('state', got -> 'state')
    when got ->> 'state' = 'progress' then jsonb_build_object('state', got -> 'state', 'current', got -> 'current' -> 'value',
      'currentDate', got -> 'current' -> 'localDate', 'progress', got -> 'progress', 'reached', got -> 'reached')
    else jsonb_build_object('state', got -> 'state', 'current', got -> 'current' -> 'value', 'currentDate', got -> 'current' -> 'localDate') end;
  if actual is distinct from vec -> 'expect' then failures := failures || format('%s goal: expected %s, got %s', vec ->> 'id', vec -> 'expect', actual); end if;
 end loop;

 -- Strength goals (AC42).
 for vec in select x.item from jsonb_array_elements(f -> 'strengthVectors') as x(item) loop
  if f -> 'strengthHistories' -> (vec ->> 'history') is null then failures := failures || format('%s: unknown history', vec ->> 'id'); continue; end if;
  ex := f -> 'exercises' -> (vec -> 'goal' ->> 'exercise');
  g := (vec -> 'goal') - 'exercise' - 'baselineSet'
    || jsonb_build_object('exerciseId', ex -> 'id', 'exerciseVersion', ex -> 'version', 'baselineSetId', vec -> 'goal' -> 'baselineSet');
  got := private.strength_goal_status_v1(g, pg_temp.fixture_facts(f, vec ->> 'history', vec -> 'corrections'), (vec ->> 'today')::date);
  actual := case when got ->> 'state' = 'baseline_needs_review' then jsonb_build_object('state', got -> 'state')
    when got ->> 'state' = 'baseline_only' then jsonb_build_object('state', got -> 'state', 'outsideWindow', pg_temp.measure(got -> 'outsideWindow'))
    else jsonb_build_object('state', got -> 'state', 'current', pg_temp.measure(got -> 'current'), 'progress', got -> 'progress',
      'reached', got -> 'reached', 'outsideWindow', pg_temp.measure(got -> 'outsideWindow')) end;
  if actual is distinct from vec -> 'expect' then failures := failures || format('%s strength: expected %s, got %s', vec ->> 'id', vec -> 'expect', actual); end if;
 end loop;

 if cardinality(failures) > 0 then raise exception 'body-goals.v1 fixture failed in SQL: %', array_to_string(failures, '; '); end if;
 raise notice 'body-goals.v1: % daily, % seven-day, % weekly, % goal and % strength vectors passed in SQL',
  jsonb_array_length(f -> 'dailyVectors'), jsonb_array_length(f -> 'averageVectors'), jsonb_array_length(f -> 'weeklyVectors'),
  jsonb_array_length(f -> 'goalVectors'), jsonb_array_length(f -> 'strengthVectors');
end $$;
rollback;
