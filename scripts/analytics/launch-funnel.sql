-- PL-10: the launch funnel (PRD 2 and 23.3). Read only. Run as the database owner:
--   psql "$DATABASE_URL" -At -f scripts/analytics/launch-funnel.sql
-- Columns: section | order | step | week (Monday, UTC; weekly logging only) | members | base | percent of the base.
-- Members are pseudonyms, counted once. An empty percent means the base is empty: it is not 0%.
-- Accounts that signed up before events were recorded have no sign-up or onboarding events, so the activation funnel, weekly
-- logging and the conversion base leave them out.
with reached as (
  select subject_id, event, min(occurred_at) as first_at
  from private.analytics_events
  group by subject_id, event
),
steps(ord, step) as (
  values (1, 'signup_started'), (2, 'signup_completed'), (3, 'onboarding_completed'),
         (4, 'workout_started'), (5, 'set_committed'), (6, 'workout_finished')
),
-- Activation: a member counts at a step only if every earlier step was also reached.
activation_members as (
  select s.ord, s.step,
    (select count(*) from (
       select r.subject_id from reached r join steps t on t.step = r.event and t.ord <= s.ord
       group by r.subject_id having count(*) = s.ord) x) as members
  from steps s
),
activation as (
  select 1 as section_ord, 'activation' as section, ord, step, null::date as week, members,
    coalesce(lag(members) over (order by ord), members) as base
  from activation_members
),
-- Weekly logging: of the members onboarded by the end of a week, those with a finished workout or a confirmed meal in it.
-- Every week from the first onboarding to the latest activity has a row, a week nobody logged in too.
logged as (
  select distinct date_trunc('week', occurred_at at time zone 'utc')::date as week, subject_id
  from private.analytics_events
  where event in ('workout_finished', 'meal_confirmed')
),
onboarded as (
  select subject_id, first_at from reached where event = 'onboarding_completed'
),
weeks as (
  select generate_series(
    (select date_trunc('week', min(first_at) at time zone 'utc') from onboarded),
    (select date_trunc('week', max(occurred_at) at time zone 'utc') from private.analytics_events
      where event not in ('signup_started', 'signup_completed')),
    interval '7 days')::date as week
),
weekly as (
  select 2, 'weekly_logging', 1, 'logged_a_workout_or_meal', w.week,
    (select count(*) from logged l join onboarded o on o.subject_id = l.subject_id
      where l.week = w.week and o.first_at < (w.week + 7)::timestamp at time zone 'utc'),
    (select count(*) from onboarded b where b.first_at < (w.week + 7)::timestamp at time zone 'utc')
  from weeks w
),
-- Each later step is counted among those who reached the step it is measured against.
pairs(section_ord, section, ord, step, event, of_event) as (
  values
    (3, 'ai_confirmation', 1, 'analysis_started', 'analysis_started', 'analysis_started'),
    (3, 'ai_confirmation', 2, 'analysis_ready', 'analysis_ready', 'analysis_started'),
    (3, 'ai_confirmation', 3, 'analysis_confirmed', 'analysis_confirmed', 'analysis_ready'),
    (3, 'ai_confirmation', 4, 'analysis_failed', 'analysis_failed', 'analysis_started'),
    (4, 'history_retrieval', 1, 'history_previous_opened', 'history_previous_opened', 'workout_finished'),
    (5, 'conversion', 1, 'paywall_opened', 'paywall_opened', 'onboarding_completed'),
    (5, 'conversion', 2, 'purchase_verified', 'purchase_verified', 'paywall_opened')
),
later as (
  select p.section_ord, p.section, p.ord, p.step, null::date,
    (select count(*) from reached a join reached b on b.subject_id = a.subject_id
      where a.event = p.of_event and b.event = p.event),
    (select count(*) from reached a where a.event = p.of_event)
  from pairs p
)
select section, ord, step, week, members, base, round(100.0 * members / nullif(base, 0), 1) as percent
from (
  select * from activation
  union all select * from weekly
  union all select * from later
) funnel
order by section_ord, ord, week;
