-- G15.api: Pro entitlements and the AI allowance lifecycle (PRD 10.3, 18, 18.1; AC12, AC27, AC40).
--
-- * The entitlement is derived when it is asked for, from what a store verifier reported about each purchase and from an
--   operator's expiring grant. The clock ends a paid period or a grace period without any notification. No billing provider is
--   chosen here and no price or product is named: the adapter (supabase/functions/_shared/store) is the only source of
--   purchase states (OD23-G15; the real store is OW-23).
-- * One command, private.store_apply, takes a verified answer for purchase, restore and notifications. An answer older than
--   the one held never replaces it, a delivery is recorded once (private.webhook_events, 003 4.11), and a purchase belongs to
--   one account.
-- * The AI allowance is an append-only ledger of reserve, consume and release events, 20 text and 10 photo analyses a UTC day,
--   each kept in the day it was reserved. It replaces AI-3's seam private.ai_allowance.
-- * AI-3's test list private.ai_testers is gone: private.ai_entitled reads the entitlement, and an operator gives a tester
--   access with pro_grant_v1 (service role), which expires, states a reason and is kept.
-- * None of the functions PL-9 put a flag check in front of is redefined here: only private.ai_entitled, private.ai_allowance
--   and private.ai_close, whose newest definitions were AI-3's.

-- ---------------------------------------------------------------- tables
create table private.store_purchases (
 id uuid primary key default gen_random_uuid(),
 provider text not null check(provider ~ '^[a-z][a-z0-9_]{1,30}$'),
 purchase_id text not null check(length(purchase_id) between 1 and 300),
 -- Null until the store names an account or a member verifies the purchase.
 owner_id uuid references public.profiles(id) on delete cascade,
 state text not null check(state in ('pending','cancelled','active','grace','expired','revoked')),
 trial boolean not null default false,
 expires_at timestamptz,
 grace_until timestamptz,
 will_renew boolean not null default false,
 -- The store's time of the answer held.
 as_of timestamptz not null,
 updated_at timestamptz not null default now(),
 unique(provider,purchase_id),
 check(state not in ('active','grace') or expires_at is not null),
 check(state<>'grace' or grace_until is not null)
);
create index store_purchases_owner on private.store_purchases(owner_id);

-- What was heard and what it did (PRD 18: reconciliation outcomes, no card details and no account). The purchase is a hash,
-- so a record that outlives an erased account names nobody.
create table private.store_events (
 id bigint generated always as identity primary key,
 provider text not null,
 event_id text check(length(event_id) between 1 and 200),
 purchase_ref text not null,
 state text not null,
 as_of timestamptz not null,
 outcome text not null check(outcome in ('applied','unchanged','conflict')),
 received_at timestamptz not null default now()
);
create unique index store_events_once on private.store_events(provider,event_id) where event_id is not null;
create index store_events_conflicts on private.store_events(purchase_ref) where outcome='conflict';

-- An operator's access for a tester or a support case: the newest row is the one in force.
create table private.pro_grants (
 id bigint generated always as identity primary key,
 user_id uuid not null references public.profiles(id) on delete cascade,
 action text not null check(action in ('grant','revoke')),
 expires_at timestamptz,
 reason text not null check(length(reason) between 3 and 200),
 -- A name the operator types, not an account (so not named *_by, which the personal-entity sweep reads as one).
 operator_label text not null check(length(operator_label) between 1 and 100),
 created_at timestamptz not null default clock_timestamp(),
 check((action='grant')=(expires_at is not null))
);
create index pro_grants_user on private.pro_grants(user_id,id desc);

-- No foreign key to the analysis: the place is reserved before its row is written, and it stays used when the member deletes
-- the result.
create table private.ai_allowance_events (
 id bigint generated always as identity primary key,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 analysis_id uuid not null,
 kind text not null check(kind in ('text','photo')),
 usage_day date not null,
 event text not null check(event in ('reserve','consume','release')),
 created_at timestamptz not null default now()
);
create unique index ai_allowance_once on private.ai_allowance_events(analysis_id,event);
create index ai_allowance_day on private.ai_allowance_events(owner_id,usage_day,kind);

alter table private.store_purchases enable row level security;
alter table private.store_events enable row level security;
alter table private.pro_grants enable row level security;
alter table private.ai_allowance_events enable row level security;
revoke all on private.store_purchases,private.store_events,private.pro_grants,private.ai_allowance_events from public,anon,authenticated;

-- Append-only. A member's grants and counts leave only with the account (delete); the store record is never removed.
create function private.guard_pro_record() returns trigger language plpgsql set search_path='' as $$
begin
 raise exception 'This record is append-only' using errcode='PT409';
end $$;
revoke all on function private.guard_pro_record() from public,anon,authenticated;
create trigger store_events_append_only before update or delete or truncate on private.store_events for each statement execute function private.guard_pro_record();
create trigger pro_grants_append_only before update or truncate on private.pro_grants for each statement execute function private.guard_pro_record();
create trigger ai_allowance_append_only before update or truncate on private.ai_allowance_events for each statement execute function private.guard_pro_record();

-- ---------------------------------------------------------------- the entitlement
-- The best of the member's sources, at this moment: a refunded purchase does not end another one or a grant. Grace lasts
-- exactly the period the store verified. A pending or cancelled purchase gives nothing.
create function private.pro_entitlement(p_uid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with me as (select 1 from public.profiles where id=p_uid and status='active'),
 sources as (
  select case when s.state in ('pending','cancelled') then 'free'
     when s.state in ('revoked','expired') then s.state
     when s.expires_at>now() then case when s.trial then 'trial_active' else 'pro_active' end
     when s.grace_until>now() then 'grace'
     else 'expired' end as state,
    'store'::text as source,s.expires_at,s.grace_until,s.will_renew,s.as_of as seen
   from private.store_purchases s where s.owner_id=p_uid
  union all
  select case when g.action='revoke' then 'revoked' when g.expires_at>now() then 'pro_active' else 'expired' end,
    'grant',g.expires_at,null,false,g.created_at
   from (select * from private.pro_grants where user_id=p_uid order by id desc limit 1) g),
 best as (
  select * from sources where state<>'free' and exists(select 1 from me)
   order by array_position(array['pro_active','trial_active','grace'],state) nulls last,seen desc,expires_at desc nulls last limit 1)
 select jsonb_build_object(
  'state',coalesce(b.state,'free'),
  'entitled',coalesce(b.state in ('pro_active','trial_active','grace'),false),
  'source',b.source,
  'expiresAt',b.expires_at,
  'graceUntil',case when b.state='grace' then b.grace_until end,
  'willRenew',coalesce(b.will_renew and b.state in ('pro_active','trial_active','grace'),false),
  'pending',exists(select 1 from me) and exists(select 1 from private.store_purchases s where s.owner_id=p_uid and s.state='pending'))
 from (select 1) one left join best b on true
$$;

create or replace function private.ai_entitled(p_uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (private.pro_entitlement(p_uid)->>'entitled')::boolean
$$;

-- ---------------------------------------------------------------- the allowance
create function private.ai_limit(p_kind text) returns integer language sql immutable set search_path='' as $$
 select case p_kind when 'text' then 20 when 'photo' then 10 else 0 end
$$;

create function private.ai_used(p_uid uuid,p_kind text,p_day date) returns integer language sql stable security definer set search_path='' as $$
 select (count(*) filter (where event='reserve')-count(*) filter (where event='release'))::integer
  from private.ai_allowance_events where owner_id=p_uid and usage_day=p_day and kind=p_kind
$$;

-- 'reserve' at accept, under ai_accept's lock for the member; 'consume' at the first committed dispatch; 'release' once. The
-- later events copy the reservation's own day and kind, so nothing moves to another bucket at midnight.
create or replace function private.ai_allowance(p_event text,p_uid uuid,p_analysis uuid,p_kind text,p_day date) returns text
 language plpgsql volatile security definer set search_path='' as $$
begin
 if p_event='reserve' then
  if private.ai_used(p_uid,p_kind,p_day)>=private.ai_limit(p_kind) then return 'none'; end if;
  insert into private.ai_allowance_events(owner_id,analysis_id,kind,usage_day,event) values(p_uid,p_analysis,p_kind,p_day,'reserve');
 else
  insert into private.ai_allowance_events(owner_id,analysis_id,kind,usage_day,event)
   select r.owner_id,r.analysis_id,r.kind,r.usage_day,p_event from private.ai_allowance_events r
    where r.analysis_id=p_analysis and r.event='reserve'
   on conflict(analysis_id,event) do nothing;
 end if;
 return 'ok';
end $$;

-- A try that was dispatched and not confirmed unbilled stays with the job when a retry takes a new dispatch ID.
alter table private.ai_analyses add column billed_before boolean not null default false;
create function private.ai_note_billed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.dispatched_at is not null
   and not exists(select 1 from private.ai_spend_events e where e.dispatch_id=old.dispatch_id and e.kind='release') then
  new.billed_before:=true;
 end if;
 return new;
end $$;
revoke all on function private.ai_note_billed() from public,anon,authenticated;
create trigger ai_analyses_billed_before before update of dispatch_id on private.ai_analyses for each row
 when (old.dispatch_id is distinct from new.dispatch_id) execute function private.ai_note_billed();

-- AI-3's one way an analysis stops, with one change (PRD 10.3): a cancel or a lost permission after dispatch gives the place
-- back only when no try of the job can have been billed (every dispatched one released on the spend ledger).
create or replace function private.ai_close(p_analysis uuid,p_status text,p_code text) returns void language plpgsql security definer set search_path='' as $$
declare a private.ai_analyses;j private.jobs;give_back boolean;unbilled boolean;
begin
 select * into a from private.ai_analyses where id=p_analysis for update;
 if not found or a.status not in ('queued','processing') then return; end if;
 unbilled:=not a.billed_before and (a.dispatched_at is null
   or exists(select 1 from private.ai_spend_events e where e.dispatch_id=a.dispatch_id and e.kind='release'));
 if a.dispatched_at is null then
  perform private.ai_spend_close(a.dispatch_id,'release',0,null,null,null);
 end if;
 give_back:=a.allowance<>'released' and ((p_status='failed' and p_code is distinct from 'NOT_FOOD')
   or (p_status in ('cancelled','permission_blocked') and (a.allowance='reserved' or unbilled)));
 if give_back then perform private.ai_allowance('release',a.owner_id,a.id,a.kind,a.usage_day); end if;
 update private.ai_analyses set status=p_status,failure_code=p_code,finished_at=now(),
  allowance=case when give_back then 'released' else allowance end where id=a.id;
 select * into j from private.jobs where id=a.job_id for update;
 if j.status='running' then
  insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code)
   values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,case when p_status='ready' then 'succeeded' else 'failed' end,p_code) on conflict do nothing;
 end if;
 update private.jobs set status=case p_status when 'ready' then 'succeeded' when 'failed' then 'failed' else 'cancelled' end,
  lease_owner=null,lease_expires_at=null,last_error_code=p_code,revision=revision+1,updated_at=now() where id=j.id;
 if p_status in ('ready','failed') and private.ai_consented(a.owner_id) then
  perform private.notify(a.owner_id,case p_status when 'ready' then 'ai_ready' else 'ai_failed' end,
   'food/analysis/'||a.id::text,'{}'::jsonb,'ai:'||a.id::text);
 end if;
end $$;

-- When access ends, what has not been sent is ended now rather than at its dispatch. A call already authorized is left alone:
-- its result stays the member's. The lock is the one ai_accept takes, so a request accepted meanwhile is seen.
create function private.pro_settle(p_uid uuid) returns void language plpgsql security definer set search_path='' as $$
declare r record;
begin
 perform pg_advisory_xact_lock(hashtextextended('fitlog.ai:'||p_uid::text,0));
 if private.ai_entitled(p_uid) then return; end if;
 for r in select id from private.ai_analyses where owner_id=p_uid and status='queued' order by accepted_at,id for update loop
  perform private.ai_close(r.id,'permission_blocked','PRO_REQUIRED');
 end loop;
end $$;

-- ---------------------------------------------------------------- what the member sees
create function private.pro_view(p_uid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with today as (select (now() at time zone 'utc')::date as day),
 counts as (
  select k.kind,jsonb_build_object('limit',private.ai_limit(k.kind),'used',private.ai_used(p_uid,k.kind,t.day),
    'remaining',greatest(private.ai_limit(k.kind)-private.ai_used(p_uid,k.kind,t.day),0)) as c
   from today t,(values('text'),('photo')) k(kind))
 select jsonb_build_object('entitlement',private.pro_entitlement(p_uid),
  'allowance',jsonb_build_object('day',t.day,'resetsAt',(t.day+1)::timestamp at time zone 'utc',
    'text',(select c from counts where kind='text'),'photo',(select c from counts where kind='photo')))
 from today t
$$;

create function private.pro_status() returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();
begin
 perform private.ai_expire(uid);
 return private.pro_view(uid);
end $$;

-- ---------------------------------------------------------------- the store (service role)
-- One verified answer from the store adapter. p_event_id is the store's delivery (notifications only); p_user is the signed-in
-- member of a purchase or restore, never taken from the answer.
create function private.store_apply(p jsonb,p_event_id text,p_user uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_provider text:=p->>'provider';v_id text:=p->>'purchaseId';v_state text:=p->>'state';
 v_as_of timestamptz;v_account uuid;held private.store_purchases;changed boolean:=false;result text;ref text;
begin
 if jsonb_typeof(p) is distinct from 'object'
   or exists(select 1 from jsonb_object_keys(p) k where k not in
     ('provider','purchaseId','accountId','state','trial','expiresAt','graceUntil','willRenew','asOf'))
   or v_provider is null or v_id is null or v_state is null or p->>'asOf' is null
   or jsonb_typeof(p->'trial') is distinct from 'boolean' or jsonb_typeof(p->'willRenew') is distinct from 'boolean'
   or (p_event_id is not null and length(p_event_id) not between 1 and 200) then
  raise exception 'Invalid store answer' using errcode='22023';
 end if;
 v_as_of:=(p->>'asOf')::timestamptz;
 -- A time far ahead would freeze the purchase against every later answer.
 if v_as_of>now()+interval '5 minutes' then raise exception 'Invalid store time' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('fitlog.store:'||v_provider||':'||v_id,0));
 -- A second delivery of an event does nothing. A failure below takes this row back with it, so the store's retry is heard.
 if p_event_id is not null then
  insert into private.webhook_events(provider,event_id,status,applied) values(v_provider,p_event_id,v_state,true)
   on conflict do nothing;
  if not found then return jsonb_build_object('outcome','duplicate','status',null); end if;
 end if;
 if p_user is not null and not exists(select 1 from public.profiles where id=p_user and status='active') then
  return jsonb_build_object('outcome','account_unavailable','status',null);
 end if;
 -- The account the store names, while it exists: one that is not active keeps its purchase (and gets nothing from it until it
 -- is), so nobody else can take it. An erased account's can be claimed again.
 select id into v_account from public.profiles where id=(p->>'accountId')::uuid;
 select * into held from private.store_purchases where provider=v_provider and purchase_id=v_id for update;
 if not found then
  insert into private.store_purchases(provider,purchase_id,state,trial,expires_at,grace_until,will_renew,as_of)
   values(v_provider,v_id,v_state,(p->>'trial')::boolean,(p->>'expiresAt')::timestamptz,(p->>'graceUntil')::timestamptz,
    (p->>'willRenew')::boolean,v_as_of) returning * into held;
  changed:=true;
 -- Only a newer answer replaces the one held. Two stamped alike: the refund wins, and anything settled beats 'pending'.
 elsif v_as_of>held.as_of or (v_as_of=held.as_of and held.state<>'revoked'
   and (v_state='revoked' or (held.state='pending' and v_state<>'pending'))) then
  -- A store may stamp every read, so a later time alone is not a change.
  changed:=(held.state,held.trial,held.expires_at,held.grace_until,held.will_renew) is distinct from
    (v_state,(p->>'trial')::boolean,(p->>'expiresAt')::timestamptz,(p->>'graceUntil')::timestamptz,(p->>'willRenew')::boolean);
  update private.store_purchases set state=v_state,trial=(p->>'trial')::boolean,expires_at=(p->>'expiresAt')::timestamptz,
    grace_until=(p->>'graceUntil')::timestamptz,will_renew=(p->>'willRenew')::boolean,as_of=v_as_of,
    updated_at=case when changed then now() else updated_at end
   where id=held.id returning * into held;
 end if;
 -- One account for one purchase, set once: the store's, else the member who verifies it.
 if held.owner_id is null and coalesce(v_account,p_user) is not null then
  update private.store_purchases set owner_id=coalesce(v_account,p_user),updated_at=now() where id=held.id returning * into held;
  changed:=true;
 end if;
 result:=case when p_user is not null and held.owner_id is distinct from p_user then 'conflict'
   when changed then 'applied' else 'unchanged' end;
 -- A member asking again cannot fill the table: an unchanged restore leaves no record, a conflict only its first.
 ref:=encode(sha256(convert_to(v_provider||':'||v_id,'UTF8')),'hex');
 if p_event_id is not null or result='applied' or (result='conflict' and (changed or not exists(
    select 1 from private.store_events where purchase_ref=ref and outcome='conflict'))) then
  insert into private.store_events(provider,event_id,purchase_ref,state,as_of,outcome)
   values(v_provider,p_event_id,ref,v_state,v_as_of,result);
 end if;
 if held.owner_id is not null then
  perform private.pro_settle(held.owner_id);
  -- Once for each purchase, whatever delivers it: the operation ID is the purchase's own.
  if held.state in ('active','grace') and (held.expires_at>now() or held.grace_until>now()) then
   perform private.analytics_try('purchase_verified',held.owner_id,private.derived_uuid('purchase:'||v_provider||':'||v_id));
  end if;
 end if;
 return jsonb_build_object('outcome',result,
  'status',case when p_user is not null and result<>'conflict' then private.pro_view(p_user) end);
end $$;

-- ---------------------------------------------------------------- the operator path (service role)
create function private.pro_note(p_user uuid,p_action text,p_expires_at timestamptz,p_reason text,p_operator text) returns jsonb
 language plpgsql volatile security definer set search_path='' as $$
declare v_reason text:=btrim(p_reason);v_operator text:=btrim(p_operator);
begin
 if v_reason is null or length(v_reason) not between 3 and 200 or v_operator is null or length(v_operator) not between 1 and 100 then
  raise exception 'Say why (3 to 200 characters) and who' using errcode='22023';
 end if;
 if not exists(select 1 from public.profiles where id=p_user) then raise exception 'Unknown account' using errcode='22023'; end if;
 if p_action='grant' and (p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '366 days') then
  raise exception 'A grant ends within 366 days' using errcode='22023';
 end if;
 insert into private.pro_grants(user_id,action,expires_at,reason,operator_label)
  values(p_user,p_action,p_expires_at,v_reason,v_operator);
 if p_action='revoke' then perform private.pro_settle(p_user); end if;
 return private.pro_entitlement(p_user);
end $$;

-- ---------------------------------------------------------------- what was already there
-- Analyses accepted before this migration keep their place in their own day.
insert into private.ai_allowance_events(owner_id,analysis_id,kind,usage_day,event)
 select owner_id,id,kind,usage_day,'reserve' from private.ai_analyses;
insert into private.ai_allowance_events(owner_id,analysis_id,kind,usage_day,event)
 select owner_id,id,kind,usage_day,'consume' from private.ai_analyses
  where allowance='consumed' or (allowance='released' and dispatched_at is not null);
insert into private.ai_allowance_events(owner_id,analysis_id,kind,usage_day,event)
 select owner_id,id,kind,usage_day,'release' from private.ai_analyses where allowance='released';
update private.ai_analyses set billed_before=true where status in ('queued','processing') and allowance='consumed';

-- The test list's accounts keep access for 30 days, as grants; the list and its route are removed.
insert into private.pro_grants(user_id,action,expires_at,reason,operator_label)
 select user_id,'grant',now()+interval '30 days','Moved from the AI-3 test account list','migration' from private.ai_testers;
drop function public.ai_tester_set_v1(uuid,boolean);
delete from private.personal_entities where entity='ai_testers';
drop table private.ai_testers;

update private.personal_entities set omit_columns=array_append(omit_columns,'billed_before') where entity='ai_analyses';
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('pro_grants','private.pro_grants','user_id','export','purge',5,null,array['id','operator_label'],'Pro access given by an operator: until when and why.'),
 ('store_purchases','private.store_purchases','owner_id','export','purge',5,null,array['id','purchase_id'],'The member''s store subscription as last verified.'),
 ('ai_allowance_events','private.ai_allowance_events','owner_id','export','purge',5,null,array['id'],'The member''s daily AI analysis counts.');

-- ---------------------------------------------------------------- grants
revoke all on function private.pro_entitlement(uuid),private.ai_limit(text),private.ai_used(uuid,text,date),private.pro_settle(uuid),
 private.pro_view(uuid),private.pro_status(),private.store_apply(jsonb,text,uuid),private.pro_note(uuid,text,timestamptz,text,text)
 from public,anon,authenticated;
grant execute on function private.pro_status() to authenticated;
grant execute on function private.store_apply(jsonb,text,uuid),private.pro_note(uuid,text,timestamptz,text,text) to service_role;

create function public.pro_status_v1() returns jsonb language sql volatile security invoker set search_path='' as $$select private.pro_status()$$;
create function public.store_apply_v1(p_purchase jsonb,p_event_id text default null,p_user uuid default null) returns jsonb language sql volatile security invoker set search_path='' as $$select private.store_apply(p_purchase,p_event_id,p_user)$$;
create function public.pro_grant_v1(p_user uuid,p_expires_at timestamptz,p_reason text,p_operator text) returns jsonb language sql volatile security invoker set search_path='' as $$select private.pro_note(p_user,'grant',p_expires_at,p_reason,p_operator)$$;
create function public.pro_revoke_v1(p_user uuid,p_reason text,p_operator text) returns jsonb language sql volatile security invoker set search_path='' as $$select private.pro_note(p_user,'revoke',null,p_reason,p_operator)$$;
revoke all on function public.pro_status_v1(),public.store_apply_v1(jsonb,text,uuid),public.pro_grant_v1(uuid,timestamptz,text,text),
 public.pro_revoke_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function public.pro_status_v1() to authenticated;
grant execute on function public.store_apply_v1(jsonb,text,uuid),public.pro_grant_v1(uuid,timestamptz,text,text),
 public.pro_revoke_v1(uuid,text,text) to service_role;
