-- MB-1 (AC16, PRD 4.2): local-day bounds also find a midnight that is not on a 15-minute grid. 20261204090000 sampled a
-- 15-minute grid before the midnight Postgres resolves, which misses the first instant of a date entered under a
-- local-mean-time offset with seconds (America/Mexico_City 1922-01-01 began at 06:36:36 UTC under LMT -6:36:36, and the
-- grid gave 06:45). Each bound is now the earliest qualifying instant among the grid and the exact instants at which the
-- wall clock reads the date's midnight under any offset in force within three hours of it, as packages/domain/src/dates.ts
-- localDayRange computes it. Dates outside 1900-01-01..9999-12-30 (and infinity) are refused with 22023, as in TS.
-- Additive: a new private helper and a new body for local_day_bounds.

-- The earliest instant, near `p_target`'s midnight in `p_timezone`, whose local date is `p_target` (p_after null) or is
-- after `p_after`. Null when there is none (a date the zone skipped). It does not check its arguments: callers go through
-- private.local_day_bounds, which checks the date's range and the zone against pg_timezone_names first.
create function private.earliest_local_instant(p_target date, p_timezone text, p_after date) returns timestamptz
language sql stable set search_path = '' as $$
 with resolved as (select p_target::timestamp at time zone p_timezone as r),
 grid as (select pg_catalog.generate_series(r - interval '3 hours', r, interval '15 minutes') as t from resolved),
 probes as (select r + d as p from resolved, (values (interval '-3 hours'), (interval '-1 second'), (interval '0'), (interval '3 hours')) v(d)),
 midnights as (
  select (p_target::timestamp - ((p at time zone p_timezone) - (p at time zone 'UTC'))) at time zone 'UTC' as t from probes
 ),
 candidates as (
  select t from grid
  union
  select t from midnights where (t at time zone p_timezone) = p_target::timestamp
 )
 select min(t) from candidates
 where case when p_after is null then (t at time zone p_timezone)::date = p_target else (t at time zone p_timezone)::date > p_after end
$$;
revoke all on function private.earliest_local_instant(date, text, date) from public, anon, authenticated;

create or replace function private.local_day_bounds(p_date date, p_timezone text) returns tstzrange language plpgsql stable set search_path = '' as $$
declare first_start timestamptz; first_end timestamptz;
begin
 -- Only 1900-01-01..9999-12-30, as TS localDayRange: an infinite date would never end the grid, a date beyond timestamps
 -- would raise 22008, and before 1900 local mean times reached ±16 hours, outside the offsets probed here.
 if p_date is null or p_timezone is null or p_date not between date '1900-01-01' and date '9999-12-30'
   or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
  raise exception 'Invalid date or time zone' using errcode = '22023';
 end if;
 -- Start: the earliest instant with the date. End: the earliest instant with a later date (the next date may be skipped,
 -- and a date that steps backwards is entered twice).
 first_start := private.earliest_local_instant(p_date, p_timezone, null);
 first_end := private.earliest_local_instant(p_date + 1, p_timezone, p_date);
 if first_start is null or first_end is null then
  raise exception 'The date % never happened in %', p_date, p_timezone using errcode = '22023';
 end if;
 return pg_catalog.tstzrange(first_start, first_end, '[)');
end $$;
revoke all on function private.local_day_bounds(date, text) from public, anon, authenticated;
