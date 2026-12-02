-- AC16 fixture check (MB-1 box 4, PRD 4.2). It reads the one shared fixture, packages/domain/fixtures/ac16-dates-units.v1.json,
-- which packages/domain/src/ac16.test.ts also reads, from the psql variable `fixture`, and checks the server side against it:
-- private.to_canonical, private.from_canonical and private.local_day_bounds (20261202090000_mb1_dates_units.sql), the local
-- date that the body-entry trigger enforces, and a real timezone and unit change on a profile with an existing body entry.
-- From the repository root:
--   psql -X -v ON_ERROR_STOP=1 -v fixture="$(cat packages/domain/fixtures/ac16-dates-units.v1.json)" -f scripts/backend/sql/ac16-fixtures.sql
-- It holds no expected values. Everything runs in one transaction that is always rolled back, so it creates and changes nothing.
\set ON_ERROR_STOP on
\if :{?fixture}
\else
do $$ begin raise exception 'Pass the fixture text: psql -v fixture="$(cat packages/domain/fixtures/ac16-dates-units.v1.json)"'; end $$;
\endif

begin;
set local search_path = '';
select pg_catalog.set_config('fitlog.ac16_fixture', :'fixture', true) is not null as fixture_loaded;
do $$
declare
 f jsonb := current_setting('fitlog.ac16_fixture')::jsonb;
 v jsonb; got text; bounds tstzrange; fn regprocedure; grantee text; failures text[] := '{}';
 member uuid := '00000000-0000-4000-8000-000000ac1601'; entry uuid := '00000000-0000-4000-8000-000000ac1602';
 stored public.body_entries; after_change public.body_entries; counts text;
begin
 raise notice 'ac16 fixture text sha256 %', encode(sha256(convert_to(current_setting('fitlog.ac16_fixture'), 'UTF8')), 'hex');
 if coalesce(f->>'fixture' <> 'ac16-dates-units' or f->'fixtureVersion' <> '1'::jsonb or jsonb_array_length(f->'conversions') < 8
   or jsonb_array_length(f->'localDates') < 8 or jsonb_array_length(f->'dayRanges') < 5 or jsonb_array_length(f->'preferenceChanges') < 1, true) then
  raise exception 'Not the AC16 fixture, or it has too few vectors';
 end if;

 -- The helpers are security invoker with an empty search_path and closed to PUBLIC and the API roles.
 foreach fn in array array['private.to_canonical(numeric,text)'::regprocedure, 'private.from_canonical(numeric,text,text)'::regprocedure,
   'private.local_day_bounds(date,text)'::regprocedure] loop
  if not exists (select 1 from pg_proc p where p.oid = fn and not p.prosecdef and p.proconfig = array['search_path=""']) then
   failures := failures || format('%s must be security invoker with an empty search_path', fn);
  end if;
  for grantee in select r.role_name from unnest(array['public', 'anon', 'authenticated']) as r(role_name)
    where r.role_name = 'public' or exists (select 1 from pg_roles where rolname = r.role_name) loop
   if has_function_privilege(grantee::name, fn::oid, 'execute') then failures := failures || format('%s is executable by %s', fn, grantee); end if;
  end loop;
 end loop;

 for v in select x.item from jsonb_array_elements(f->'conversions') as x(item) loop
  got := trim_scale(round(private.to_canonical((v->>'value')::numeric, v->>'unit'), 6))::text;
  if got is distinct from v->>'canonical' or private.canonical_unit(v->>'unit') is distinct from v->>'canonicalUnit' then
   failures := failures || format('%s: canonical %s %s, expected %s %s', v->>'id', coalesce(got, 'null'), private.canonical_unit(v->>'unit'), coalesce(v->>'canonical', 'null'), v->>'canonicalUnit');
  end if;
 end loop;

 for v in select x.item from jsonb_array_elements(f->'inDisplayUnit') as x(item) loop
  got := trim_scale(round(private.from_canonical((v->>'canonical')::numeric, v->>'canonicalUnit', v->>'unit'), 6))::text;
  if got is distinct from v->>'value' then failures := failures || format('%s: %s, expected %s', v->>'id', coalesce(got, 'null'), v->>'value'); end if;
 end loop;

 for v in select x.item from jsonb_array_elements(f->'localDates') as x(item) loop
  got := (((v->>'instant')::timestamptz at time zone (v->>'zone'))::date)::text;
  if got is distinct from v->>'localDate' then failures := failures || format('%s: local date %s, expected %s', v->>'id', got, v->>'localDate'); end if;
 end loop;

 for v in select x.item from jsonb_array_elements(f->'dayRanges') as x(item) loop
  bounds := private.local_day_bounds((v->>'date')::date, v->>'zone');
  if lower(bounds) is distinct from (v->>'start')::timestamptz or upper(bounds) is distinct from (v->>'end')::timestamptz
    or not lower_inc(bounds) or upper_inc(bounds) or extract(epoch from upper(bounds) - lower(bounds)) / 60 <> (v->>'minutes')::numeric then
   failures := failures || format('%s: %s, expected [%s,%s) of %s minutes', v->>'id', bounds, v->>'start', v->>'end', v->>'minutes');
  end if;
 end loop;

 for v in select x.item from jsonb_array_elements(f->'weeks') as x(item) loop
  got := (date_trunc('week', (v->>'date')::date::timestamp)::date)::text;
  if got is distinct from v->>'weekStart' or (got::date + 7)::text is distinct from v->>'weekEndExclusive' then
   failures := failures || format('%s: week starts %s, expected %s', v->>'id', got, v->>'weekStart');
  end if;
 end loop;

 -- A timezone and unit change on a real profile leaves an existing body entry's local date and canonical kilograms alone, and
 -- the trigger still refuses a local date that does not match the stored zone.
 for v in select x.item from jsonb_array_elements(f->'preferenceChanges') as x(item) loop
  insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
   values (member, 'authenticated', 'authenticated', 'ac16-fixture@example.invalid', now(), now(), now());
  insert into public.profiles (id, display_name, date_of_birth, timezone, weight_unit, length_unit, terms_version, privacy_version, onboarding_complete)
   values (member, 'AC16 fixture', '1990-01-01', v->'before'->>'timezone', v->'before'->>'weightUnit', v->'before'->>'lengthUnit', 'fixture', 'fixture', true);
  insert into public.body_entries (id, owner_id, measured_at, local_date, timezone, weight_kg)
   values (entry, member, (v->'record'->>'measuredAt')::timestamptz, (v->'record'->>'localDate')::date, v->'record'->>'zone', (v->'record'->>'weightKg')::numeric)
   returning * into stored;
  update public.profiles set timezone = v->'after'->>'timezone', weight_unit = v->'after'->>'weightUnit', length_unit = v->'after'->>'lengthUnit' where id = member;
  select * into after_change from public.body_entries where id = entry;
  if after_change is distinct from stored then failures := failures || format('%s: the body entry changed after the preference change', v->>'id'); end if;
  if after_change.local_date::text is distinct from v->'record'->>'localDate' then failures := failures || format('%s: stored local date %s', v->>'id', after_change.local_date); end if;
  if ((after_change.measured_at at time zone (v->'after'->>'timezone'))::date)::text is distinct from v->>'dateInNewZone' then
   failures := failures || format('%s: the instant is not %s in the new zone, so the vector proves nothing', v->>'id', v->>'dateInNewZone');
  end if;
  got := trim_scale(round(private.from_canonical(after_change.weight_kg, 'kg', v->'after'->>'weightUnit'), 6))::text;
  if got is distinct from v->>'weightInNewUnit' then failures := failures || format('%s: weight in new unit %s, expected %s', v->>'id', got, v->>'weightInNewUnit'); end if;
  begin
   insert into public.body_entries (id, owner_id, measured_at, local_date, timezone, weight_kg)
    values (gen_random_uuid(), member, (v->'record'->>'measuredAt')::timestamptz, (v->>'dateInNewZone')::date, v->'record'->>'zone', 80);
   failures := failures || format('%s: a local date that does not match the stored zone was accepted', v->>'id');
  exception when sqlstate '22023' then null;
  end;
  delete from public.body_entries where owner_id = member; delete from public.profiles where id = member; delete from auth.users where id = member;
 end loop;

 if cardinality(failures) > 0 then raise exception 'AC16 fixture failed in SQL: %', array_to_string(failures, '; '); end if;
 select format('%s conversions, %s display conversions, %s local dates, %s day ranges, %s weeks and %s preference changes',
   jsonb_array_length(f->'conversions'), jsonb_array_length(f->'inDisplayUnit'), jsonb_array_length(f->'localDates'),
   jsonb_array_length(f->'dayRanges'), jsonb_array_length(f->'weeks'), jsonb_array_length(f->'preferenceChanges')) into counts;
 raise notice 'ac16: % passed in SQL', counts;
end $$;
rollback;
