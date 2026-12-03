-- MB-1 (AC16, PRD 4.2): a local day ends at the first instant of the next date that exists. 20261203090000 looked only
-- for the following date, so the real day before a skipped date (Pacific/Apia 2011-12-29, before Samoa jumped to
-- 2011-12-31) was refused as if it never happened. Only a date with no instant of its own is refused now, as
-- packages/domain/src/dates.ts localDayRange refuses it. Additive: replaces the function body only.
create or replace function private.local_day_bounds(p_date date, p_timezone text) returns tstzrange language plpgsql stable set search_path = '' as $$
declare first_start timestamptz; first_end timestamptz;
begin
 if p_date is null or p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
  raise exception 'Invalid date or time zone' using errcode = '22023';
 end if;
 -- The earliest instant on a 15-minute grid in the 3 hours before the midnight Postgres resolves whose local date is the
 -- day (an ambiguous midnight resolves late), or for the end, whose local date is after it (the next date may be skipped).
 select min(t) into first_start from pg_catalog.generate_series((p_date::timestamp at time zone p_timezone) - interval '3 hours', p_date::timestamp at time zone p_timezone, interval '15 minutes') t
  where (t at time zone p_timezone)::date = p_date;
 select min(t) into first_end from pg_catalog.generate_series(((p_date + 1)::timestamp at time zone p_timezone) - interval '3 hours', (p_date + 1)::timestamp at time zone p_timezone, interval '15 minutes') t
  where (t at time zone p_timezone)::date > p_date;
 if first_start is null or first_end is null then
  raise exception 'The date % never happened in %', p_date, p_timezone using errcode = '22023';
 end if;
 return pg_catalog.tstzrange(first_start, first_end, '[)');
end $$;
revoke all on function private.local_day_bounds(date, text) from public, anon, authenticated;
