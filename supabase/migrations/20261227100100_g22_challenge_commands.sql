-- G22.api part 2: the challenge, streak and referral routes (PRD 17; AC25, AC39).
--   gym_challenge_command_v1     challenge.create, challenge.close                                    owner, manager
--   gym_challenge_member_v1      challenge.join, challenge.leave, streak.freeze, streak.display,
--                                referral.code, referral.code.revoke                                  the linked member, for themselves
--   gym_referral_command_v1      referral.record (owner, manager, front desk), referral.correct (owner, manager)
--   gym_challenges_v1            challenges with their totals and the caller's own opt-in             owner, manager, linked member
--   gym_challenge_standings_v1   standings                                                            owner, manager, linked member
--   gym_my_streak_v1             the caller's own private streak                                      the linked member
--   gym_my_referrals_v1          the caller's code and counts                                         the linked member
--   gym_referrals_v1             attributions                                                         owner, manager
-- Standings are computed when read, from the counting visit of each day and its latest eligibility version (G19.api), so a correction or an
-- opt-out shows at once. The core functions take the clock as a parameter; no signed-in role can call them.

-- 1. Helpers.
-- Adult now, by the register's age status AND the linked account's own date of birth. The day is the gym's: an account's time zone is a
-- value its owner can write, and it must never decide, or break, another person's read.
create function private.challenge_adult(p_gym uuid,p_member uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.gym_members m join public.gyms g on g.id=m.gym_id left join public.profiles p on p.id=m.linked_user_id
  where m.gym_id=p_gym and m.id=p_member and m.age_status='adult'
   and (p.date_of_birth is null or p.date_of_birth<=((now() at time zone g.timezone)::date-interval '18 years')::date))
$$;
create function private.gym_has_term(p_gym uuid,p_member uuid,p_date date) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.gym_memberships x where x.gym_id=p_gym and x.member_id=p_member and x.ends_on>p_date and (x.cancelled_on is null or x.cancelled_on>p_date))
$$;
-- When a challenge stopped being open: an early close, or the start of its end date in the gym's zone. Null while it is open.
create function private.challenge_closed_at(p_closed timestamptz,p_ends date,p_tz text,p_now timestamptz) returns timestamptz language sql stable set search_path='' as $$
 select case when least(p_closed,(p_ends::timestamp at time zone p_tz))<=p_now then least(p_closed,(p_ends::timestamp at time zone p_tz)) end
$$;
create function private.challenge_json(c private.gym_challenges,p_tz text,p_now timestamptz) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',c.id,'title',c.title,'startsOn',c.starts_on,'endsOn',c.ends_on,'target',c.target,
  'status',case when private.challenge_closed_at(c.closed_at,c.ends_on,p_tz,p_now) is null then 'active' else 'closed' end,
  'closedAt',private.challenge_closed_at(c.closed_at,c.ends_on,p_tz,p_now))
$$;
-- The challenge-counted days of one member (PRD 17): a date inside the challenge counts once when any visit of that date is
-- participation-eligible by its latest version, happened after the opt-in and happened before an early close. The first such visit is the
-- time the day was earned, so a later scan or staff mark of the same date changes nothing.
create function private.challenge_counted_days(c private.gym_challenges,p_member uuid,p_since timestamptz) returns table(local_date date,occurred_at timestamptz) language sql stable security definer set search_path='' as $$
 select v.local_date,min(v.occurred_at) from public.gym_visits v
  join private.gym_visit_eligibility e on e.visit_id=v.id and e.version=(select max(z.version) from private.gym_visit_eligibility z where z.visit_id=v.id)
  where v.gym_id=c.gym_id and v.member_id=p_member and v.local_date>=c.starts_on and v.local_date<c.ends_on
   and v.occurred_at>p_since and (c.closed_at is null or v.occurred_at<c.closed_at) and e.eligible
  group by v.local_date
$$;
-- The participation-eligible dates of a member between two dates: a date counts when any of its visits is eligible now.
create function private.participation_days(p_gym uuid,p_member uuid,p_from date,p_to date) returns integer language sql stable security definer set search_path='' as $$
 select count(distinct v.local_date)::integer from public.gym_visits v
  join private.gym_visit_eligibility e on e.visit_id=v.id and e.version=(select max(z.version) from private.gym_visit_eligibility z where z.visit_id=v.id)
  where v.gym_id=p_gym and v.member_id=p_member and v.local_date between p_from and p_to and e.eligible
$$;
-- One row per participant: everyone opted in at the moment the challenge closed (or now, while it is open), so the totals of a closed
-- challenge stay. `visible` is whether they are still opted in: a later opt-out removes the row and the name.
create function private.challenge_board(c private.gym_challenges,p_tz text,p_now timestamptz) returns table(member_id uuid,counted integer,reached_at timestamptz,visible boolean) language sql stable security definer set search_path='' as $$
 with cutoff as (select least(p_now,c.closed_at,(c.ends_on::timestamp at time zone p_tz)) as t),
 at_close as (select distinct on (e.member_id) e.member_id,e.kind,e.created_at from private.gym_challenge_events e,cutoff where e.challenge_id=c.id and e.created_at<=cutoff.t order by e.member_id,e.seq desc),
 latest as (select distinct on (e.member_id) e.member_id,e.kind from private.gym_challenge_events e where e.challenge_id=c.id and e.created_at<=p_now order by e.member_id,e.seq desc)
 select a.member_id,count(d.local_date)::integer,max(d.occurred_at),l.kind='joined'
  from at_close a join latest l on l.member_id=a.member_id
  left join lateral private.challenge_counted_days(c,a.member_id,a.created_at) d on true
  where a.kind='joined' and private.challenge_adult(c.gym_id,a.member_id)
  group by a.member_id,l.kind
$$;
-- Dates that lost their eligibility: a visit of the date was eligible once, is not now, and no other visit of the date is. One entry per
-- date, with the recorded cause and reasons (a backdated freeze or correction).
create function private.visit_adjustments(p_gym uuid,p_member uuid,p_from date,p_to date) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('localDate',x.local_date,'cause',x.cause,'reasons',to_jsonb(x.reasons)) order by x.local_date),'[]'::jsonb) from (
  select distinct on (v.local_date) v.local_date,l.cause,l.reasons from public.gym_visits v
   join lateral (select z.eligible,z.cause,z.reasons from private.gym_visit_eligibility z where z.visit_id=v.id order by z.version desc limit 1) l on true
   where v.gym_id=p_gym and v.member_id=p_member and v.local_date>=p_from and v.local_date<p_to and not l.eligible
    and exists(select 1 from private.gym_visit_eligibility f where f.visit_id=v.id and f.eligible)
    and private.participation_days(p_gym,p_member,v.local_date,v.local_date)=0
   order by v.local_date,v.occurred_at,v.id
 ) x
$$;

-- 2. Standings and the list, at an injected instant. p_viewer is the caller's own register row (or null); p_staff says the caller is the
-- owner or a manager. A member who is not listed sees the totals and no rows; other members' ids and visit times are never given to them.
create function private.challenge_standings(p_gym uuid,p_challenge uuid,p_viewer uuid,p_staff boolean,p_now timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c private.gym_challenges;tz text;entries jsonb;summary jsonb;ranked jsonb;mine jsonb;listed jsonb;
begin
 select * into c from private.gym_challenges where id=p_challenge and gym_id=p_gym;
 if not found then raise exception 'Challenge not found' using errcode='PT404'; end if;
 select g.timezone into tz from public.gyms g where g.id=p_gym;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.member_id,'count',b.counted,'reachedAt',b.reached_at)) filter (where b.visible),'[]'::jsonb),
   jsonb_build_object('participants',count(*),'countedVisits',coalesce(sum(b.counted),0),'reachedTarget',count(*) filter (where b.counted>=c.target))
  into entries,summary from private.challenge_board(c,tz,p_now) b;
 select coalesce(jsonb_agg(r.e||jsonb_build_object('displayName',private.challenge_display_name(p.display_name,al.alias)) order by (r.e->>'rank')::integer),'[]'::jsonb) into ranked
  from jsonb_array_elements(private.challenge_ranked(entries)) r(e)
  join public.gym_members m on m.id=(r.e->>'id')::uuid and m.gym_id=p_gym
  left join public.profiles p on p.id=m.linked_user_id
  left join private.gym_challenge_aliases al on al.challenge_id=c.id and al.member_id=m.id;
 select e into mine from jsonb_array_elements(ranked) e where p_viewer is not null and (e->>'id')::uuid=p_viewer;
 if p_staff or mine is not null then
  select coalesce(jsonb_agg(jsonb_build_object('rank',e->'rank','displayName',e->'displayName','count',e->'count','isYou',coalesce((e->>'id')::uuid=p_viewer,false))
     ||case when p_staff then jsonb_build_object('memberId',e->'id','reachedAt',e->'reachedAt') else '{}'::jsonb end order by (e->>'rank')::integer),'[]'::jsonb)
   into listed from jsonb_array_elements(ranked) e;
 else listed:='[]'::jsonb;
 end if;
 return jsonb_build_object('challenge',private.challenge_json(c,tz,p_now),'rule','count_desc_time_reached_asc_stable_id','summary',summary,'rows',listed,
  'you',case when mine is null then null else jsonb_build_object('rank',mine->'rank','displayName',mine->'displayName','count',mine->'count','reachedAt',mine->'reachedAt',
   'adjustments',private.visit_adjustments(p_gym,p_viewer,c.starts_on,c.ends_on)) end);
end $$;
create function private.challenge_list(p_gym uuid,p_viewer uuid,p_now timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare tz text;c private.gym_challenges;out_list jsonb:='[]'::jsonb;totals jsonb;own jsonb;last_event private.gym_challenge_events;
begin
 select g.timezone into tz from public.gyms g where g.id=p_gym;
 for c in select * from private.gym_challenges x where x.gym_id=p_gym order by x.starts_on desc,x.created_at desc,x.id limit 50 loop
  select jsonb_build_object('participants',count(*),'countedVisits',coalesce(sum(b.counted),0),'reachedTarget',count(*) filter (where b.counted>=c.target)) into totals from private.challenge_board(c,tz,p_now) b;
  own:=null;
  if p_viewer is not null then
   select * into last_event from private.gym_challenge_events e where e.challenge_id=c.id and e.member_id=p_viewer order by e.seq desc limit 1;
   own:=jsonb_build_object('enrolled',coalesce(last_event.kind='joined',false),
    'joinedAt',case when last_event.kind='joined' then last_event.created_at end,
    'alias',(select al.alias from private.gym_challenge_aliases al where al.challenge_id=c.id and al.member_id=p_viewer));
  end if;
  out_list:=out_list||jsonb_build_array(private.challenge_json(c,tz,p_now)||totals||jsonb_build_object('you',own));
 end loop;
 return out_list;
end $$;

-- 3. The private ordinary streak (PRD 17): weeks Monday to Sunday of at least three participation-eligible dates, with or without any
-- challenge. Closed weeks only; the current week is shown apart and labelled partial.
create function private.streak_view(p_gym uuid,p_member uuid,p_now timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare tz text;today date;cur date;days integer[];frozen boolean[];recent jsonb;freeze_week date;
begin
 if exists(select 1 from private.gym_streak_prefs s where s.gym_id=p_gym and s.member_id=p_member and s.hidden) then return jsonb_build_object('hidden',true,'streak',null); end if;
 select g.timezone into tz from public.gyms g where g.id=p_gym;
 today:=(p_now at time zone tz)::date;cur:=today-(extract(isodow from today)::integer-1);
 select array_agg(private.participation_days(p_gym,p_member,cur-7*n,cur-7*n+6) order by n),
   array_agg(exists(select 1 from private.gym_streak_tokens t where t.gym_id=p_gym and t.member_id=p_member and t.week_start=cur-7*n) order by n)
  into days,frozen from generate_series(1,104) n;
 select jsonb_agg(jsonb_build_object('weekStart',cur-7*n,'eligibleDays',days[n],'status',case when days[n]>=3 then 'met' when frozen[n] then 'frozen' else 'missed' end) order by n)
  into recent from generate_series(1,8) n;
 -- The one week a freeze can be applied to now: the week that just closed, if it was missed and its month's token is unused.
 if days[1]<3 and not frozen[1] and not exists(select 1 from private.gym_streak_tokens t where t.gym_id=p_gym and t.member_id=p_member and t.token_month=private.streak_token_month(cur-7)) then
  freeze_week:=cur-7;
 end if;
 return jsonb_build_object('hidden',false,'streak',jsonb_build_object(
  'weeks',private.streak_length(days,frozen),
  'current',jsonb_build_object('weekStart',cur,'eligibleDays',private.participation_days(p_gym,p_member,cur,cur+6),'target',3,'partial',true),
  'recent',recent,'freezeWeek',freeze_week,'adjustments',private.visit_adjustments(p_gym,p_member,cur-182,cur+7)));
end $$;
-- A freeze preserves one missed week without adding a visit: only the week that just closed (the seven days after its close), once per
-- calendar month. A membership freeze never takes a token.
create function private.streak_freeze(p_gym uuid,p_member uuid,p_week date,p_now timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare tz text;today date;cur date;
begin
 if p_week is null or extract(isodow from p_week)<>1 then raise exception 'A week starts on a Monday' using errcode='PT422',hint='invalid_input'; end if;
 select g.timezone into tz from public.gyms g where g.id=p_gym;
 today:=(p_now at time zone tz)::date;cur:=today-(extract(isodow from today)::integer-1);
 if p_week>=cur then raise exception 'This week has not closed' using errcode='PT422',hint='week_not_closed'; end if;
 if p_week<cur-7 then raise exception 'A freeze is applied within seven days of the week closing' using errcode='PT422',hint='freeze_window_closed'; end if;
 if exists(select 1 from private.gym_streak_tokens t where t.gym_id=p_gym and t.member_id=p_member and t.week_start=p_week) then raise exception 'This week is already frozen' using errcode='PT422',hint='already_frozen'; end if;
 if private.participation_days(p_gym,p_member,p_week,p_week+6)>=3 then raise exception 'This week was not missed' using errcode='PT422',hint='week_not_missed'; end if;
 if exists(select 1 from private.gym_streak_tokens t where t.gym_id=p_gym and t.member_id=p_member and t.token_month=private.streak_token_month(p_week)) then
  raise exception 'This month''s streak freeze is used' using errcode='PT422',hint='token_used';
 end if;
 insert into private.gym_streak_tokens(gym_id,member_id,week_start,token_month) values(p_gym,p_member,p_week,private.streak_token_month(p_week));
 return jsonb_build_object('weekStart',p_week,'status','frozen');
end $$;

-- 4. Referral codes and stages. A code is judged at one instant: it must exist then, not be revoked then (unlinking and archiving revoke
-- it), and its owner must have had a term that had not ended.
create function private.referral_code_state(p_gym uuid,p_code text,p_at timestamptz) returns text language plpgsql stable security definer set search_path='' as $$
declare c private.gym_referral_codes;tz text;
begin
 select * into c from private.gym_referral_codes x where x.gym_id=p_gym and x.code=p_code;
 if not found or c.created_at>p_at then return 'unknown'; end if;
 if c.revoked_at<=p_at then return 'revoked'; end if;
 select g.timezone into tz from public.gyms g where g.id=p_gym;
 if not private.gym_has_term(p_gym,c.member_id,(p_at at time zone tz)::date) or not private.challenge_adult(p_gym,c.member_id) then return 'expired'; end if;
 return 'ok';
end $$;
create function private.referral_new_code() returns text language plpgsql volatile security definer set search_path='' as $$
declare alphabet constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';raw bytea:=extensions.gen_random_bytes(10);code text:='';
begin
 for i in 0..9 loop code:=code||substr(alphabet,(get_byte(raw,i)&31)+1,1); end loop;
 return code;
end $$;
-- lead: on the register; joined: has a membership; linked: the person's own account is linked.
create function private.referral_stage(p_gym uuid,p_member uuid) returns text language sql stable security definer set search_path='' as $$
 select case when m.linked_user_id is not null then 'linked'
  when exists(select 1 from public.gym_memberships x where x.gym_id=p_gym and x.member_id=p_member and x.cancelled_on is null) then 'joined'
  else 'lead' end from public.gym_members m where m.gym_id=p_gym and m.id=p_member
$$;
-- Why a register row cannot be attributed to a code (null when it can): the referrer themselves (same row, phone or email, including the
-- referrer's account), an archived row, or somebody who was already a member before the code existed: a membership recorded before it, or
-- one that started before its day (an import made later does not turn an old member into a referral).
create function private.referral_target_refusal(p_gym uuid,p_code text,p_target public.gym_members) returns text language plpgsql stable security definer set search_path='' as $$
declare c private.gym_referral_codes;me public.gym_members;account record;tz text;
begin
 select * into c from private.gym_referral_codes x where x.gym_id=p_gym and x.code=p_code;
 select * into me from public.gym_members x where x.gym_id=p_gym and x.id=c.member_id;
 select u.email,u.phone into account from auth.users u where u.id=me.linked_user_id;
 if p_target.id=me.id
  or (p_target.phone is not null and (p_target.phone=me.phone or p_target.phone='+'||regexp_replace(account.phone,'[^0-9]','','g')))
  or (p_target.email is not null and lower(p_target.email) in (lower(me.email),lower(account.email))) then
  return 'self_referral';
 end if;
 if p_target.archived then return 'archived'; end if;
 select g.timezone into tz from public.gyms g where g.id=p_gym;
 if exists(select 1 from public.gym_memberships x where x.gym_id=p_gym and x.member_id=p_target.id and (x.created_at<c.created_at or x.starts_on<(c.created_at at time zone tz)::date)) then return 'already_member'; end if;
 return null;
end $$;
revoke all on function private.challenge_adult(uuid,uuid),private.gym_has_term(uuid,uuid,date),private.challenge_closed_at(timestamptz,date,text,timestamptz),private.challenge_json(private.gym_challenges,text,timestamptz),
 private.challenge_counted_days(private.gym_challenges,uuid,timestamptz),private.participation_days(uuid,uuid,date,date),private.challenge_board(private.gym_challenges,text,timestamptz),private.visit_adjustments(uuid,uuid,date,date),
 private.challenge_standings(uuid,uuid,uuid,boolean,timestamptz),private.challenge_list(uuid,uuid,timestamptz),private.streak_view(uuid,uuid,timestamptz),private.streak_freeze(uuid,uuid,date,timestamptz),
 private.referral_code_state(uuid,text,timestamptz),private.referral_new_code(),private.referral_stage(uuid,uuid),private.referral_target_refusal(uuid,text,public.gym_members) from public,anon,authenticated;

-- 5. Read routes. The caller's own register row is found by the link, not by their staff role, so staff who are also members act as members.
create function private.gym_own_member(p_gym uuid) returns uuid language sql stable security definer set search_path='' as $$
 select m.id from public.gym_members m join public.gyms x on x.id=m.gym_id where private.member_active() and m.gym_id=p_gym and m.linked_user_id=auth.uid() and x.closed_at is null
$$;
revoke all on function private.gym_own_member(uuid) from public,anon,authenticated;

create function private.gym_challenges_read(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);mid uuid:=private.gym_own_member(p_gym);staff boolean;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 staff:=scope in ('owner','manager');
 if not staff and mid is null then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 return jsonb_build_object('viewer',case when staff then 'staff' else 'member' end,'challenges',private.challenge_list(p_gym,mid,now()));
end $$;
create function private.gym_challenge_standings(p_gym uuid,p_challenge uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);mid uuid:=private.gym_own_member(p_gym);staff boolean;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 staff:=scope in ('owner','manager');
 if not staff and mid is null then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 return private.challenge_standings(p_gym,p_challenge,mid,staff,now());
end $$;
create function private.gym_my_streak(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare mid uuid:=private.gym_own_member(p_gym);
begin
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 return private.streak_view(p_gym,mid,now());
end $$;
create function private.gym_my_referrals(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare mid uuid:=private.gym_own_member(p_gym);live text;counts jsonb;
begin
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select c.code into live from private.gym_referral_codes c where c.gym_id=p_gym and c.member_id=mid and c.revoked_at is null;
 if live is not null and private.referral_code_state(p_gym,live,now())<>'ok' then live:=null; end if;
 select jsonb_build_object('lead',count(*) filter (where s.stage='lead'),'joined',count(*) filter (where s.stage='joined'),'linked',count(*) filter (where s.stage='linked')) into counts
  from private.gym_referrals r cross join lateral (select private.referral_stage(p_gym,r.member_id) as stage) s where r.gym_id=p_gym and r.referrer_member_id=mid and r.voided_at is null;
 return jsonb_build_object('code',live,'counts',counts);
end $$;
create function private.gym_referrals_read(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);listed jsonb;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'referrerMemberId',r.referrer_member_id,'memberId',r.member_id,'stage',private.referral_stage(p_gym,r.member_id),'recordedAt',r.recorded_at,
   'joinedAt',(select min(x.created_at) from public.gym_memberships x where x.gym_id=p_gym and x.member_id=r.member_id and x.cancelled_on is null),
   'linkedAt',(select max(e.created_at) from private.gym_link_events e where e.gym_id=p_gym and e.member_id=r.member_id and e.kind='invite_claimed'),
   'voided',r.voided_at is not null) order by r.recorded_at desc,r.id),'[]'::jsonb) into listed
  from (select * from private.gym_referrals x where x.gym_id=p_gym order by x.recorded_at desc,x.id limit 200) r;
 return jsonb_build_object('referrals',listed);
end $$;

-- 6. Staff challenge commands. There is no command that enrols a member, edits a challenge or gives a point: an unknown kind or key is a 422.
create function private.gym_challenge_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();scope text;g public.gyms;previous public.gym_commands;fp text:=md5(p_command::text);result jsonb;
 cid uuid;ttl text;starts date;ends date;today date;length_days integer;goal integer;c private.gym_challenges;other uuid;closing timestamptz;
begin
 if not private.member_active() or jsonb_typeof(p_command)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if gid is null or oid is null or kind is null or jsonb_typeof(body) is distinct from 'object' then raise exception 'A valid challenge command is required' using errcode='PT422',hint='invalid_input'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope='member' then raise exception 'A staff role is required' using errcode='42501'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(p_command-'payload');
 perform private.assert_no_health_scope(body);
 if kind not in ('challenge.create','challenge.close') then raise exception 'A valid challenge command is required' using errcode='PT422',hint='invalid_input'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 today:=(now() at time zone g.timezone)::date;
 if jsonb_typeof(body->'challengeId') is distinct from 'string' then raise exception 'A challenge id is required' using errcode='PT422',hint='invalid_input'; end if;
 cid:=(body->>'challengeId')::uuid;
 if kind='challenge.create' then
  if body-'challengeId'-'title'-'startsOn'-'endsOn'-'target'<>'{}'::jsonb then raise exception 'Unknown challenge field' using errcode='PT422',hint='invalid_input'; end if;
  if (body ? 'title' and jsonb_typeof(body->'title')<>'string') or (body ? 'startsOn' and jsonb_typeof(body->'startsOn')<>'string') or (body ? 'endsOn' and jsonb_typeof(body->'endsOn')<>'string')
   or (body ? 'target' and jsonb_typeof(body->'target')<>'number') then raise exception 'A valid challenge is required' using errcode='PT422',hint='invalid_input'; end if;
  ttl:=coalesce(body->>'title','monthly');
  if ttl not in ('monthly','consistency','new_year','summer','monsoon','festive','winter','anniversary') then raise exception 'Choose one of the challenge titles' using errcode='PT422',hint='challenge_title_invalid'; end if;
  if (body ? 'startsOn')<>(body ? 'endsOn') then raise exception 'Give both dates or neither' using errcode='PT422',hint='challenge_dates_invalid'; end if;
  if body ? 'startsOn' then
   starts:=private.try_date(body->>'startsOn');ends:=private.try_date(body->>'endsOn');
   if starts is null or ends is null then raise exception 'A valid date is required' using errcode='PT422',hint='invalid_input'; end if;
  else
   -- The default is the current gym-local calendar month, end excluded.
   starts:=date_trunc('month',today::timestamp)::date;ends:=(date_trunc('month',today::timestamp)+interval '1 month')::date;
  end if;
  length_days:=ends-starts;
  if length_days<1 or length_days>92 or ends<=today or starts>today+366 then raise exception 'A challenge runs 1 to 92 days and ends in the future' using errcode='PT422',hint='challenge_dates_invalid'; end if;
  if body ? 'target' then
   if (body->>'target') !~ '^[0-9]{1,3}$' or (body->>'target')::integer not between 1 and length_days then raise exception 'The target is a number of days within the challenge' using errcode='PT422',hint='challenge_target_invalid'; end if;
   goal:=(body->>'target')::integer;
  else goal:=least(12,length_days);
  end if;
  select x.gym_id into other from private.gym_challenges x where x.id=cid;
  if other=gid then raise exception 'This challenge already exists' using errcode='PT422',hint='challenge_exists'; end if;
  if other is not null then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if (select count(*) from private.gym_challenges x where x.gym_id=gid and x.closed_at is null and x.ends_on>today)>=5 then raise exception 'Close a challenge before opening another' using errcode='PT422',hint='too_many_challenges'; end if;
  insert into private.gym_challenges(id,gym_id,title,starts_on,ends_on,target,created_by) values(cid,gid,ttl,starts,ends,goal,uid);
  result:=jsonb_build_object('challengeId',cid,'title',ttl,'startsOn',starts,'endsOn',ends,'target',goal);
 else
  if body-'challengeId'<>'{}'::jsonb then raise exception 'Unknown challenge field' using errcode='PT422',hint='invalid_input'; end if;
  select * into c from private.gym_challenges x where x.id=cid and x.gym_id=gid for update;
  if not found then raise exception 'Challenge not found' using errcode='PT404'; end if;
  if c.closed_at is not null or private.challenge_closed_at(c.closed_at,c.ends_on,g.timezone,now()) is not null then raise exception 'This challenge is already closed' using errcode='PT422',hint='challenge_closed'; end if;
  -- Taken after the lock, like an opt-in's time, so the two are ordered as they were written.
  closing:=clock_timestamp();
  update private.gym_challenges set closed_at=closing,closed_by=uid where id=cid;
  result:=jsonb_build_object('challengeId',cid,'closedAt',closing);
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fp,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,result);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format then raise exception 'A valid challenge command is required' using errcode='PT422',hint='invalid_input';
end $$;

-- 7. Member commands: always about the caller's own register row. Opting out, hiding and revoking stay possible when a gym is offboarded.
create function private.gym_challenge_member(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();mid uuid;g public.gyms;m public.gym_members;previous private.gym_member_commands;fp text:=md5(p_command::text);result jsonb;
 c private.gym_challenges;nickname text;last_kind text;joined_at timestamptz;live text;today date;
begin
 if not private.member_active() or jsonb_typeof(p_command)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if gid is null or oid is null or kind is null or jsonb_typeof(body) is distinct from 'object' then raise exception 'A valid member command is required' using errcode='PT422',hint='invalid_input'; end if;
 mid:=private.gym_own_member(gid);
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 perform private.assert_no_health_scope(p_command-'payload');
 perform private.assert_no_health_scope(body);
 if kind not in ('challenge.join','challenge.leave','streak.freeze','streak.display','referral.code','referral.code.revoke') then raise exception 'A valid member command is required' using errcode='PT422',hint='invalid_input'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from private.gym_member_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  -- The alias is not kept in the replay store (opting out removes it everywhere), so a replay reads the current one.
  if previous.kind='challenge.join' then
   return previous.result||jsonb_build_object('alias',(select al.alias from private.gym_challenge_aliases al where al.challenge_id=(previous.result->>'challengeId')::uuid and al.member_id=mid));
  end if;
  return previous.result;
 end if;
 -- Unlinking takes only the register row, not the gym lock, so the row is locked and the link read again: a request that waited cannot
 -- write for somebody who has since unlinked. The gym row first, then the member, as every staff command locks them.
 select * into g from public.gyms where id=gid for share;
 select * into m from public.gym_members where id=mid and gym_id=gid for update;
 if m.linked_user_id is distinct from uid then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if g.offboarded_at is not null and kind in ('challenge.join','streak.freeze','referral.code') then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 today:=(now() at time zone g.timezone)::date;
 if kind in ('challenge.join','challenge.leave') then
  if jsonb_typeof(body->'challengeId') is distinct from 'string' then raise exception 'A challenge is required' using errcode='PT422',hint='invalid_input'; end if;
  if kind='challenge.leave' and body-'challengeId'<>'{}'::jsonb then raise exception 'Unknown field' using errcode='PT422',hint='invalid_input'; end if;
  if kind='challenge.join' then
   if body-'challengeId'-'noticeVersion'-'alias'<>'{}'::jsonb or jsonb_typeof(body->'noticeVersion') is distinct from 'string' or length(body->>'noticeVersion') not between 1 and 40
    or (body ? 'alias' and jsonb_typeof(body->'alias')<>'string') then raise exception 'A challenge and the notice version are required' using errcode='PT422',hint='invalid_input'; end if;
   if body ? 'alias' then
    nickname:=private.challenge_tidy(body->>'alias');
    if not private.challenge_alias_valid(nickname) then raise exception 'Use 2 to 24 letters' using errcode='PT422',hint='alias_invalid'; end if;
   end if;
  end if;
  select * into c from private.gym_challenges x where x.id=(body->>'challengeId')::uuid and x.gym_id=gid;
  if not found then raise exception 'Challenge not found' using errcode='PT404'; end if;
  select e.kind into last_kind from private.gym_challenge_events e where e.challenge_id=c.id and e.member_id=mid order by e.seq desc limit 1;
  if kind='challenge.join' then
   if m.archived then raise exception 'This register entry is archived' using errcode='PT422',hint='archived'; end if;
   if not private.challenge_adult(gid,mid) then raise exception 'Challenges are for adults' using errcode='PT422',hint='not_adult'; end if;
   if c.closed_at is not null or private.challenge_closed_at(c.closed_at,c.ends_on,g.timezone,now()) is not null then raise exception 'This challenge is closed' using errcode='PT422',hint='challenge_closed'; end if;
   if last_kind='joined' then raise exception 'You are already in this challenge' using errcode='PT422',hint='already_enrolled'; end if;
   insert into private.gym_challenge_events(gym_id,challenge_id,member_id,kind,notice_version,actor_id) values(gid,c.id,mid,'joined',body->>'noticeVersion',uid) returning created_at into joined_at;
   if nickname is not null then insert into private.gym_challenge_aliases(challenge_id,member_id,gym_id,alias) values(c.id,mid,gid,nickname) on conflict(challenge_id,member_id) do update set alias=excluded.alias; end if;
   result:=jsonb_build_object('challengeId',c.id,'enrolled',true,'joinedAt',joined_at,'alias',nickname);
  else
   if last_kind is distinct from 'joined' then raise exception 'You are not in this challenge' using errcode='PT422',hint='not_enrolled'; end if;
   insert into private.gym_challenge_events(gym_id,challenge_id,member_id,kind,reason,actor_id) values(gid,c.id,mid,'left','member',uid);
   delete from private.gym_challenge_aliases where challenge_id=c.id and member_id=mid;
   result:=jsonb_build_object('challengeId',c.id,'enrolled',false);
  end if;
 elsif kind='streak.freeze' then
  if body-'weekStart'<>'{}'::jsonb or jsonb_typeof(body->'weekStart') is distinct from 'string' then raise exception 'A week is required' using errcode='PT422',hint='invalid_input'; end if;
  result:=private.streak_freeze(gid,mid,private.try_date(body->>'weekStart'),now());
 elsif kind='streak.display' then
  if body-'hidden'<>'{}'::jsonb or jsonb_typeof(body->'hidden') is distinct from 'boolean' then raise exception 'On or off is required' using errcode='PT422',hint='invalid_input'; end if;
  insert into private.gym_streak_prefs(gym_id,member_id,hidden) values(gid,mid,(body->>'hidden')::boolean) on conflict(gym_id,member_id) do update set hidden=excluded.hidden,updated_at=now();
  result:=jsonb_build_object('hidden',(body->>'hidden')::boolean);
 else
  if body<>'{}'::jsonb then raise exception 'Unknown field' using errcode='PT422',hint='invalid_input'; end if;
  select x.code into live from private.gym_referral_codes x where x.gym_id=gid and x.member_id=mid and x.revoked_at is null;
  if kind='referral.code' then
   if m.archived then raise exception 'This register entry is archived' using errcode='PT422',hint='archived'; end if;
   if not private.challenge_adult(gid,mid) then raise exception 'Referrals are for adults' using errcode='PT422',hint='not_adult'; end if;
   if not private.gym_has_term(gid,mid,today) then raise exception 'A current membership is required' using errcode='PT422',hint='not_eligible'; end if;
   if live is null then
    live:=private.referral_new_code();
    insert into private.gym_referral_codes(code,gym_id,member_id) values(live,gid,mid);
    result:=jsonb_build_object('code',live,'created',true);
   else result:=jsonb_build_object('code',live,'created',false);
   end if;
  else
   update private.gym_referral_codes set revoked_at=now(),revoked_reason='member' where gym_id=gid and member_id=mid and revoked_at is null;
   result:=jsonb_build_object('revoked',live is not null);
  end if;
 end if;
 insert into private.gym_member_commands(id,gym_id,member_id,actor_id,kind,input_hash,result) values(oid,gid,mid,uid,kind,fp,result-'alias');
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format then raise exception 'A valid member command is required' using errcode='PT422',hint='invalid_input';
end $$;

-- 8. Referral commands. A desk records which register row a code brought in; an owner or manager corrects it, with a fixed reason.
create function private.gym_referral_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();scope text;g public.gyms;previous public.gym_commands;fp text:=md5(p_command::text);result jsonb;
 rid uuid;other uuid;code_text text;state text;refusal text;target public.gym_members;c private.gym_referral_codes;r private.gym_referrals;action text;why text;replacement uuid;
begin
 if not private.member_active() or jsonb_typeof(p_command)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if gid is null or oid is null or kind is null or jsonb_typeof(body) is distinct from 'object' then raise exception 'A valid referral command is required' using errcode='PT422',hint='invalid_input'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope='member' then raise exception 'A staff role is required' using errcode='42501'; end if;
 if kind='referral.correct' and scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(p_command-'payload');
 perform private.assert_no_health_scope(body);
 if kind not in ('referral.record','referral.correct') then raise exception 'A valid referral command is required' using errcode='PT422',hint='invalid_input'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 if jsonb_typeof(body->'referralId') is distinct from 'string' then raise exception 'A referral id is required' using errcode='PT422',hint='invalid_input'; end if;
 rid:=(body->>'referralId')::uuid;
 if kind='referral.record' then
  if body-'referralId'-'code'-'memberId'<>'{}'::jsonb or jsonb_typeof(body->'code') is distinct from 'string' or jsonb_typeof(body->'memberId') is distinct from 'string' then
   raise exception 'A code and a register entry are required' using errcode='PT422',hint='invalid_input';
  end if;
  code_text:=upper(regexp_replace(body->>'code','[ -]','','g'));
  select * into target from public.gym_members x where x.id=(body->>'memberId')::uuid and x.gym_id=gid;
  if not found then raise exception 'Member not found' using errcode='PT404'; end if;
  state:=private.referral_code_state(gid,code_text,now());
  if state<>'ok' then raise exception 'This code cannot be used' using errcode='PT422',hint='code_'||state; end if;
  refusal:=private.referral_target_refusal(gid,code_text,target);
  if refusal is not null then raise exception 'This person cannot be attributed' using errcode='PT422',hint=refusal; end if;
  if exists(select 1 from private.gym_referrals x where x.gym_id=gid and x.member_id=target.id and x.voided_at is null) then raise exception 'This person is already attributed' using errcode='PT422',hint='already_attributed'; end if;
  select x.gym_id into other from private.gym_referrals x where x.id=rid;
  if other<>gid then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if other is not null then raise exception 'This referral already exists' using errcode='PT422',hint='referral_exists'; end if;
  select * into c from private.gym_referral_codes x where x.code=code_text;
  insert into private.gym_referrals(id,gym_id,referrer_member_id,code,member_id,recorded_by) values(rid,gid,c.member_id,code_text,target.id,uid);
  result:=jsonb_build_object('referralId',rid,'memberId',target.id,'stage',private.referral_stage(gid,target.id));
 else
  if body-'referralId'-'action'-'reason'-'code'-'replacementId'<>'{}'::jsonb then raise exception 'Unknown field' using errcode='PT422',hint='invalid_input'; end if;
  action:=body->>'action';why:=body->>'reason';
  if action is null or action not in ('void','reassign') or why is null or why not in ('wrong_code','duplicate','self_referral','not_authorised','entered_in_error') then
   raise exception 'Choose an action and a reason' using errcode='PT422',hint='invalid_input';
  end if;
  if (action='reassign')<>(jsonb_typeof(body->'code') is not distinct from 'string' and jsonb_typeof(body->'replacementId') is not distinct from 'string')
   or (action='void' and (body ? 'code' or body ? 'replacementId')) then raise exception 'A reassignment names a code and a new id' using errcode='PT422',hint='invalid_input'; end if;
  select * into r from private.gym_referrals x where x.id=rid and x.gym_id=gid for update;
  if not found then raise exception 'Referral not found' using errcode='PT404'; end if;
  if r.voided_at is not null then raise exception 'This referral is already voided' using errcode='PT422',hint='referral_voided'; end if;
  update private.gym_referrals set voided_at=now() where id=rid;
  if action='reassign' then
   code_text:=upper(regexp_replace(body->>'code','[ -]','','g'));replacement:=(body->>'replacementId')::uuid;
   -- Judged at the time the attribution was first made: a code that did not exist then could not have been given.
   state:=private.referral_code_state(gid,code_text,r.recorded_at);
   if state<>'ok' then raise exception 'This code cannot be used' using errcode='PT422',hint='code_'||state; end if;
   select * into target from public.gym_members x where x.id=r.member_id and x.gym_id=gid;
   refusal:=private.referral_target_refusal(gid,code_text,target);
   if refusal is not null then raise exception 'This person cannot be attributed' using errcode='PT422',hint=refusal; end if;
   select x.gym_id into other from private.gym_referrals x where x.id=replacement;
   if other<>gid then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if other is not null then raise exception 'This referral already exists' using errcode='PT422',hint='referral_exists'; end if;
   select * into c from private.gym_referral_codes x where x.code=code_text;
   insert into private.gym_referrals(id,gym_id,referrer_member_id,code,member_id,recorded_by,recorded_at) values(replacement,gid,c.member_id,code_text,r.member_id,uid,r.recorded_at);
  end if;
  insert into private.gym_referral_corrections(gym_id,referral_id,replacement_id,action,reason,operation_id,created_by) values(gid,rid,replacement,action,why,oid,uid);
  result:=jsonb_build_object('referralId',rid,'action',action,'replacementId',replacement);
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fp,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,result||case when why is null then '{}'::jsonb else jsonb_build_object('reason',why) end);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format then raise exception 'A valid referral command is required' using errcode='PT422',hint='invalid_input';
end $$;

-- 9. Grants. Every helper and core is closed to every signed-in role; the routes are for signed-in accounts and decide for themselves who
-- may act. Nothing here is callable anonymously.
revoke all on function private.gym_challenges_read(uuid),private.gym_challenge_standings(uuid,uuid),private.gym_my_streak(uuid),private.gym_my_referrals(uuid),private.gym_referrals_read(uuid),
 private.gym_challenge_command(jsonb),private.gym_challenge_member(jsonb),private.gym_referral_command(jsonb) from public,anon;
grant execute on function private.gym_challenges_read(uuid),private.gym_challenge_standings(uuid,uuid),private.gym_my_streak(uuid),private.gym_my_referrals(uuid),private.gym_referrals_read(uuid),
 private.gym_challenge_command(jsonb),private.gym_challenge_member(jsonb),private.gym_referral_command(jsonb) to authenticated;

create function public.gym_challenges_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_challenges_read(p_gym)$$;
create function public.gym_challenge_standings_v1(p_gym uuid,p_challenge uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_challenge_standings(p_gym,p_challenge)$$;
create function public.gym_my_streak_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_my_streak(p_gym)$$;
create function public.gym_my_referrals_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_my_referrals(p_gym)$$;
create function public.gym_referrals_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_referrals_read(p_gym)$$;
create function public.gym_challenge_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_challenge_command(p_command)$$;
create function public.gym_challenge_member_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_challenge_member(p_command)$$;
create function public.gym_referral_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_referral_command(p_command)$$;
revoke all on function public.gym_challenges_v1(uuid),public.gym_challenge_standings_v1(uuid,uuid),public.gym_my_streak_v1(uuid),public.gym_my_referrals_v1(uuid),public.gym_referrals_v1(uuid),
 public.gym_challenge_command_v1(jsonb),public.gym_challenge_member_v1(jsonb),public.gym_referral_command_v1(jsonb) from public,anon,authenticated;
grant execute on function public.gym_challenges_v1(uuid),public.gym_challenge_standings_v1(uuid,uuid),public.gym_my_streak_v1(uuid),public.gym_my_referrals_v1(uuid),public.gym_referrals_v1(uuid),
 public.gym_challenge_command_v1(jsonb),public.gym_challenge_member_v1(jsonb),public.gym_referral_command_v1(jsonb) to authenticated;
