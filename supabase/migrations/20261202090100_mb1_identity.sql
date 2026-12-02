-- MB-1 (PRD 5.1-5.3, 22.2; 003 §3.7): versioned notices and append-only consent events, versioned adult activation,
-- resumable personal setup, preferences, the member's session list and revoke, and identity linking without automatic merge.
-- Additive: no existing table, column or grant is removed. complete_onboarding keeps its signature and now also records
-- the acceptances it stores on the profile.

-- 1. Notices. The catalogue is public: a signed-out client shows the current versions before signup.
create table public.notice_versions (
  notice text not null check (notice in ('terms', 'privacy')),
  version text not null check (version ~ '^[a-z0-9][a-z0-9.-]{0,39}$'),
  published_at timestamptz not null default now(),
  primary key (notice, version)
);
alter table public.notice_versions enable row level security;
create policy notice_versions_read on public.notice_versions for select to anon, authenticated using (true);
grant select on public.notice_versions to anon, authenticated;
-- The development notices the app shows today. Real notices are published by a later migration once approved (PRD 22.2).
insert into public.notice_versions (notice, version, published_at) values
 ('terms', 'development-2026-10-17', '2026-10-17T00:00:00Z'), ('privacy', 'development-2026-10-17', '2026-10-17T00:00:00Z');

create function private.current_notice(p_notice text) returns text language sql stable security definer set search_path = '' as $$
 select version from public.notice_versions where notice = p_notice order by published_at desc, version desc limit 1
$$;
revoke all on function private.current_notice(text) from public, anon, authenticated;

-- 2. Consent events: one row per decision, never edited (PRD 22.2; 003 §3.2). A row is deleted only with its account.
create table public.consent_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  purpose text not null check (purpose in ('terms', 'privacy', 'ai_processing', 'marketing', 'location', 'photos', 'challenges')),
  version text not null check (length(version) between 1 and 40),
  decision text not null check (decision in ('accepted', 'declined', 'withdrawn')),
  source text not null check (source in ('onboarding', 'settings')),
  recorded_at timestamptz not null default now()
);
create index consent_events_owner on public.consent_events (owner_id, purpose, recorded_at desc);
alter table public.consent_events enable row level security;
create policy consent_events_read on public.consent_events for select to authenticated using (owner_id = (select auth.uid()) and (select private.member_active()));
grant select on public.consent_events to authenticated;

create function private.consent_events_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
 -- A delete passes only when the owner's profile is already gone, that is inside the account-erasure cascade.
 if tg_op = 'DELETE' and not exists (select 1 from public.profiles where id = old.owner_id) then return old; end if;
 raise exception 'Consent events are append-only' using errcode = '42501';
end $$;
revoke all on function private.consent_events_append_only() from public, anon, authenticated;
create trigger consent_events_append_only before update or delete on public.consent_events for each row execute function private.consent_events_append_only();

-- 3. Personal setup after activation (PRD 5.2). setup_step is the step to show next, so a killed app resumes there.
alter table public.profiles
  add column setup_step text not null default 'units' check (setup_step in ('units', 'experience', 'schedule', 'goal', 'body', 'done')),
  add column setup_answers jsonb not null default '{}'::jsonb check (jsonb_typeof(setup_answers) = 'object'),
  add column preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object');

-- Members activated before personal setup existed have nothing to resume.
update public.profiles set setup_step = 'done';

-- Activation shared by the legacy and the versioned RPC. p_strict requires the current published notice versions.
create function private.activate_member(p_name text, p_dob date, p_timezone text, p_locale text, p_terms text, p_privacy text, p_strict boolean)
returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); result public.profiles;
begin
 if uid is null or not exists (select 1 from auth.users u where id = uid and deleted_at is null and (email_confirmed_at is not null or phone_confirmed_at is not null)
   and (banned_until is null or banned_until < now()) and exists (select 1 from auth.sessions s where s.user_id = u.id and s.id::text = auth.jwt()->>'session_id')) then
  raise exception 'Verified current sign-in required' using errcode = '42501';
 end if;
 if p_timezone is null or not exists (select 1 from pg_timezone_names where name = p_timezone) then raise exception 'Invalid timezone' using errcode = '22023'; end if;
 -- Age uses the member's local date (PRD 5.2): the 18th birthday counts from local midnight in their zone.
 if p_dob is null or p_dob > (now() at time zone p_timezone)::date - interval '18 years' or p_dob < '1900-01-01' then raise exception 'You must be at least 18' using errcode = '22023'; end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 100 or p_locale is null or p_locale not in ('en', 'hi')
   or coalesce(length(p_terms), 0) not between 1 and 40 or coalesce(length(p_privacy), 0) not between 1 and 40 then
  raise exception 'Invalid profile' using errcode = '22023';
 end if;
 if p_strict and (p_terms is distinct from private.current_notice('terms') or p_privacy is distinct from private.current_notice('privacy')) then
  raise exception 'Accept the current terms and privacy notice' using errcode = '22023';
 end if;
 select * into result from public.profiles where id = uid;
 if found then
  if result.status <> 'active' then raise exception 'Account unavailable' using errcode = '42501'; end if;
  return result; -- a retry after a lost response activates nothing twice and records nothing twice
 end if;
 insert into public.profiles (id, display_name, date_of_birth, timezone, locale, terms_version, privacy_version, onboarding_complete)
  values (uid, btrim(p_name), p_dob, p_timezone, p_locale, p_terms, p_privacy, true) returning * into result;
 insert into public.consent_events (owner_id, purpose, version, decision, source)
  values (uid, 'terms', p_terms, 'accepted', 'onboarding'), (uid, 'privacy', p_privacy, 'accepted', 'onboarding');
 return result;
end $$;
revoke all on function private.activate_member(text, date, text, text, text, text, boolean) from public, anon, authenticated;
-- The legacy RPC keeps accepting any non-empty notice text (existing callers pass development strings) but now records it.
-- Same signature, so its grants and the public wrapper are unchanged.
create or replace function private.complete_onboarding(p_name text, p_dob date, p_timezone text, p_locale text, p_terms text, p_privacy text)
returns public.profiles language sql security definer set search_path = '' as $$
 select private.activate_member(p_name, p_dob, p_timezone, p_locale, p_terms, p_privacy, false)
$$;
revoke all on function private.complete_onboarding(text, date, text, text, text, text) from public, anon;
grant execute on function private.complete_onboarding(text, date, text, text, text, text) to authenticated;

create function private.complete_onboarding_v1(p_name text, p_dob date, p_timezone text, p_locale text, p_terms text, p_privacy text)
returns public.profiles language sql security definer set search_path = '' as $$
 select private.activate_member(p_name, p_dob, p_timezone, p_locale, p_terms, p_privacy, true)
$$;
revoke all on function private.complete_onboarding_v1(text, date, text, text, text, text) from public, anon;
grant execute on function private.complete_onboarding_v1(text, date, text, text, text, text) to authenticated;
create function public.complete_onboarding_v1(p_name text, p_dob date, p_timezone text, p_locale text, p_terms text, p_privacy text)
returns public.profiles language sql security invoker set search_path = '' as $$
 select private.complete_onboarding_v1(p_name, p_dob, p_timezone, p_locale, p_terms, p_privacy)
$$;
revoke all on function public.complete_onboarding_v1(text, date, text, text, text, text) from public, anon;
grant execute on function public.complete_onboarding_v1(text, date, text, text, text, text) to authenticated;

-- Saves one setup step and moves setup_step to the next one. Steps may be repeated (a retry after a kill) but never skipped
-- ahead; 'body' is optional and saving it with empty answers is its Skip.
create function private.save_setup_step(p_step text, p_answers jsonb) returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); steps text[] := array['units', 'experience', 'schedule', 'goal', 'body', 'done']; result public.profiles; at integer; reached integer;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 select * into result from public.profiles where id = uid for update;
 at := array_position(steps, p_step); reached := array_position(steps, result.setup_step);
 if at is null or p_step = 'done' then raise exception 'Unknown setup step' using errcode = '22023'; end if;
 if at > reached then raise exception 'Finish the earlier setup steps first' using errcode = '22023'; end if;
 if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'Invalid setup answers' using errcode = '22023'; end if;
 if p_step = 'units' then
  if (select count(*) from jsonb_object_keys(p_answers) k where k not in ('weightUnit', 'lengthUnit', 'timezone')) > 0
    or p_answers->>'weightUnit' not in ('kg', 'lb') or p_answers->>'lengthUnit' not in ('cm', 'in')
    or not exists (select 1 from pg_timezone_names where name = p_answers->>'timezone') then raise exception 'Invalid units or time zone' using errcode = '22023'; end if;
  update public.profiles set weight_unit = p_answers->>'weightUnit', length_unit = p_answers->>'lengthUnit', timezone = p_answers->>'timezone' where id = uid;
 elsif p_step = 'experience' then
  if (select count(*) from jsonb_object_keys(p_answers) k where k <> 'experience') > 0 or p_answers->>'experience' not in ('new', 'returning', 'experienced') then
   raise exception 'Invalid experience' using errcode = '22023'; end if;
 elsif p_step = 'schedule' then
  if (select count(*) from jsonb_object_keys(p_answers) k where k not in ('trainingDays', 'equipment')) > 0 or jsonb_typeof(p_answers->'trainingDays') <> 'number'
    or (p_answers->>'trainingDays')::numeric not in (1, 2, 3, 4, 5, 6, 7) or jsonb_typeof(p_answers->'equipment') <> 'array'
    or jsonb_array_length(p_answers->'equipment') not between 1 and 5
    or exists (select 1 from jsonb_array_elements(p_answers->'equipment') e where jsonb_typeof(e) <> 'string' or e #>> '{}' not in ('bodyweight', 'dumbbells', 'barbell', 'machines', 'full_gym')) then
   raise exception 'Invalid training days or equipment' using errcode = '22023'; end if;
  update public.profiles set weekly_goal = (p_answers->>'trainingDays')::integer where id = uid;
 elsif p_step = 'goal' then
  if (select count(*) from jsonb_object_keys(p_answers) k where k <> 'goal') > 0 or p_answers->>'goal' not in ('strength', 'muscle', 'fat_loss', 'fitness', 'consistency') then
   raise exception 'Invalid goal' using errcode = '22023'; end if;
 elsif p_step = 'body' then
  if (select count(*) from jsonb_object_keys(p_answers) k where k not in ('heightCm', 'activity')) > 0
    or (p_answers ? 'heightCm' and (jsonb_typeof(p_answers->'heightCm') <> 'number' or (p_answers->>'heightCm')::numeric not between 50 and 272))
    or (p_answers ? 'activity' and p_answers->>'activity' not in ('low', 'moderate', 'high')) then
   raise exception 'Invalid body details' using errcode = '22023'; end if;
 end if;
 update public.profiles set setup_answers = setup_answers || jsonb_build_object(p_step, p_answers),
   setup_step = case when at = reached then steps[at + 1] else setup_step end, updated_at = now()
  where id = uid returning * into result;
 return result;
end $$;
revoke all on function private.save_setup_step(text, jsonb) from public, anon;
grant execute on function private.save_setup_step(text, jsonb) to authenticated;
create function public.save_setup_step_v1(p_step text, p_answers jsonb) returns public.profiles language sql security invoker set search_path = '' as $$
 select private.save_setup_step(p_step, p_answers)
$$;
revoke all on function public.save_setup_step_v1(text, jsonb) from public, anon;
grant execute on function public.save_setup_step_v1(text, jsonb) to authenticated;

-- 4. Preferences (PRD 5.3). Language, units and time zone are profile columns; the rest is a validated object. A change
-- never touches stored records: canonical values and historic local dates stay as they are (AC16).
create function private.update_preferences(p jsonb) returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); extra jsonb; result public.profiles;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 if p is null or jsonb_typeof(p) <> 'object' or (select count(*) from jsonb_object_keys(p) k where k not in
   ('locale', 'weightUnit', 'lengthUnit', 'timezone', 'theme', 'restSeconds', 'sound', 'haptics', 'dashboardOrder', 'loggerFields', 'notifications')) > 0
   or (p ? 'locale' and p->>'locale' not in ('en', 'hi')) or (p ? 'weightUnit' and p->>'weightUnit' not in ('kg', 'lb'))
   or (p ? 'lengthUnit' and p->>'lengthUnit' not in ('cm', 'in'))
   or (p ? 'timezone' and not exists (select 1 from pg_timezone_names where name = p->>'timezone'))
   or (p ? 'theme' and p->>'theme' not in ('system', 'dark', 'light'))
   or (p ? 'restSeconds' and (jsonb_typeof(p->'restSeconds') <> 'number' or (p->>'restSeconds')::numeric not between 0 and 900 or (p->>'restSeconds')::numeric % 1 <> 0))
   or (p ? 'sound' and jsonb_typeof(p->'sound') <> 'boolean') or (p ? 'haptics' and jsonb_typeof(p->'haptics') <> 'boolean')
   or (p ? 'dashboardOrder' and (jsonb_typeof(p->'dashboardOrder') <> 'array' or jsonb_array_length(p->'dashboardOrder') > 20
     or exists (select 1 from jsonb_array_elements(p->'dashboardOrder') e where jsonb_typeof(e) <> 'string' or e #>> '{}' !~ '^[a-z][a-z_]{0,39}$')))
   or (p ? 'loggerFields' and (jsonb_typeof(p->'loggerFields') <> 'array' or exists (select 1 from jsonb_array_elements(p->'loggerFields') e
     where jsonb_typeof(e) <> 'string' or e #>> '{}' not in ('rpe', 'rir', 'notes', 'tempo'))))
   or (p ? 'notifications' and (jsonb_typeof(p->'notifications') <> 'object' or exists (select 1 from jsonb_each(p->'notifications') n
     where n.key not in ('workoutReminders', 'restTimer', 'gymUpdates') or jsonb_typeof(n.value) <> 'boolean'))) then
  raise exception 'Invalid preferences' using errcode = '22023';
 end if;
 extra := p - 'locale' - 'weightUnit' - 'lengthUnit' - 'timezone';
 update public.profiles set locale = coalesce(p->>'locale', locale), weight_unit = coalesce(p->>'weightUnit', weight_unit),
   length_unit = coalesce(p->>'lengthUnit', length_unit), timezone = coalesce(p->>'timezone', timezone),
   preferences = preferences || extra, updated_at = now()
  where id = uid returning * into result;
 return result;
end $$;
revoke all on function private.update_preferences(jsonb) from public, anon;
grant execute on function private.update_preferences(jsonb) to authenticated;
create function public.update_preferences_v1(p jsonb) returns public.profiles language sql security invoker set search_path = '' as $$
 select private.update_preferences(p)
$$;
revoke all on function public.update_preferences_v1(jsonb) from public, anon;
grant execute on function public.update_preferences_v1(jsonb) to authenticated;

-- 5. Sessions (PRD 5.1 security settings). The member lists their own sessions and revokes one; the deleted session's
-- access token then fails its next request, because member_active() requires the JWT's session to exist.
create function private.my_sessions() returns table (id uuid, created_at timestamptz, refreshed_at timestamptz, user_agent text, current boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
 if auth.uid() is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 return query select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'UTC', s.updated_at), s.user_agent, s.id::text = auth.jwt()->>'session_id'
  from auth.sessions s where s.user_id = auth.uid() order by s.created_at desc;
end $$;
revoke all on function private.my_sessions() from public, anon;
grant execute on function private.my_sessions() to authenticated;
create function public.my_sessions_v1() returns table (id uuid, created_at timestamptz, refreshed_at timestamptz, user_agent text, current boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.my_sessions() $$;
revoke all on function public.my_sessions_v1() from public, anon;
grant execute on function public.my_sessions_v1() to authenticated;

create function private.revoke_session(p_session uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 delete from auth.sessions where id = p_session and user_id = auth.uid();
 if not found then raise exception 'Session not found' using errcode = 'PT404'; end if;
 return true;
end $$;
revoke all on function private.revoke_session(uuid) from public, anon;
grant execute on function private.revoke_session(uuid) to authenticated;
create function public.revoke_session_v1(p_session uuid) returns boolean language sql security invoker set search_path = '' as $$
 select private.revoke_session(p_session)
$$;
revoke all on function public.revoke_session_v1(uuid) from public, anon;
grant execute on function public.revoke_session_v1(uuid) to authenticated;

-- 6. Identity linking without automatic merge (PRD 5.1). Supabase Auth links a provider identity to an existing account
-- whose email matches. A new provider identity on an account that already has one is accepted only when that account,
-- on a live session, asked to link that provider in the last ten minutes. Email and phone identities are not provider
-- logins: Auth adds them only after verifying the address or number on the account itself.
create table private.identity_link_intents (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{1,30}$' and provider not in ('email', 'phone')),
  expires_at timestamptz not null,
  primary key (user_id, provider)
);
revoke all on private.identity_link_intents from public, anon, authenticated;

create function private.begin_identity_link(p_provider text) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare until timestamptz := now() + interval '10 minutes';
begin
 -- member_active() needs an active adult profile, a verified address and this live session: under-18s cannot link (PRD 5.2).
 if auth.uid() is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 if p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{1,30}$' or p_provider in ('email', 'phone') then raise exception 'Unknown provider' using errcode = '22023'; end if;
 if exists (select 1 from auth.identities where user_id = auth.uid() and provider = p_provider) then raise exception 'This provider is already linked' using errcode = '23505'; end if;
 insert into private.identity_link_intents (user_id, provider, expires_at) values (auth.uid(), p_provider, until)
  on conflict (user_id, provider) do update set expires_at = excluded.expires_at;
 return until;
end $$;
revoke all on function private.begin_identity_link(text) from public, anon;
grant execute on function private.begin_identity_link(text) to authenticated;
create function public.begin_identity_link_v1(p_provider text) returns timestamptz language sql security invoker set search_path = '' as $$
 select private.begin_identity_link(p_provider)
$$;
revoke all on function public.begin_identity_link_v1(text) from public, anon;
grant execute on function public.begin_identity_link_v1(text) to authenticated;

create function private.guard_identity_link() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.provider in ('email', 'phone') or not exists (select 1 from auth.identities where user_id = new.user_id) then return new; end if;
 delete from private.identity_link_intents where user_id = new.user_id and provider = new.provider and expires_at > now();
 if not found then
  raise exception 'Automatic account linking is disabled: sign in to the existing account and link this provider in Security settings'
   using errcode = '42501';
 end if;
 return new;
end $$;
revoke all on function private.guard_identity_link() from public, anon, authenticated;
create trigger guard_identity_link before insert on auth.identities for each row execute function private.guard_identity_link();
