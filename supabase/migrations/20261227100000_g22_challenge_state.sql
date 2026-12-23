-- G22.api part 1: the state and the pure rules of optional gym challenges, private ordinary streaks and referrals (PRD 17; AC25, AC39).
--   private.gym_challenges              attendance-only challenges: a fixed title code, local start and end-exclusive dates, a visit target
--   private.gym_challenge_events        the opt-in history (append-only): joined or left, with the notice version of each opt-in
--   private.gym_challenge_aliases       the safe alias a member chose for one challenge; removed on opt-out and unlink
--   private.gym_streak_tokens           the one streak freeze of a calendar month
--   private.gym_streak_prefs            whether a member hides their own streak
--   private.gym_referral_codes          a member's referral code
--   private.gym_referrals               who referred which register row (never a phone or a name)
--   private.gym_referral_corrections    owner-reviewed corrections (append-only)
--   private.gym_member_commands         replay store of member commands, kept out of the staff-readable command log
-- Privacy decisions (H1): no table here holds staff-typed text. A challenge title is one of a fixed set of codes the app translates; a
-- referral points at the register row the desk already made, so no phone or name is collected again; the only free text is the alias a
-- member types about themselves, limited to letters. No signed-in role can read any of these tables; the routes in the next migration
-- are the only way in. Nothing here reads a table that holds a member's training, nutrition, body or goal data.

-- 1. The pure rules. Each is tested against a fixture file that the TypeScript reference in packages/domain is tested against as well.
-- Spaces only: a tab or a line break is not tidied away, so the character rules below refuse it.
create function private.challenge_tidy(p text) returns text language sql immutable set search_path='' as $$
 select regexp_replace(btrim(coalesce(p,''),' '),' +',' ','g')
$$;
-- A safe alias: 2 to 24 letters (Latin or Devanagari, with its vowel signs), spaces, apostrophes and hyphens, starting with a letter. No
-- digit, no "@" and no dot, so it cannot carry a phone number or an address.
create function private.challenge_alias_valid(p text) returns boolean language sql immutable set search_path='' as $$
 select p is not null and p ~ '^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0900-\u0963][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0900-\u0963 ''-]{1,23}$'
$$;
-- The name on a board: the alias, or else first name and last initial of the member's OWN account name (never the register name, which
-- staff type). Only those two parts are shown, and each must be letters of the alias's scripts (a first name may end in a dot, as an
-- initial does): a number in any script, an address, a link, a control or an unusual space shows as "Member".
create function private.challenge_display_name(p_name text,p_alias text) returns text language plpgsql immutable set search_path='' as $$
declare a text:=private.challenge_tidy(p_alias);parts text[]:=string_to_array(private.challenge_tidy(p_name),' ');initial text;
begin
 if private.challenge_alias_valid(a) then return a; end if;
 if coalesce(parts[1],'') !~ '^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0900-\u0963][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0900-\u0963''-]{0,29}\.?$' then return 'Member'; end if;
 if cardinality(parts)=1 then return parts[1]; end if;
 initial:=left(parts[cardinality(parts)],1);
 if initial !~ '^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0904-\u0939\u0958-\u0961]$' then return 'Member'; end if;
 return parts[1]||' '||initial||'.';
end $$;
-- The tie rule (PRD 17): counted visits descending, then the time the count was reached ascending, then the stable id.
create function private.challenge_ranked(p_entries jsonb) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(x.e||jsonb_build_object('rank',x.n) order by x.n),'[]'::jsonb) from (
  select e,row_number() over (order by (e->>'count')::integer desc,(e->>'reachedAt')::timestamptz asc nulls last,e->>'id') as n from jsonb_array_elements(p_entries) e
 ) x
$$;
-- The ordinary streak over closed weeks, newest first: a week with three eligible dates counts, a frozen week keeps the run and adds
-- nothing, any other week ends it.
create function private.streak_length(p_days integer[],p_frozen boolean[]) returns integer language plpgsql immutable set search_path='' as $$
declare n integer:=0;
begin
 for i in 1..coalesce(array_length(p_days,1),0) loop
  if p_days[i]>=3 then n:=n+1;
  elsif not coalesce(p_frozen[i],false) then exit;
  end if;
 end loop;
 return n;
end $$;
-- The calendar month a week's freeze token belongs to: the month of the Sunday on which the week closes.
create function private.streak_token_month(p_week date) returns date language sql immutable set search_path='' as $$
 select date_trunc('month',(p_week+6)::timestamp)::date
$$;
revoke all on function private.challenge_tidy(text),private.challenge_alias_valid(text),private.challenge_display_name(text,text),private.challenge_ranked(jsonb),private.streak_length(integer[],boolean[]),private.streak_token_month(date) from public,anon,authenticated;

-- 2. Challenges. Dates, target and title are fixed when it is created; the only change is closing it, once.
create table private.gym_challenges (
 id uuid primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 title text not null check(title in ('monthly','consistency','new_year','summer','monsoon','festive','winter','anniversary')),
 starts_on date not null,
 ends_on date not null,
 target integer not null check(target>=1),
 created_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 closed_at timestamptz,
 closed_by uuid references private.actors(id) on delete restrict,
 check(ends_on>starts_on and ends_on-starts_on<=92),
 check((closed_at is null)=(closed_by is null))
);
create index gym_challenges_gym on private.gym_challenges(gym_id,starts_on desc);
alter table private.gym_challenges enable row level security;
revoke all on private.gym_challenges from public,anon,authenticated;
create function private.guard_gym_challenges() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') or not exists(select 1 from public.gyms g where g.id=old.gym_id) then return old; end if;
  raise exception 'Challenges are not deleted' using errcode='42501';
 end if;
 if (to_jsonb(new)-'closed_at'-'closed_by')<>(to_jsonb(old)-'closed_at'-'closed_by') then
  raise exception 'A challenge''s dates and target do not change' using errcode='42501';
 end if;
 if old.closed_at is not null then raise exception 'A closed challenge stays closed' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function private.guard_gym_challenges() from public,anon,authenticated;
create trigger gym_challenges_guard before update or delete on private.gym_challenges for each row execute function private.guard_gym_challenges();
create trigger gym_challenges_no_truncate before truncate on private.gym_challenges for each statement execute function private.guard_g19_append_only();

-- 3. Opt-in history. The order of events is the order they were written (seq); created_at is the opt-in instant a visit must follow.
create table private.gym_challenge_events (
 seq bigint generated always as identity primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 challenge_id uuid not null references private.gym_challenges(id) on delete cascade,
 member_id uuid not null,
 kind text not null check(kind in ('joined','left')),
 reason text check(reason is null or reason in ('member','unlinked')),
 notice_version text check(notice_version is null or length(notice_version) between 1 and 40),
 actor_id uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 check((kind='joined')=(notice_version is not null)),
 check((kind='left')=(reason is not null))
);
create index gym_challenge_events_member on private.gym_challenge_events(challenge_id,member_id,seq desc);
create index gym_challenge_events_gym_member on private.gym_challenge_events(gym_id,member_id);
alter table private.gym_challenge_events enable row level security;
revoke all on private.gym_challenge_events from public,anon,authenticated;
create trigger gym_challenge_events_append_only before update or delete on private.gym_challenge_events for each row execute function private.guard_g19_append_only();
create trigger gym_challenge_events_no_truncate before truncate on private.gym_challenge_events for each statement execute function private.guard_g19_append_only();

create table private.gym_challenge_aliases (
 challenge_id uuid not null references private.gym_challenges(id) on delete cascade,
 member_id uuid not null,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 alias text not null check(private.challenge_alias_valid(alias)),
 primary key(challenge_id,member_id)
);
create index gym_challenge_aliases_member on private.gym_challenge_aliases(gym_id,member_id);
alter table private.gym_challenge_aliases enable row level security;
revoke all on private.gym_challenge_aliases from public,anon,authenticated;

-- 4. Streak freezes and the display choice. One token in a calendar month is a unique index, not only a check in a function.
create table private.gym_streak_tokens (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 week_start date not null check(extract(isodow from week_start)=1),
 token_month date not null,
 created_at timestamptz not null default now(),
 primary key(gym_id,member_id,week_start),
 constraint gym_streak_tokens_month unique(gym_id,member_id,token_month),
 check(token_month=private.streak_token_month(week_start))
);
alter table private.gym_streak_tokens enable row level security;
revoke all on private.gym_streak_tokens from public,anon,authenticated;

create table private.gym_streak_prefs (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 hidden boolean not null,
 updated_at timestamptz not null default now(),
 primary key(gym_id,member_id)
);
alter table private.gym_streak_prefs enable row level security;
revoke all on private.gym_streak_prefs from public,anon,authenticated;

-- 5. Referrals.
create table private.gym_referral_codes (
 code text primary key check(code ~ '^[A-HJ-NP-Z2-9]{10}$'),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 revoked_reason text check(revoked_reason in ('member','unlinked','archived')),
 check((revoked_at is null)=(revoked_reason is null))
);
create unique index gym_referral_codes_one_live on private.gym_referral_codes(gym_id,member_id) where revoked_at is null;
alter table private.gym_referral_codes enable row level security;
revoke all on private.gym_referral_codes from public,anon,authenticated;

create table private.gym_referrals (
 id uuid primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 referrer_member_id uuid not null,
 code text not null references private.gym_referral_codes(code) on delete cascade,
 member_id uuid not null,
 recorded_by uuid not null references private.actors(id) on delete restrict,
 recorded_at timestamptz not null default now(),
 voided_at timestamptz,
 check(member_id<>referrer_member_id)
);
-- One person is attributed to at most one referrer at a time: the earliest confirmed code wins.
create unique index gym_referrals_one_live on private.gym_referrals(gym_id,member_id) where voided_at is null;
create index gym_referrals_referrer on private.gym_referrals(gym_id,referrer_member_id);
alter table private.gym_referrals enable row level security;
revoke all on private.gym_referrals from public,anon,authenticated;

-- A code changes only by being revoked, and an attribution only by being voided, once each.
create function private.guard_gym_referral_rows() returns trigger language plpgsql security definer set search_path='' as $$
declare column_name text:=tg_argv[0];
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') or not exists(select 1 from public.gyms g where g.id=old.gym_id) then return old; end if;
  raise exception 'Referral rows are not deleted' using errcode='42501';
 end if;
 if (to_jsonb(old)->>column_name) is not null or (to_jsonb(new)->>column_name) is null
  or (to_jsonb(new)-column_name-'revoked_reason')<>(to_jsonb(old)-column_name-'revoked_reason') then
  raise exception 'A referral row changes only by ending it, once' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.guard_gym_referral_rows() from public,anon,authenticated;
create trigger gym_referral_codes_guard before update or delete on private.gym_referral_codes for each row execute function private.guard_gym_referral_rows('revoked_at');
create trigger gym_referral_codes_no_truncate before truncate on private.gym_referral_codes for each statement execute function private.guard_g19_append_only();
create trigger gym_referrals_guard before update or delete on private.gym_referrals for each row execute function private.guard_gym_referral_rows('voided_at');
create trigger gym_referrals_no_truncate before truncate on private.gym_referrals for each statement execute function private.guard_g19_append_only();

create table private.gym_referral_corrections (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 referral_id uuid not null references private.gym_referrals(id) on delete cascade,
 replacement_id uuid,
 action text not null check(action in ('void','reassign')),
 reason text not null check(reason in ('wrong_code','duplicate','self_referral','not_authorised','entered_in_error')),
 operation_id uuid not null,
 created_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 check((action='reassign')=(replacement_id is not null))
);
alter table private.gym_referral_corrections enable row level security;
revoke all on private.gym_referral_corrections from public,anon,authenticated;
create trigger gym_referral_corrections_append_only before update or delete on private.gym_referral_corrections for each row execute function private.guard_g19_append_only();
create trigger gym_referral_corrections_no_truncate before truncate on private.gym_referral_corrections for each statement execute function private.guard_g19_append_only();

-- 6. Member command replays. public.gym_commands is read by owners and managers, and a member's streak choices are private to them.
create table private.gym_member_commands (
 id uuid primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 actor_id uuid not null references private.actors(id) on delete restrict,
 kind text not null,
 input_hash text not null,
 result jsonb not null,
 created_at timestamptz not null default now()
);
alter table private.gym_member_commands enable row level security;
revoke all on private.gym_member_commands from public,anon,authenticated;

-- 7. Registered for export and erasure (MB-7): gym records keyed by the register row; no name, number or health field. The alias, the only
-- text a member typed, is deleted by the unlink trigger below, which account erasure fires.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('gym_challenges','private.gym_challenges',null,'exclude','keep',null,null,'{}','Gym attendance challenges: a fixed title code, dates, a visit target and actor keys. No member data.'),
 ('gym_challenge_events','private.gym_challenge_events',null,'exclude','keep',null,null,'{}','Append-only challenge opt-in and opt-out history: register row and challenge keys, a fixed reason, the notice version and an actor key.'),
 ('gym_challenge_aliases','private.gym_challenge_aliases',null,'exclude','keep',null,null,'{}','A letters-only alias a member chose for a challenge. Deleted on opt-out and on unlink, including account erasure.'),
 ('gym_streak_tokens','private.gym_streak_tokens',null,'exclude','keep',null,null,'{}','The one streak freeze of a month: register row key and week dates.'),
 ('gym_streak_prefs','private.gym_streak_prefs',null,'exclude','keep',null,null,'{}','Whether a member hides their own streak: register row key and a yes-or-no.'),
 ('gym_referral_codes','private.gym_referral_codes',null,'exclude','keep',null,null,'{}','Referral codes: a random code, a register row key and when it ended.'),
 ('gym_referrals','private.gym_referrals',null,'exclude','keep',null,null,'{}','Referral attributions: two register row keys, the code, times and an actor key. No phone or name.'),
 ('gym_referral_corrections','private.gym_referral_corrections',null,'exclude','keep',null,null,'{}','Append-only owner corrections of a referral: keys, a fixed reason code and an actor key.'),
 ('gym_member_commands','private.gym_member_commands',null,'exclude','keep',null,null,'{}','Replay store of member commands: ids, dates, fixed codes and a referral code. The alias chosen at opt-in is not kept here.');

-- 8. The gym relationship ends things (PRD 17): unlinking (and account erasure, which unlinks) ends every opt-in, removes the aliases and
-- revokes the code; archiving a register row revokes the code. It never raises and asks for no row lock of its own beyond what its
-- writes need: it runs inside unlink and erasure, which already hold the register row.
create function private.gym_challenge_member_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare system constant uuid:='00000000-0000-4000-8000-00000000a001';
begin
 if old.linked_user_id is not null and new.linked_user_id is distinct from old.linked_user_id then
  insert into private.gym_challenge_events(gym_id,challenge_id,member_id,kind,reason,actor_id)
   select last.gym_id,last.challenge_id,last.member_id,'left','unlinked',system from (
    select distinct on (e.challenge_id) e.gym_id,e.challenge_id,e.member_id,e.kind from private.gym_challenge_events e where e.gym_id=new.gym_id and e.member_id=new.id order by e.challenge_id,e.seq desc
   ) last where last.kind='joined';
  delete from private.gym_challenge_aliases where gym_id=new.gym_id and member_id=new.id;
  update private.gym_referral_codes set revoked_at=now(),revoked_reason='unlinked' where gym_id=new.gym_id and member_id=new.id and revoked_at is null;
 end if;
 if new.archived and not old.archived then
  update private.gym_referral_codes set revoked_at=now(),revoked_reason='archived' where gym_id=new.gym_id and member_id=new.id and revoked_at is null;
 end if;
 return new;
end $$;
revoke all on function private.gym_challenge_member_changed() from public,anon,authenticated;
create trigger gym_members_challenge_changes after update of linked_user_id,archived on public.gym_members for each row execute function private.gym_challenge_member_changed();
