-- MB-1 standing guard checks in SQL (boxes 2 and 4; 20261203090000_mb1_identity_hardening.sql). They cover what the HTTP
-- suites cannot reach without changing shared state: table grants and TRUNCATE, notice versions published in the future,
-- the identity-link guard for accounts made outside Auth, account status after a ban, and the server's refusals for dates
-- and units. Everything runs in one transaction that is always rolled back, so it creates and changes nothing; the fake
-- accounts never exist outside it. Run it with psql -X -v ON_ERROR_STOP=1 -f scripts/backend/sql/identity-guards.sql.
\set ON_ERROR_STOP on
begin;
set local search_path = '';
-- A guard that hangs fails the run instead of holding a backend on the shared stack.
set local statement_timeout = '60s';

do $$
declare
 failures text[] := '{}'; checks integer := 0; grantee text; privilege text; tbl text;
 adult uuid := '00000000-0000-4000-8000-0000000d1601'; legacy uuid := '00000000-0000-4000-8000-0000000d1602';
 outsider uuid := '00000000-0000-4000-8000-0000000d1603'; fresh uuid := '00000000-0000-4000-8000-0000000d1604';
 terms text := private.current_notice('terms'); privacy text := private.current_notice('privacy');
 sid uuid; state text; got integer;
begin
 -- 1. Grants: the API roles only read notices (and members their consent events); nobody writes or truncates them directly.
 foreach tbl in array array['public.notice_versions', 'public.consent_events'] loop
  foreach grantee in array array['anon', 'authenticated'] loop
   foreach privilege in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    checks := checks + 1;
    if has_table_privilege(grantee, tbl, privilege) then failures := failures || format('%s has %s on %s', grantee, privilege, tbl); end if;
   end loop;
  end loop;
 end loop;
 checks := checks + 1;
 if has_table_privilege('anon', 'public.consent_events', 'SELECT') then failures := failures || 'anon can read consent events'::text; end if;

 -- 2. TRUNCATE is refused even for the table owner's session. Checked in the catalog, not by truncating: this file also runs
 -- on the shared stack, and a TRUNCATE attempt would lock every member's consent events while it waits.
 checks := checks + 1;
 if not exists (select 1 from pg_catalog.pg_trigger t where t.tgrelid = 'public.consent_events'::regclass and t.tgname = 'consent_events_no_truncate'
   and t.tgenabled <> 'D' and (t.tgtype & 32) <> 0 and t.tgfoid = 'private.consent_events_no_truncate()'::regprocedure) then
  failures := failures || 'consent events were truncated: no enabled TRUNCATE guard trigger'::text;
 end if;

 -- 3. A notice published in the future is neither listed nor current, strict activation refuses it, and the legacy RPC
 -- records no consent event for it.
 insert into public.notice_versions (notice, version, published_at) values ('terms', 'guard-future', now() + interval '1 day');
 checks := checks + 1;
 if private.current_notice('terms') is distinct from terms then failures := failures || 'a future terms version became current'::text; end if;
 insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at) values
  (adult, 'authenticated', 'authenticated', 'mb1-guard-adult@example.invalid', now(), now(), now()),
  (legacy, 'authenticated', 'authenticated', 'mb1-guard-legacy@example.invalid', now(), now(), now());
 sid := gen_random_uuid();
 insert into auth.sessions (id, user_id, created_at, updated_at) values (sid, adult, now(), now());
 perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', adult, 'role', 'authenticated', 'session_id', sid)::text, true);
 checks := checks + 1;
 begin
  perform private.activate_member('Guard', '1990-05-01', 'Asia/Kolkata', 'en', 'guard-future', privacy, true);
  failures := failures || 'strict activation accepted a terms version published in the future'::text;
 exception when sqlstate '22023' then null;
 end;
 checks := checks + 1;
 begin
  perform private.activate_member('Guard', '1990-05-01', 'Asia/Kolkata', 'en', terms, privacy, true);
 exception when others then failures := failures || format('strict activation with the current notices failed: %s', sqlerrm);
 end;
 select count(*) into got from public.consent_events where owner_id = adult;
 if got <> 2 then failures := failures || format('strict activation with the current notices recorded %s consent events, expected 2', got); end if;
 checks := checks + 1;
 begin
  perform private.activate_member('Guard', '1990-05-01', 'Asia/Kolkata', 'en', terms, privacy, true);
 exception when others then failures := failures || format('a repeated activation failed: %s', sqlerrm);
 end;
 select count(*) into got from public.consent_events where owner_id = adult;
 if got <> 2 then failures := failures || format('a repeated activation changed the consent events to %s', got); end if;

 sid := gen_random_uuid();
 insert into auth.sessions (id, user_id, created_at, updated_at) values (sid, legacy, now(), now());
 perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', legacy, 'role', 'authenticated', 'session_id', sid)::text, true);
 checks := checks + 1;
 perform private.activate_member('Guard', '1990-05-01', 'Asia/Kolkata', 'en', 'guard-future', privacy, false);
 select count(*) into got from public.consent_events where owner_id = legacy and purpose = 'terms';
 if got <> 0 then failures := failures || 'the legacy RPC recorded a consent event for a terms version published in the future'::text; end if;

 -- 4. Account status: a banned account is disabled even though its profile still says active.
 checks := checks + 1;
 update auth.users set banned_until = now() + interval '1 hour' where id = legacy;
 begin state := private.account_status(); exception when others then state := sqlerrm; end;
 if state is distinct from 'disabled' then failures := failures || format('a banned account has status %s, expected disabled', state); end if;
 perform pg_catalog.set_config('request.jwt.claims', '', true);

 -- 5. The identity-link guard: an account with a profile needs a link request even when it has no identity yet (accounts
 -- made by SQL or an import have none); a brand-new account without a profile does not.
 insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at) values
  (outsider, 'authenticated', 'authenticated', 'mb1-guard-outsider@example.invalid', now(), now(), now()),
  (fresh, 'authenticated', 'authenticated', 'mb1-guard-fresh@example.invalid', now(), now(), now());
 insert into public.profiles (id, display_name, date_of_birth, timezone, weight_unit, length_unit, terms_version, privacy_version, onboarding_complete)
  values (outsider, 'Guard outsider', '1990-01-01', 'Asia/Kolkata', 'kg', 'cm', terms, privacy, true);
 checks := checks + 1;
 begin
  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
   values ('guard-sub-1', outsider, '{"sub":"guard-sub-1"}', 'google', now(), now());
  failures := failures || 'a provider identity was added to an activated account without a link request'::text;
 exception when sqlstate '42501' then null;
 end;
 checks := checks + 1;
 insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  values ('guard-sub-2', fresh, '{"sub":"guard-sub-2"}', 'google', now(), now());

 -- 6. Erasure: deleting an account removes its consent events through the cascade, while a direct delete is refused.
 checks := checks + 1;
 begin
  delete from public.consent_events where owner_id = adult;
  failures := failures || 'a consent event was deleted while its account exists'::text;
 exception when sqlstate '42501' then null;
 end;
 checks := checks + 1;
 delete from auth.users where id = adult;
 if exists (select 1 from public.consent_events where owner_id = adult) then failures := failures || 'erasing the account left its consent events'::text; end if;

 -- 7. Dates and units the server refuses (AC16): an unknown unit, a non-finite value, a conversion across dimensions, a
 -- local date that never happened (Samoa skipped 30 December 2011) and an unknown zone.
 checks := checks + 5;
 begin perform private.to_canonical(1, 'stone'); failures := failures || 'to_canonical accepted an unknown unit'::text; exception when sqlstate '22023' then null; end;
 begin perform private.from_canonical('Infinity'::numeric, 'kg', 'lb'); failures := failures || 'from_canonical accepted Infinity'::text; exception when sqlstate '22023' then null; end;
 begin perform private.from_canonical(1, 'kg', 'cm'); failures := failures || 'from_canonical converted kg to cm'::text; exception when sqlstate '22023' then null; end;
 begin perform private.local_day_bounds('2011-12-30', 'Pacific/Apia'); failures := failures || 'local_day_bounds gave bounds for a date Samoa skipped'::text; exception when sqlstate '22023' then null; end;
 begin perform private.local_day_bounds('2026-10-12', 'Mars/Phobos'); failures := failures || 'local_day_bounds accepted an unknown zone'::text; exception when sqlstate '22023' then null; end;
 -- Only 1900-01-01..9999-12-30 is given (TS localDayRange refuses the same): an infinite date would never end the search.
 begin perform private.local_day_bounds('1899-12-31', 'UTC'); failures := failures || 'local_day_bounds accepted a date before 1900'::text; exception when sqlstate '22023' then null; end;
 begin perform private.local_day_bounds('9999-12-31', 'UTC'); failures := failures || 'local_day_bounds accepted a date after 9999-12-30'::text; exception when sqlstate '22023' then null; end;
 begin perform private.local_day_bounds('5874897-12-31', 'UTC'); failures := failures || 'local_day_bounds accepted a date beyond timestamps'::text;
 exception when sqlstate '22023' then null; when others then failures := failures || format('local_day_bounds raised %s, not 22023, for a date beyond timestamps', sqlstate); end;
 if private.local_day_bounds('1900-01-01', 'UTC') <> tstzrange('1900-01-01 00:00+00', '1900-01-02 00:00+00', '[)') then
  failures := failures || 'local_day_bounds refused or moved 1900-01-01'::text;
 end if;
 checks := checks + 6;
 -- Last, because before the range check these never returned (the transaction's statement_timeout ends that run), so
 -- earlier failures are reported first.
 if cardinality(failures) > 0 then raise exception 'MB-1 identity guards failed in SQL: %', array_to_string(failures, '; '); end if;
 begin perform private.local_day_bounds('infinity', 'UTC'); failures := failures || 'local_day_bounds accepted infinity'::text; exception when sqlstate '22023' then null; end;
 begin perform private.local_day_bounds('-infinity', 'UTC'); failures := failures || 'local_day_bounds accepted -infinity'::text; exception when sqlstate '22023' then null; end;

 if cardinality(failures) > 0 then raise exception 'MB-1 identity guards failed in SQL: %', array_to_string(failures, '; '); end if;
 raise notice 'identity guards: % checks passed in SQL', checks;
end $$;

-- 8. What the anonymous role sees of the notices: published versions only (run as anon, still inside the transaction).
insert into public.notice_versions (notice, version, published_at) values ('privacy', 'guard-future-listed', now() + interval '1 day');
set local role anon;
do $$
begin
 if exists (select 1 from public.notice_versions where version = 'guard-future-listed') then
  raise exception 'MB-1 identity guards failed in SQL: anon lists a notice version published in the future';
 end if;
 if not exists (select 1 from public.notice_versions) then raise exception 'MB-1 identity guards failed in SQL: anon lists no notice versions'; end if;
 raise notice 'identity guards: anon lists only published notice versions';
end $$;
reset role;
rollback;
