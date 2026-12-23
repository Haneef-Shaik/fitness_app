-- PL-6: push (PRD 19.3, 22.1; architecture 003 3.10). MB-7 writes one generic push per inbox notice to private.push_outbox
-- (20261215090100). This adds the phones it can go to, one delivery per phone, and the two service-role calls the push adapter
-- (supabase/functions/push-dispatch-v1) makes: claim what is due, and report what the provider answered.
--
-- A device token is personal data. It lives in a private table with no grant to any client role and no staff path: a member
-- registers and removes their own through two RPCs and can read none. It is tied to the sign-in that registered it, so a sign-out
-- on any device, "sign out the others" and an account deletion request (which ends every session) remove it in the database, with
-- no help from the phone. A push never carries content: a claim returns the token, the generic copy key and the destination only.

create table private.push_tokens (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 session_id uuid not null unique references auth.sessions(id) on delete cascade,
 token text not null unique check(token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$'),
 platform text not null check(platform in ('android','ios')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index push_tokens_owner on private.push_tokens(owner_id,updated_at desc);
alter table private.push_tokens enable row level security;
revoke all on private.push_tokens from public,anon,authenticated;

-- One delivery per notice per phone. `queued` waits to be sent; `sending` is claimed; `ticketed` was accepted and waits for the
-- provider's receipt; `delivered`, `failed` and `expired` are final. `claim_id` is the claim a report must name.
create table private.push_deliveries (
 id uuid primary key default gen_random_uuid(),
 push_id uuid not null references private.push_outbox(id) on delete cascade,
 token_id uuid not null references private.push_tokens(id) on delete cascade,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 status text not null default 'queued' check(status in ('queued','sending','ticketed','delivered','failed','expired')),
 attempts integer not null default 0 check(attempts>=0),
 run_after timestamptz not null default now(),
 claim_id uuid,
 claimed_at timestamptz,
 ticket_id text check(length(ticket_id) between 1 and 200),
 reason text check(reason ~ '^[A-Z][A-Z0-9_]{1,63}$'),
 expires_at timestamptz not null default now()+interval '24 hours',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(push_id,token_id)
);
create index push_deliveries_due on private.push_deliveries(run_after,created_at,id) where status in ('queued','sending','ticketed');
create index push_deliveries_token on private.push_deliveries(token_id);
create index push_deliveries_owner on private.push_deliveries(owner_id);
alter table private.push_deliveries enable row level security;
revoke all on private.push_deliveries from public,anon,authenticated;

-- Fan out when the notice is written, so a phone registered later never gets an old notice and the outbox rows captured before
-- this migration are never sent. No registered phone (notifications denied, or signed out) means no delivery: the inbox has it.
create function private.push_fan_out() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.push_deliveries(push_id,token_id,owner_id)
  -- Locked, so a token removed while this runs is skipped instead of failing the notice that is being written.
  select new.id,t.id,new.owner_id from private.push_tokens t where t.owner_id=new.owner_id for key share of t;
 return new;
end $$;
revoke all on function private.push_fan_out() from public,anon,authenticated;
create trigger push_outbox_fan_out after insert on private.push_outbox for each row execute function private.push_fan_out();

-- Registers this sign-in's phone. A token already held by another account is removed first (with its queued pushes), so a
-- phone that changes account never receives the old account's notices. At most ten phones per account; the oldest go.
create function private.push_token_register(p_token text,p_platform text) returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();sid uuid;kept uuid;
begin
 -- member_active also refuses a token whose sign-in has ended, so the session below is a live one of this account.
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 sid:=(select auth.jwt()->>'session_id')::uuid;
 if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$' or p_platform is null or p_platform not in ('android','ios') then
  raise exception 'Invalid push registration' using errcode='22023';
 end if;
 delete from private.push_tokens t where (t.token=p_token and t.owner_id<>uid) or (t.session_id=sid and t.token<>p_token);
 insert into private.push_tokens as t(owner_id,session_id,token,platform) values(uid,sid,p_token,p_platform)
  on conflict(token) do update set session_id=excluded.session_id,platform=excluded.platform,updated_at=now() where t.owner_id=excluded.owner_id
  returning t.id into kept;
 if kept is null then raise exception 'This phone is being registered to another account; try again' using errcode='PT409'; end if;
 delete from private.push_tokens where id in (select x.id from private.push_tokens x where x.owner_id=uid order by (x.id=kept) desc,x.updated_at desc,x.id offset 10);
 return true;
end $$;

-- Removes this sign-in's phone (the app calls it when notification permission is found denied). False when none was stored.
create function private.push_token_unregister() returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Active account required' using errcode='42501'; end if;
 delete from private.push_tokens t where t.owner_id=uid and t.session_id::text=(select auth.jwt()->>'session_id');
 return found;
end $$;
revoke all on function private.push_token_register(text,text),private.push_token_unregister() from public,anon;
grant execute on function private.push_token_register(text,text),private.push_token_unregister() to authenticated;
create function public.push_device_register_v1(p_token text,p_platform text) returns boolean language sql security invoker set search_path='' as $$select private.push_token_register(p_token,p_platform)$$;
create function public.push_device_unregister_v1() returns boolean language sql security invoker set search_path='' as $$select private.push_token_unregister()$$;
revoke all on function public.push_device_register_v1(text,text),public.push_device_unregister_v1() from public,anon;
grant execute on function public.push_device_register_v1(text,text),public.push_device_unregister_v1() to authenticated;

-- What the worker may send now. First it settles what cannot be sent: a claim nobody reported for five minutes goes back to the
-- queue (a repeat of a generic push is harmless; after four attempts it fails), a notice older than a day is expired rather than
-- sent late, and an account that is not active receives nothing. Returns only the token, copy key, destination and claim ids.
create function private.push_claim(p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'The limit is 1 to 100' using errcode='22023'; end if;
 update private.push_deliveries set status=case when attempts>=4 then 'failed' else 'queued' end,reason='WORKER_LOST',claim_id=null,updated_at=now()
  where status='sending' and claimed_at<=now()-interval '5 minutes';
 update private.push_deliveries set status='expired',reason='EXPIRED',updated_at=now() where status='queued' and expires_at<=now();
 update private.push_deliveries d set status='failed',reason='ACCOUNT_INACTIVE',updated_at=now()
  from public.profiles p where p.id=d.owner_id and p.status<>'active' and d.status='queued';
 with due as (
  select d.id from private.push_deliveries d where d.status='queued' and d.run_after<=now()
   order by d.run_after,d.created_at,d.id for update skip locked limit p_limit
 ),taken as (
  update private.push_deliveries d set status='sending',attempts=d.attempts+1,claim_id=gen_random_uuid(),claimed_at=now(),updated_at=now()
   from due where d.id=due.id returning d.id,d.claim_id,d.token_id,d.push_id,d.run_after,d.created_at
 )
 select coalesce(jsonb_agg(jsonb_build_object('deliveryId',k.id,'claimId',k.claim_id,'token',t.token,'copyKey',o.copy_key,'destination',o.destination)
   order by k.run_after,k.created_at,k.id),'[]'::jsonb) into claimed
  from taken k join private.push_tokens t on t.id=k.token_id join private.push_outbox o on o.id=k.push_id;
 return jsonb_build_object('messages',claimed);
end $$;

-- Tickets whose receipt is due (fifteen minutes after sending, then every fifteen minutes). One whose receipt never came within a
-- day of sending is closed. `claimed_at` stays the time of the send.
create function private.push_receipts_claim(p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
 if p_limit is null or p_limit not between 1 and 1000 then raise exception 'The limit is 1 to 1000' using errcode='22023'; end if;
 update private.push_deliveries set status='expired',reason='RECEIPT_UNAVAILABLE',updated_at=now()
  where status='ticketed' and claimed_at<=now()-interval '24 hours';
 with due as (
  select d.id from private.push_deliveries d where d.status='ticketed' and d.run_after<=now()
   order by d.run_after,d.id for update skip locked limit p_limit
 ),taken as (
  update private.push_deliveries d set claim_id=gen_random_uuid(),run_after=now()+interval '15 minutes',updated_at=now()
   from due where d.id=due.id returning d.id,d.claim_id,d.ticket_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('deliveryId',id,'claimId',claim_id,'ticketId',ticket_id) order by id),'[]'::jsonb) into claimed from taken;
 return jsonb_build_object('receipts',claimed);
end $$;

-- The provider's answer for one claim. Only the claim that holds the delivery may report. `device_gone` removes the phone (and
-- with it every delivery to it); it is the only answer that does. `retry` waits 1, 5, then 30 minutes; the fourth attempt is the
-- last. A report that no longer applies answers applied=false and changes nothing.
create function private.push_report(p_delivery uuid,p_claim uuid,p_outcome jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.push_deliveries;o text:=p_outcome->>'outcome';code text:=p_outcome->>'code';ticket text:=p_outcome->>'ticketId';
begin
 -- Token first, then delivery: the order a sign-out takes them in, so the two cannot deadlock.
 perform 1 from private.push_tokens t where t.id=(select x.token_id from private.push_deliveries x where x.id=p_delivery) for update;
 select * into d from private.push_deliveries where id=p_delivery for update;
 if not found or d.claim_id is distinct from p_claim or d.status not in ('sending','ticketed') then return jsonb_build_object('applied',false); end if;
 if o is null or o not in ('ticket','delivered','device_gone','rejected','retry')
  or (o='ticket' and (ticket is null or length(ticket) not between 1 and 200))
  or (o in ('rejected','retry') and (code is null or code !~ '^[A-Z][A-Z0-9_]{1,63}$')) then
  raise exception 'Unknown push outcome' using errcode='22023';
 end if;
 if (o='ticket' and d.status<>'sending') or (o='delivered' and d.status<>'ticketed') then return jsonb_build_object('applied',false); end if;
 if o='device_gone' then
  delete from private.push_tokens where id=d.token_id;
 elsif o='ticket' then
  update private.push_deliveries set status='ticketed',ticket_id=ticket,reason=null,claim_id=null,claimed_at=now(),run_after=now()+interval '15 minutes',updated_at=now() where id=d.id;
 elsif o='delivered' then
  update private.push_deliveries set status='delivered',reason=null,claim_id=null,updated_at=now() where id=d.id;
 elsif o='rejected' then
  update private.push_deliveries set status='failed',reason=code,claim_id=null,updated_at=now() where id=d.id;
 elsif d.attempts>=4 then
  update private.push_deliveries set status='failed',reason='RETRIES_EXHAUSTED',claim_id=null,updated_at=now() where id=d.id;
 else
  update private.push_deliveries set status='queued',reason=code,ticket_id=null,claim_id=null,updated_at=now(),
   run_after=now()+make_interval(secs=>case d.attempts when 1 then 60 when 2 then 300 else 1800 end) where id=d.id;
 end if;
 return jsonb_build_object('applied',true);
end $$;
revoke all on function private.push_claim(integer),private.push_receipts_claim(integer),private.push_report(uuid,uuid,jsonb) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.push_claim(integer),private.push_receipts_claim(integer),private.push_report(uuid,uuid,jsonb) to service_role;
create function public.push_claim_v1(p_limit integer default 100) returns jsonb language sql security invoker set search_path='' as $$select private.push_claim(p_limit)$$;
create function public.push_receipts_claim_v1(p_limit integer default 1000) returns jsonb language sql security invoker set search_path='' as $$select private.push_receipts_claim(p_limit)$$;
create function public.push_report_v1(p_delivery uuid,p_claim uuid,p_outcome jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.push_report(p_delivery,p_claim,p_outcome)$$;
revoke all on function public.push_claim_v1(integer),public.push_receipts_claim_v1(integer),public.push_report_v1(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.push_claim_v1(integer),public.push_receipts_claim_v1(integer),public.push_report_v1(uuid,uuid,jsonb) to service_role;

-- Registered for export and erasure (MB-7). A token is a technical address, not a record of the member, so it is not exported;
-- erasure removes both (they also leave with the sessions the deletion request ends).
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('push_deliveries','private.push_deliveries','owner_id','exclude','purge',3,null,'{}','Send state of generic pushes; the notices they point at are exported.'),
 ('push_tokens','private.push_tokens','owner_id','exclude','purge',4,null,'{}','Push addresses of signed-in phones; a technical identifier, removed at sign-out and erasure.');
