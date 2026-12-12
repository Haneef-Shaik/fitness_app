-- MB-6: body records and goals (PRD 11.1, 11.2; AC19, AC42).
--
-- Pure functions hold every rule: the daily value of a body metric, the seven-day and weekly means of measured days with their
-- count, numeric goal progress, and the strength goal's window, load basis and baseline. The shared fixture
-- packages/domain/fixtures/body-goals.v1.json checks them through scripts/backend/sql/body-goals-fixtures.sql, as
-- packages/domain/src/progress.test.ts checks the TypeScript twins in packages/domain/src/progress.ts (003 4.13).
--
-- A body entry: {id, measuredAt, localDate, weightKg, bodyFat, measurements, deleted}. A strength fact: {sessionId,
-- sessionStatus, sessionDeleted, timezone, setId, setType, setDeleted, reps, loadKg, performedAt, exerciseId, exerciseVersion,
-- loggingType, loadBasis}. A boolean that is missing is never read as false. Ids compare in code-unit order (collate "C").
-- Derived values leave as canonical decimal text (private.training_decimal_v1, 003 4.9).

-- ---------------------------------------------------------------- pure body functions
-- `weight`, `bodyFat` or `measurement:<key>`.
create function private.body_metric_value_v1(p_entry jsonb, p_metric text) returns numeric
language sql immutable parallel safe security invoker set search_path = '' as $$
  select case when p_metric = 'weight' then (p_entry ->> 'weightKg')::numeric
              when p_metric = 'bodyFat' then (p_entry ->> 'bodyFat')::numeric
              when p_metric like 'measurement:%' then (p_entry -> 'measurements' ->> substr(p_metric, 13))::numeric
         end
$$;
revoke all on function private.body_metric_value_v1(jsonb, text) from public, anon, authenticated;

-- One row per local day: the latest live entry that has the metric, by measured instant, then the greater id (PRD 11.1).
create function private.body_daily_rows_v1(p_entries jsonb, p_metric text)
returns table(local_date date, value numeric, entry_id text, measured_at timestamptz)
language sql stable parallel safe security invoker set search_path = '' as $$
  select distinct on ((e ->> 'localDate')::date) (e ->> 'localDate')::date, private.body_metric_value_v1(e, p_metric), e ->> 'id',
    (e ->> 'measuredAt')::timestamptz
  from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) as x(e)
  where e -> 'deleted' = 'false'::jsonb and private.body_metric_value_v1(e, p_metric) is not null
  order by (e ->> 'localDate')::date, (e ->> 'measuredAt')::timestamptz desc, e ->> 'id' collate "C" desc
$$;
revoke all on function private.body_daily_rows_v1(jsonb, text) from public, anon, authenticated;

create function private.body_daily_values_v1(p_entries jsonb, p_metric text) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('localDate', d.local_date, 'value', private.training_decimal_v1(d.value),
      'entryId', d.entry_id, 'measuredAt', d.measured_at) order by d.local_date), '[]'::jsonb)
  from private.body_daily_rows_v1(p_entries, p_metric) as d
$$;
revoke all on function private.body_daily_values_v1(jsonb, text) from public, anon, authenticated;

-- The latest daily value and its date; null when the metric was never measured.
create function private.body_latest_v1(p_entries jsonb, p_metric text) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  select jsonb_build_object('localDate', d.local_date, 'value', private.training_decimal_v1(d.value), 'entryId', d.entry_id,
    'measuredAt', d.measured_at)
  from private.body_daily_rows_v1(p_entries, p_metric) as d order by d.local_date desc limit 1
$$;
revoke all on function private.body_latest_v1(jsonb, text) from public, anon, authenticated;

-- The mean of the daily values that exist from p_from to p_to, with their count; missing days are never filled in.
create function private.body_span_v1(p_entries jsonb, p_metric text, p_from date, p_to date) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  select case when count(*) = 0 then null
    else jsonb_build_object('value', private.training_decimal_v1(avg(d.value)), 'count', count(*), 'from', p_from, 'to', p_to) end
  from private.body_daily_rows_v1(p_entries, p_metric) as d where d.local_date between p_from and p_to
$$;
revoke all on function private.body_span_v1(jsonb, text, date, date) from public, anon, authenticated;

-- Seven-day mean on p_date: day D-6 through D.
create function private.body_moving_average_v1(p_entries jsonb, p_metric text, p_date date) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  select private.body_span_v1(p_entries, p_metric, p_date - 6, p_date)
$$;
revoke all on function private.body_moving_average_v1(jsonb, text, date) from public, anon, authenticated;

-- The local Monday-to-Sunday week that holds p_date.
create function private.body_week_mean_v1(p_entries jsonb, p_metric text, p_date date) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  select private.body_span_v1(p_entries, p_metric, p_date - (extract(isodow from p_date)::integer - 1),
    p_date - (extract(isodow from p_date)::integer - 1) + 6)
$$;
revoke all on function private.body_week_mean_v1(jsonb, text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------- pure goal functions
-- clamp((current - baseline) / (target - baseline), 0, 1); equal target and baseline is already met (no division by zero);
-- reached when the unclamped ratio is at least 1 (PRD 11.2).
create function private.goal_ratio_v1(p_baseline numeric, p_target numeric, p_current numeric) returns jsonb
language sql immutable parallel safe security invoker set search_path = '' as $$
  select jsonb_build_object('progress', private.training_decimal_v1(greatest(0, least(1, r.raw))), 'reached', r.raw >= 1)
  from (select case when round(p_target, 6) = round(p_baseline, 6) then 1::numeric
                    else (p_current - p_baseline) / (p_target - p_baseline) end as raw) as r
$$;
revoke all on function private.goal_ratio_v1(numeric, numeric, numeric) from public, anon, authenticated;

-- A body goal ({type, baseline, target, rangeMin, rangeMax}) against the latest value of its metric (body_latest_v1's shape).
-- No value is not_measured, never 0 %; maintenance is in_range or outside_range against inclusive explicit bounds.
create function private.numeric_goal_status_v1(p_goal jsonb, p_current jsonb) returns jsonb
language sql immutable parallel safe security invoker set search_path = '' as $$
  select case
    when p_current is null or p_current = 'null'::jsonb then jsonb_build_object('state', 'not_measured')
    when p_goal ->> 'type' = 'maintenance' then jsonb_build_object(
      'state', case when round((p_current ->> 'value')::numeric, 6)
                     between round(coalesce((p_goal ->> 'rangeMin')::numeric, (p_goal ->> 'target')::numeric), 6)
                         and round(coalesce((p_goal ->> 'rangeMax')::numeric, (p_goal ->> 'target')::numeric), 6)
                    then 'in_range' else 'outside_range' end,
      'current', p_current)
    else jsonb_build_object('state', 'progress', 'current', p_current)
      || private.goal_ratio_v1((p_goal ->> 'baseline')::numeric, (p_goal ->> 'target')::numeric, (p_current ->> 'value')::numeric)
  end
$$;
revoke all on function private.numeric_goal_status_v1(jsonb, jsonb) from public, anon, authenticated;

-- The goal's metric for one set, or null when the set does not qualify for the goal at all (any date): a completed,
-- non-deleted session; a live working, drop or failure set; the goal's exercise id, version and load basis. max_load is the
-- external load, e1rm is Epley v1 (AR-1), reps count only at exactly the fixed load (0 for an unloaded set).
create function private.strength_fact_value_v1(p_goal jsonb, f jsonb) returns numeric
language sql immutable parallel safe security invoker set search_path = '' as $$
  select case when f ->> 'sessionStatus' = 'completed' and f -> 'sessionDeleted' = 'false'::jsonb and f -> 'setDeleted' = 'false'::jsonb
      and private.training_set_eligible_v1(f ->> 'setType', false)
      and f ->> 'exerciseId' = p_goal ->> 'exerciseId' and (f ->> 'exerciseVersion')::integer = (p_goal ->> 'exerciseVersion')::integer
      and f ->> 'loadBasis' = p_goal ->> 'loadBasis' and f ->> 'loggingType' in ('resistance', 'bodyweight') and (f ->> 'reps') is not null
    then case p_goal ->> 'metric'
      when 'max_load' then case when (f ->> 'loadKg')::numeric > 0 then (f ->> 'loadKg')::numeric end
      when 'e1rm' then private.epley_e1rm_v1(f ->> 'loggingType', f ->> 'loadBasis', f ->> 'setType', (f ->> 'reps')::integer,
                                             (f ->> 'loadKg')::numeric, false)
      when 'reps' then case when p_goal ->> 'fixedLoadKg' is not null
                              and round(coalesce((f ->> 'loadKg')::numeric, 0), 6) = round((p_goal ->> 'fixedLoadKg')::numeric, 6)
                            then (f ->> 'reps')::numeric end
    end
  end
$$;
revoke all on function private.strength_fact_value_v1(jsonb, jsonb) from public, anon, authenticated;

-- A strength goal (PRD 11.2, AC42): {metric, exerciseId, exerciseVersion, loadBasis, fixedLoadKg, baseline, baselineSetId,
-- baselineCutoff, startDate, deadline, target}. Sets count strictly after the cutoff, from the start date to the deadline (or
-- p_today) by their local date in the session's time zone. A later qualifying set is outsideWindow and never reaches the
-- goal. A baseline set that is gone, no longer qualifies or now gives another value is baseline_needs_review: numeric
-- progress stops rather than move the denominator. The best set is the highest value; an equal value later is not better.
create function private.strength_goal_status_v1(p_goal jsonb, p_facts jsonb, p_today date) returns jsonb
language sql stable parallel safe security invoker set search_path = '' as $$
  with g as (
    select (p_goal ->> 'baselineCutoff')::timestamptz as cutoff, (p_goal ->> 'startDate')::date as start_date,
      (p_goal ->> 'deadline')::date as deadline, (p_goal ->> 'baseline')::numeric as baseline, (p_goal ->> 'target')::numeric as target,
      p_goal ->> 'baselineSetId' as baseline_set),
  v as (
    select f ->> 'setId' as set_id, (f ->> 'performedAt')::timestamptz as performed_at,
      ((f ->> 'performedAt')::timestamptz at time zone (f ->> 'timezone'))::date as day, private.strength_fact_value_v1(p_goal, f) as value
    from jsonb_array_elements(coalesce(p_facts, '[]'::jsonb)) as x(f)),
  q as (
    select v.*, case when v.day between g.start_date and coalesce(g.deadline, p_today) then 'inside'
                     when g.deadline is not null and v.day > g.deadline then 'outside' end as place
    from v cross join g where v.value is not null and v.performed_at > g.cutoff),
  ranked as (
    select q.place, jsonb_build_object('value', private.training_decimal_v1(q.value), 'setId', q.set_id, 'performedAt', q.performed_at) as m,
      q.value, row_number() over (partition by q.place order by round(q.value, 6) desc, q.performed_at, q.set_id collate "C") as n
    from q where q.place is not null)
  select case
    when g.baseline_set is not null and not exists (
        select 1 from v where v.set_id = g.baseline_set and v.value is not null and round(v.value, 6) = round(g.baseline, 6))
      then jsonb_build_object('state', 'baseline_needs_review')
    when c.m is null then jsonb_build_object('state', 'baseline_only', 'outsideWindow', o.m)
    else jsonb_build_object('state', 'progress', 'current', c.m, 'outsideWindow', o.m) || private.goal_ratio_v1(g.baseline, g.target, c.value)
  end
  from g
  left join ranked as c on c.place = 'inside' and c.n = 1
  left join ranked as o on o.place = 'outside' and o.n = 1
$$;
revoke all on function private.strength_goal_status_v1(jsonb, jsonb, date) from public, anon, authenticated;
