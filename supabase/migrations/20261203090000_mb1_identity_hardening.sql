-- MB-1 review fixes to 20261202090100_mb1_identity.sql (appended, so the shared local stack that already applied it
-- converges): explicit grants and no TRUNCATE on the new tables; future notices are not current; the legacy onboarding RPC
-- records only published notice versions; setup and preference checks refuse missing and null values; a link request is
-- bound to the provider subject it was made for; account status for a member whose profile is unreadable; and the local
-- day starts at its first instant when midnight happens twice and is refused when the date never happened locally.

-- 1. Grants: Supabase gives new public tables to the API roles by default. Only reads are granted, and RLS limits them.
revoke all on public.notice_versions, public.consent_events from anon, authenticated;
grant select on public.notice_versions to anon, authenticated;
grant select on public.consent_events to authenticated;
create function private.consent_events_no_truncate() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Consent events are append-only' using errcode = '42501'; end $$;
revoke all on function private.consent_events_no_truncate() from public, anon, authenticated;
create trigger consent_events_no_truncate before truncate on public.consent_events for each statement execute function private.consent_events_no_truncate();
-- The erasure exception ("the profile is already gone") must not depend on what row security lets the caller see.
alter function private.consent_events_append_only() security definer;

-- 2. A notice becomes current when it is published, not when its row is written, and only published notices are listed.
alter policy notice_versions_read on public.notice_versions using (published_at <= now());
create or replace function private.current_notice(p_notice text) returns text language sql stable security definer set search_path = '' as $$
 select version from public.notice_versions where notice = p_notice and published_at <= now() order by published_at desc, version desc limit 1
$$;

-- 3. Activation. The legacy RPC (p_strict false) still accepts the text existing callers send, but only a published
-- version becomes a consent event: an unpublished string is never recorded as an accepted notice.
create or replace function private.activate_member(p_name text, p_dob date, p_timezone text, p_locale text, p_terms text, p_privacy text, p_strict boolean)
returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); result public.profiles;
begin
 if uid is null or not exists (select 1 from auth.users u where id = uid and deleted_at is null and (email_confirmed_at is not null or phone_confirmed_at is not null)
   and (banned_until is null or banned_until < now()) and exists (select 1 from auth.sessions s where s.user_id = u.id and s.id::text = auth.jwt()->>'session_id')) then
  raise exception 'Verified current sign-in required' using errcode = '42501';
 end if;
 if p_timezone is null or not exists (select 1 from pg_timezone_names where name = p_timezone) then raise exception 'Invalid timezone' using errcode = '22023'; end if;
 if p_dob is null or p_dob > (now() at time zone p_timezone)::date - interval '18 years' or p_dob < '1900-01-01' then raise exception 'You must be at least 18' using errcode = '22023'; end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 100 or p_locale is null or p_locale not in ('en', 'hi')
   or coalesce(length(p_terms), 0) not between 1 and 40 or coalesce(length(p_privacy), 0) not between 1 and 40 then
  raise exception 'Invalid profile' using errcode = '22023';
 end if;
 if p_strict and (p_terms is distinct from private.current_notice('terms') or p_privacy is distinct from private.current_notice('privacy')) then
  raise exception 'Accept the current terms and privacy notice' using errcode = '22023';
 end if;
 -- A retry, or a second request racing the first (a double tap), returns the profile instead of failing on its key.
 insert into public.profiles (id, display_name, date_of_birth, timezone, locale, terms_version, privacy_version, onboarding_complete)
  values (uid, btrim(p_name), p_dob, p_timezone, p_locale, p_terms, p_privacy, true) on conflict (id) do nothing returning * into result;
 if result.id is null then
  select * into result from public.profiles where id = uid;
  if result.status <> 'active' then raise exception 'Account unavailable' using errcode = '42501'; end if;
  return result;
 end if;
 insert into public.consent_events (owner_id, purpose, version, decision, source)
  select uid, n.purpose, n.version, 'accepted', 'onboarding' from (values ('terms', p_terms), ('privacy', p_privacy)) as n(purpose, version)
  where exists (select 1 from public.notice_versions v where v.notice = n.purpose and v.version = n.version and v.published_at <= now());
 return result;
end $$;

-- 4. Setup steps: every answer is required unless the step says optional, and null is never an answer.
create or replace function private.save_setup_step(p_step text, p_answers jsonb) returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); steps text[] := array['units', 'experience', 'schedule', 'goal', 'body', 'done']; result public.profiles; at integer; reached integer;
 a jsonb := p_answers; valid boolean;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 select * into result from public.profiles where id = uid for update;
 at := array_position(steps, p_step); reached := array_position(steps, result.setup_step);
 if at is null or p_step = 'done' then raise exception 'Unknown setup step' using errcode = '22023'; end if;
 if at > reached then raise exception 'Finish the earlier setup steps first' using errcode = '22023'; end if;
 if a is null or jsonb_typeof(a) <> 'object' then raise exception 'Invalid setup answers' using errcode = '22023'; end if;
 valid := case p_step
  when 'units' then (select count(*) = 0 from jsonb_object_keys(a) k where k not in ('weightUnit', 'lengthUnit', 'timezone'))
   and jsonb_typeof(a->'weightUnit') = 'string' and a->>'weightUnit' in ('kg', 'lb')
   and jsonb_typeof(a->'lengthUnit') = 'string' and a->>'lengthUnit' in ('cm', 'in')
   and jsonb_typeof(a->'timezone') = 'string' and exists (select 1 from pg_timezone_names where name = a->>'timezone')
  when 'experience' then (select count(*) = 0 from jsonb_object_keys(a) k where k <> 'experience')
   and jsonb_typeof(a->'experience') = 'string' and a->>'experience' in ('new', 'returning', 'experienced')
  when 'schedule' then (select count(*) = 0 from jsonb_object_keys(a) k where k not in ('trainingDays', 'equipment'))
   and jsonb_typeof(a->'trainingDays') = 'number' and a->>'trainingDays' in ('1', '2', '3', '4', '5', '6', '7')
   and jsonb_typeof(a->'equipment') = 'array' and jsonb_array_length(a->'equipment') between 1 and 5
   and (select bool_and(jsonb_typeof(e) = 'string' and e #>> '{}' in ('bodyweight', 'dumbbells', 'barbell', 'machines', 'full_gym'))
          and count(distinct e) = count(*) from jsonb_array_elements(a->'equipment') e)
  when 'goal' then (select count(*) = 0 from jsonb_object_keys(a) k where k <> 'goal')
   and jsonb_typeof(a->'goal') = 'string' and a->>'goal' in ('strength', 'muscle', 'fat_loss', 'fitness', 'consistency')
  when 'body' then (select count(*) = 0 from jsonb_object_keys(a) k where k not in ('heightCm', 'activity'))
   and (not a ? 'heightCm' or (jsonb_typeof(a->'heightCm') = 'number' and (a->>'heightCm')::numeric between 50 and 272))
   and (not a ? 'activity' or (jsonb_typeof(a->'activity') = 'string' and a->>'activity' in ('low', 'moderate', 'high')))
 end;
 if not coalesce(valid, false) then raise exception 'Invalid setup answers' using errcode = '22023'; end if;
 if p_step = 'units' then
  update public.profiles set weight_unit = a->>'weightUnit', length_unit = a->>'lengthUnit', timezone = a->>'timezone' where id = uid;
 elsif p_step = 'schedule' then
  update public.profiles set weekly_goal = (a->>'trainingDays')::integer where id = uid;
 end if;
 update public.profiles set setup_answers = setup_answers || jsonb_build_object(p_step, a),
   setup_step = case when at = reached then steps[at + 1] else setup_step end, updated_at = now()
  where id = uid returning * into result;
 return result;
end $$;

-- 5. Preferences: null is never a value, lists are bounded and unique, and notification choices merge key by key.
create or replace function private.update_preferences(p jsonb) returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); extra jsonb; valid boolean; result public.profiles;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 valid := p is not null and jsonb_typeof(p) = 'object'
  and (select count(*) = 0 from jsonb_each(p) e where e.key not in
    ('locale', 'weightUnit', 'lengthUnit', 'timezone', 'theme', 'restSeconds', 'sound', 'haptics', 'dashboardOrder', 'loggerFields', 'notifications') or jsonb_typeof(e.value) = 'null')
  and (not p ? 'locale' or p->>'locale' in ('en', 'hi')) and (not p ? 'weightUnit' or p->>'weightUnit' in ('kg', 'lb'))
  and (not p ? 'lengthUnit' or p->>'lengthUnit' in ('cm', 'in'))
  and (not p ? 'timezone' or (jsonb_typeof(p->'timezone') = 'string' and exists (select 1 from pg_timezone_names where name = p->>'timezone')))
  and (not p ? 'theme' or p->>'theme' in ('system', 'dark', 'light'))
  and (not p ? 'restSeconds' or (jsonb_typeof(p->'restSeconds') = 'number' and (p->>'restSeconds')::numeric between 0 and 900 and (p->>'restSeconds')::numeric % 1 = 0))
  and (not p ? 'sound' or jsonb_typeof(p->'sound') = 'boolean') and (not p ? 'haptics' or jsonb_typeof(p->'haptics') = 'boolean')
  and (not p ? 'dashboardOrder' or (jsonb_typeof(p->'dashboardOrder') = 'array' and jsonb_array_length(p->'dashboardOrder') <= 20
    and (select coalesce(bool_and(jsonb_typeof(e) = 'string' and e #>> '{}' ~ '^[a-z][a-z_]{0,39}$'), true) and count(distinct e) = count(*) from jsonb_array_elements(p->'dashboardOrder') e)))
  and (not p ? 'loggerFields' or (jsonb_typeof(p->'loggerFields') = 'array' and jsonb_array_length(p->'loggerFields') <= 4
    and (select coalesce(bool_and(jsonb_typeof(e) = 'string' and e #>> '{}' in ('rpe', 'rir', 'notes', 'tempo')), true) and count(distinct e) = count(*) from jsonb_array_elements(p->'loggerFields') e)))
  and (not p ? 'notifications' or (jsonb_typeof(p->'notifications') = 'object'
    and (select count(*) = 0 from jsonb_each(p->'notifications') n where n.key not in ('workoutReminders', 'restTimer', 'gymUpdates') or jsonb_typeof(n.value) <> 'boolean')));
 if not coalesce(valid, false) then raise exception 'Invalid preferences' using errcode = '22023'; end if;
 extra := p - 'locale' - 'weightUnit' - 'lengthUnit' - 'timezone' - 'notifications';
 update public.profiles set locale = coalesce(p->>'locale', locale), weight_unit = coalesce(p->>'weightUnit', weight_unit),
   length_unit = coalesce(p->>'lengthUnit', length_unit), timezone = coalesce(p->>'timezone', timezone),
   preferences = (preferences || extra) || case when p ? 'notifications'
     then jsonb_build_object('notifications', coalesce(preferences->'notifications', '{}'::jsonb) || (p->'notifications')) else '{}'::jsonb end,
   updated_at = now()
  where id = uid returning * into result;
 return result;
end $$;

-- 6. A link request names the provider subject (the provider account's `sub`) the member is linking. Auth's automatic
-- link of any other provider account during the window is still refused, and a request expires after ten minutes.
delete from private.identity_link_intents;
alter table private.identity_link_intents add column subject text not null check (length(subject) between 1 and 255);
drop function public.begin_identity_link_v1(text);
drop function private.begin_identity_link(text);
create function private.begin_identity_link(p_provider text, p_subject text) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare until timestamptz := now() + interval '10 minutes';
begin
 if auth.uid() is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 if p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{1,30}$' or p_provider in ('email', 'phone') then raise exception 'Unknown provider' using errcode = '22023'; end if;
 if p_subject is null or length(p_subject) not between 1 and 255 then raise exception 'Unknown provider account' using errcode = '22023'; end if;
 if exists (select 1 from auth.identities where user_id = auth.uid() and provider = p_provider) then raise exception 'This provider is already linked' using errcode = '23505'; end if;
 delete from private.identity_link_intents where user_id = auth.uid() and expires_at <= now();
 insert into private.identity_link_intents (user_id, provider, subject, expires_at) values (auth.uid(), p_provider, p_subject, until)
  on conflict (user_id, provider) do update set subject = excluded.subject, expires_at = excluded.expires_at;
 return until;
end $$;
revoke all on function private.begin_identity_link(text, text) from public, anon;
grant execute on function private.begin_identity_link(text, text) to authenticated;
create function public.begin_identity_link_v1(p_provider text, p_subject text) returns timestamptz language sql security invoker set search_path = '' as $$
 select private.begin_identity_link(p_provider, p_subject)
$$;
revoke all on function public.begin_identity_link_v1(text, text) from public, anon;
grant execute on function public.begin_identity_link_v1(text, text) to authenticated;

create or replace function private.guard_identity_link() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 -- A brand-new account (Auth inserts its first identity with the user) needs no request; an account with a profile always does.
 if new.provider in ('email', 'phone') or (not exists (select 1 from auth.identities where user_id = new.user_id)
   and not exists (select 1 from public.profiles where id = new.user_id)) then
  return new;
 end if;
 delete from private.identity_link_intents
  where user_id = new.user_id and provider = new.provider and subject = new.provider_id and expires_at > now();
 if not found then
  raise exception 'Automatic account linking is disabled: sign in to the existing account and link this provider in Security settings'
   using errcode = '42501';
 end if;
 return new;
end $$;

-- 7. Account status for the caller on a live session, so a disabled or deletion-pending member (whose profile read now
-- returns no row) is told the account is unavailable instead of being sent back to onboarding.
create function private.account_status() returns text language plpgsql stable security definer set search_path = '' as $$
declare state text;
begin
 if auth.uid() is null or not exists (select 1 from auth.sessions s where s.user_id = auth.uid() and s.id::text = auth.jwt()->>'session_id') then
  raise exception 'Current sign-in required' using errcode = '42501';
 end if;
 select p.status into state from public.profiles p where p.id = auth.uid();
 -- A banned or deleted account is unavailable, whatever its profile row says.
 if exists (select 1 from auth.users u where u.id = auth.uid() and (u.deleted_at is not null or u.banned_until > now())) then
  return 'disabled';
 end if;
 return coalesce(state, 'none');
end $$;
revoke all on function private.account_status() from public, anon;
grant execute on function private.account_status() to authenticated;
create function public.account_status_v1() returns text language sql stable security invoker set search_path = '' as $$ select private.account_status() $$;
revoke all on function public.account_status_v1() from public, anon;
grant execute on function public.account_status_v1() to authenticated;

-- 8. A day whose midnight happens twice (clocks back at 01:00) starts at the first midnight, as TypeScript's localDayRange
-- does. Postgres resolves an ambiguous local time to the later instant, so the bound steps back over the grid of
-- 15-minute offsets to the earliest instant that still has the same local date.
create or replace function private.local_day_bounds(p_date date, p_timezone text) returns tstzrange language plpgsql stable set search_path = '' as $$
declare first_start timestamptz; first_end timestamptz;
begin
 if p_date is null or p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
  raise exception 'Invalid date or time zone' using errcode = '22023';
 end if;
 select min(t) into first_start from pg_catalog.generate_series((p_date::timestamp at time zone p_timezone) - interval '3 hours', p_date::timestamp at time zone p_timezone, interval '15 minutes') t
  where (t at time zone p_timezone)::date = p_date;
 select min(t) into first_end from pg_catalog.generate_series(((p_date + 1)::timestamp at time zone p_timezone) - interval '3 hours', (p_date + 1)::timestamp at time zone p_timezone, interval '15 minutes') t
  where (t at time zone p_timezone)::date = p_date + 1;
 if first_start is null or first_end is null then
  raise exception 'The date % never happened in %', p_date, p_timezone using errcode = '22023';
 end if;
 return pg_catalog.tstzrange(first_start, first_end, '[)');
end $$;
revoke all on function private.local_day_bounds(date, text) from public, anon, authenticated;

-- 9. A display conversion refuses a non-finite value, as to_canonical and TypeScript's fromCanonical do.
create or replace function private.from_canonical(p_value numeric, p_canonical text, p_unit text) returns numeric language plpgsql immutable set search_path = '' as $$
begin
 if private.canonical_unit(p_canonical) is distinct from p_canonical then raise exception '% is not a canonical unit', p_canonical using errcode = '22023'; end if;
 if private.canonical_unit(p_unit) is distinct from p_canonical then raise exception '% is not the same dimension as %', p_unit, p_canonical using errcode = '22023'; end if;
 if p_value is null then return null; end if;
 if p_value in ('Infinity'::numeric, '-Infinity'::numeric, 'NaN'::numeric) then raise exception 'A quantity must be finite' using errcode = '22023'; end if;
 return p_value / private.unit_factor(p_unit);
end $$;
revoke all on function private.from_canonical(numeric, text, text) from public, anon, authenticated;
