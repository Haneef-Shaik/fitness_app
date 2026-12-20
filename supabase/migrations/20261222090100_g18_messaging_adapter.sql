-- G18.api part 2: the messaging adapter (PRD 14.2; architecture 003 3.5, 3.10, 4.11). A registry of approved templates, one dispatch
-- record per logical key, a purpose guard that fails closed, a dispatch that is committed before any provider call, ambiguous
-- provider answers held for reconciliation (never resent blind), and monotonic, deduplicated status events. The only provider is a
-- capturing TEST provider: no real send, account or cost exists. Nothing here reads a member's personal data; a message is built
-- from the gym's register row and a few operational variables, and a health-shaped variable name is refused.

-- 1. Approved templates. Purpose and authorisation basis are part of the template, not of the request.
create table private.message_templates (
 purpose text not null check(purpose in ('invite','receipt','renewal','exit_followup','marketing')),
 language text not null check(language ~ '^[a-z]{2}$'),
 version integer not null check(version>=1),
 class text not null check(class in ('utility','marketing')),
 provider_template_id text not null check(provider_template_id ~ '^[A-Z0-9_]{3,60}$'),
 body text not null check(length(body) between 10 and 600),
 variables text[] not null,
 authorization_basis text not null check(authorization_basis in ('utility_enrollment_notice','member_marketing_opt_in')),
 active boolean not null default true,
 created_at timestamptz not null default now(),
 primary key(purpose,language,version),
 check((class='utility')=(authorization_basis='utility_enrollment_notice'))
);
alter table private.message_templates enable row level security;
revoke all on private.message_templates from public,anon,authenticated;
-- An approved template's copy and variables never change: a new version is a new row. Only `active` may be switched off.
create function private.guard_message_templates() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and (to_jsonb(new)-'active')=(to_jsonb(old)-'active') then return new; end if;
 raise exception 'Approved templates are not edited or deleted; add a version' using errcode='42501';
end $$;
revoke all on function private.guard_message_templates() from public,anon,authenticated;
create trigger message_templates_guard before update or delete on private.message_templates for each row execute function private.guard_message_templates();
-- The copy carries no health detail and no marketing text (PRD 14.2). English only for now; a language is a new row.
insert into private.message_templates(purpose,language,version,class,provider_template_id,body,variables,authorization_basis) values
 ('invite','en',1,'utility','FITLOG_INVITE_EN_V1','{gym_name} invited you to join on FitLog. Open the app and enter code {code}. It works for 7 days. If this is not for you, ignore this message.',array['gym_name','code'],'utility_enrollment_notice'),
 ('receipt','en',1,'utility','FITLOG_RECEIPT_EN_V1','{gym_name} received your payment of Rs {amount}. Receipt number {receipt_number}.',array['gym_name','amount','receipt_number'],'utility_enrollment_notice'),
 ('renewal','en',1,'utility','FITLOG_RENEWAL_EN_V1','Your {gym_name} membership runs to {end_date}. Please renew at the front desk to keep your place.',array['gym_name','end_date'],'utility_enrollment_notice'),
 ('exit_followup','en',1,'utility','FITLOG_EXIT_EN_V1','{gym_name}: your membership ended on {end_date}. You are welcome to speak to the front desk about your options.',array['gym_name','end_date'],'utility_enrollment_notice');

-- 2. The purpose guard. It decides from the purpose, the template's class and where the number came from, and it fails closed: an
-- unknown or missing value is refused. Marketing is refused for a number the gym supplied (the first rule) and, until a member
-- marketing opt-in is recorded somewhere (none exists), for every number.
create function private.message_purpose_guard(p_purpose text,p_class text,p_source text) returns void language plpgsql immutable set search_path='' as $$
declare purpose_class text:=case p_purpose when 'invite' then 'utility' when 'receipt' then 'utility' when 'renewal' then 'utility' when 'exit_followup' then 'utility' when 'marketing' then 'marketing' end;
begin
 if purpose_class is null or p_class is null or p_class not in ('utility','marketing') or p_source is null or p_source not in ('gym_supplied','member_verified','member_marketing_opt_in') then
  raise exception 'The message purpose is not recognised' using errcode='42501',hint='message_purpose_unknown';
 end if;
 if (purpose_class='marketing' or p_class='marketing') and p_source='gym_supplied' then
  raise exception 'No marketing message goes to a number a gym supplied' using errcode='42501',hint='marketing_to_gym_number';
 end if;
 if purpose_class='marketing' or p_class='marketing' then
  raise exception 'Marketing messages are not sent: no member opt-in is recorded' using errcode='42501',hint='marketing_unavailable';
 end if;
end $$;
revoke all on function private.message_purpose_guard(text,text,text) from public,anon,authenticated;

-- 3. Dispatch records. One row per logical key (for an invite the invite id; for a renewal gym/member/membership/purpose/offset).
-- `held` is an ambiguous provider answer waiting for reconciliation. The provider's idempotency key (`dispatch_id`) is assigned when
-- the dispatch is committed, before any provider call, and reused by every retry.
create table private.message_dispatches (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid,
 purpose text not null,
 template_language text not null,
 template_version integer not null,
 logical_key text not null unique check(length(logical_key) between 3 and 300),
 recipient text check(recipient ~ '^\+[1-9][0-9]{7,14}$'),
 recipient_source text not null check(recipient_source in ('gym_supplied','member_verified','member_marketing_opt_in')),
 channel text not null default 'sms' check(channel in ('sms','whatsapp')),
 provider text not null default 'test' check(provider='test'),
 body text not null,
 status text not null default 'queued' check(status in ('queued','dispatching','held','sent','delivered','failed','suppressed','cancelled')),
 reason text check(reason is null or reason ~ '^[A-Z][A-Z0-9_]{1,63}$'),
 attempts integer not null default 0 check(attempts>=0),
 max_attempts integer not null default 3 check(max_attempts between 1 and 10),
 run_after timestamptz not null default now(),
 dispatch_id uuid unique,
 provider_message_id text,
 cost_paise integer not null default 0 check(cost_paise>=0),
 dispatched_at timestamptz,
 held_at timestamptz,
 sent_at timestamptz,
 delivered_at timestamptz,
 failed_at timestamptz,
 last_event_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(purpose,template_language,template_version) references private.message_templates(purpose,language,version),
 check(status not in ('dispatching','held','sent','delivered') or dispatch_id is not null),
 check(recipient is not null or status='suppressed')
);
create index message_dispatches_queue on private.message_dispatches(run_after,created_at,id) where status='queued';
create index message_dispatches_gym on private.message_dispatches(gym_id,created_at desc);
create index message_dispatches_member on private.message_dispatches(gym_id,member_id);
alter table private.message_dispatches enable row level security;
revoke all on private.message_dispatches from public,anon,authenticated;
create trigger message_dispatches_touch before update on private.message_dispatches for each row execute function private.touch_updated_at();
-- An invite message carries the sign-up code. It is dropped from the row the moment the message reaches any final state.
create function private.message_scrub_invite() returns trigger language plpgsql set search_path='' as $$
begin
 if new.purpose='invite' and new.status in ('sent','delivered','failed','suppressed','cancelled') then new.body:='[removed after dispatch]'; end if;
 return new;
end $$;
revoke all on function private.message_scrub_invite() from public,anon,authenticated;
create trigger message_dispatches_scrub before update on private.message_dispatches for each row execute function private.message_scrub_invite();

-- Provider callbacks, deduplicated on (provider, event id): a repeated delivery of the same event does nothing (PRD 14.2; 003 4.11).
create table private.webhook_events (
 provider text not null check(provider ~ '^[a-z][a-z0-9_]{1,30}$'),
 event_id text not null check(length(event_id) between 1 and 200),
 dispatch_id uuid,
 status text,
 event_time timestamptz,
 applied boolean not null default false,
 received_at timestamptz not null default now(),
 primary key(provider,event_id)
);
alter table private.webhook_events enable row level security;
revoke all on private.webhook_events from public,anon,authenticated;

-- 4. The capturing TEST provider: what a provider would have accepted, by the idempotency key. Local and CI only; the dispatch table
-- accepts no other provider name, so a deployed configuration cannot send through anything else until a later goal adds one.
create table private.test_provider_messages (
 dispatch_id uuid primary key,
 to_phone text not null,
 body text not null,
 provider_message_id text not null,
 accepted_at timestamptz not null default now()
);
alter table private.test_provider_messages enable row level security;
revoke all on private.test_provider_messages from public,anon,authenticated;

-- `scenario`: accept | reject | transient | ambiguous_accepted (accepted, but the answer was lost) | ambiguous_lost (not accepted, answer lost).
-- Sending the same key twice captures once, like a provider that honours an idempotency key.
create function private.test_provider_send(p_dispatch uuid,p_to text,p_body text,p_scenario text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid text;
begin
 if p_scenario is null or p_scenario not in ('accept','reject','transient','ambiguous_accepted','ambiguous_lost') then raise exception 'Unknown test scenario' using errcode='22023'; end if;
 if p_scenario in ('accept','ambiguous_accepted') then
  insert into private.test_provider_messages(dispatch_id,to_phone,body,provider_message_id) values(p_dispatch,p_to,p_body,'TEST-'||replace(p_dispatch::text,'-','')) on conflict(dispatch_id) do nothing;
  select provider_message_id into pid from private.test_provider_messages where dispatch_id=p_dispatch;
  if p_scenario='accept' then return jsonb_build_object('outcome','accepted','providerMessageId',pid); end if;
  return jsonb_build_object('outcome','unknown');
 end if;
 if p_scenario='reject' then return jsonb_build_object('outcome','rejected','code','NUMBER_REFUSED'); end if;
 if p_scenario='transient' then return jsonb_build_object('outcome','transient_error','code','PROVIDER_BUSY'); end if;
 return jsonb_build_object('outcome','unknown');
end $$;
revoke all on function private.test_provider_send(uuid,text,text,text) from public,anon,authenticated;
create function private.test_provider_lookup(p_dispatch uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('found',true,'providerMessageId',provider_message_id) from private.test_provider_messages where dispatch_id=p_dispatch),jsonb_build_object('found',false))
$$;
revoke all on function private.test_provider_lookup(uuid) from public,anon,authenticated;

-- A member's choice about utility messages other than the invite (receipts, renewal reminders, exit follow-up). On by default; the member
-- turns it off from their gym permissions (G18.api `gym_utility_set_v1`). Suppression is checked at enqueue and again at dispatch.
create table private.gym_member_prefs (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 utility_messages boolean not null default true,
 updated_at timestamptz not null default now(),
 primary key(gym_id,member_id),
 foreign key(gym_id,member_id) references public.gym_members(gym_id,id) on delete cascade
);
alter table private.gym_member_prefs enable row level security;
revoke all on private.gym_member_prefs from public,anon,authenticated;
create function private.gym_utility_allowed(p_gym uuid,p_member uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select utility_messages from private.gym_member_prefs where gym_id=p_gym and member_id=p_member),true)
$$;
revoke all on function private.gym_utility_allowed(uuid,uuid) from public,anon,authenticated;

-- 5. Enqueue. The recipient and its source are derived here from the gym's register row; a caller never names either, so no caller
-- can describe a gym-supplied number as anything else. The purpose is checked before any lookup and again with the template's class.
create function private.message_render(p_body text,p_declared text[],p_variables jsonb) returns text language plpgsql immutable set search_path='' as $$
declare k text;v jsonb;out text:=p_body;
begin
 if p_variables is null or jsonb_typeof(p_variables)<>'object' then raise exception 'Message variables are an object' using errcode='PT422',hint='message_variables'; end if;
 perform private.assert_no_health_scope(p_variables);
 for k,v in select * from jsonb_each(p_variables) loop
  if not (k=any(p_declared)) or jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 200 or (v#>>'{}') ~ '[[:cntrl:]]' then raise exception 'A message variable is not allowed' using errcode='PT422',hint='message_variables'; end if;
 end loop;
 foreach k in array p_declared loop
  if not (p_variables ? k) then raise exception 'A message variable is missing' using errcode='PT422',hint='message_variables'; end if;
  out:=replace(out,'{'||k||'}',p_variables->>k);
 end loop;
 return out;
end $$;
revoke all on function private.message_render(text,text[],jsonb) from public,anon,authenticated;

create function private.message_enqueue(p_gym uuid,p_member uuid,p_purpose text,p_language text,p_variables jsonb,p_logical_key text) returns jsonb language plpgsql security definer set search_path='' as $$
declare mem public.gym_members;t private.message_templates;d private.message_dispatches;src text;rendered text;state text:='queued';why text;lang text:=coalesce(p_language,'en');
begin
 perform private.message_purpose_guard(p_purpose,'utility','gym_supplied');
 if p_logical_key is null or length(p_logical_key) not between 3 and 300 then raise exception 'A logical key is required' using errcode='PT422',hint='message_key'; end if;
 select * into mem from public.gym_members where id=p_member and gym_id=p_gym;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if exists(select 1 from public.gyms g where g.id=p_gym and (g.offboarded_at is not null or g.closed_at is not null)) then raise exception 'This gym is offboarded; no message is queued' using errcode='PT423'; end if;
 select * into t from private.message_templates x where x.purpose=p_purpose and x.language=lang and x.active order by x.version desc limit 1;
 if not found then raise exception 'No approved template for this purpose and language' using errcode='PT422',hint='message_template'; end if;
 src:=case when mem.linked_user_id is not null and exists(select 1 from auth.users u where u.id=mem.linked_user_id and u.phone_confirmed_at is not null and mem.phone='+'||regexp_replace(coalesce(u.phone,''),'[^0-9]','','g')) then 'member_verified' else 'gym_supplied' end;
 perform private.message_purpose_guard(p_purpose,t.class,src);
 rendered:=private.message_render(t.body,t.variables,p_variables);
 if mem.phone is null then state:='suppressed';why:='NO_PHONE';
 elsif p_purpose<>'invite' and mem.linked_user_id is not null and not private.gym_utility_allowed(p_gym,p_member) then state:='suppressed';why:='OPTED_OUT';
 end if;
 insert into private.message_dispatches(gym_id,member_id,purpose,template_language,template_version,logical_key,recipient,recipient_source,body,status,reason)
  values(p_gym,p_member,p_purpose,t.language,t.version,p_logical_key,mem.phone,src,rendered,state,why)
  on conflict(logical_key) do nothing returning * into d;
 if d.id is null then
  select * into d from private.message_dispatches where logical_key=p_logical_key;
  if d.gym_id<>p_gym or d.member_id is distinct from p_member or d.purpose<>p_purpose then raise exception 'This logical key belongs to another message' using errcode='PT409',hint='message_key_reused'; end if;
  return jsonb_build_object('id',d.id,'status',d.status,'duplicate',true);
 end if;
 return jsonb_build_object('id',d.id,'status',d.status,'duplicate',false);
end $$;
revoke all on function private.message_enqueue(uuid,uuid,text,text,jsonb,text) from public,anon,authenticated;

-- 6. The worker side (service role only). `message_claim` commits the dispatch (status, attempt and the provider's idempotency key)
-- before a provider is called; a dispatch whose worker never reported is held, not resent. `message_report` records the provider's
-- answer: accepted, rejected for good, transient (retry at 1, 5 and 30 minutes, at most three attempts) or unknown (held).
create function private.message_view(d private.message_dispatches) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',d.id,'memberId',d.member_id,'purpose',d.purpose,'status',d.status,'reason',d.reason,'channel',d.channel,'provider',d.provider,
  'attempts',d.attempts,'recipientHint',case when d.recipient is null then null else '+'||repeat('*',greatest(length(d.recipient)-5,0))||right(d.recipient,4) end,
  'costPaise',d.cost_paise,'createdAt',d.created_at,'sentAt',d.sent_at,'deliveredAt',d.delivered_at,'failedAt',d.failed_at)
$$;
revoke all on function private.message_view(private.message_dispatches) from public,anon,authenticated;

create function private.message_claim(p_worker text,p_limit integer default 10) returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.message_dispatches;t private.message_templates;claimed jsonb:='[]'::jsonb;
begin
 if p_worker is null or length(p_worker) not between 1 and 100 or p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid claim' using errcode='22023'; end if;
 update private.message_dispatches set status='held',reason='WORKER_LOST',held_at=now() where status='dispatching' and dispatched_at<=now()-interval '5 minutes';
 for d in select * from private.message_dispatches where status='queued' and run_after<=now() order by run_after,created_at,id for update skip locked limit p_limit loop
  select * into t from private.message_templates where purpose=d.purpose and language=d.template_language and version=d.template_version;
  begin
   perform private.message_purpose_guard(d.purpose,t.class,d.recipient_source);
  exception when insufficient_privilege then
   update private.message_dispatches set status='failed',reason='PURPOSE_REFUSED',failed_at=now() where id=d.id;
   continue;
  end;
  if exists(select 1 from public.gyms g where g.id=d.gym_id and (g.offboarded_at is not null or g.closed_at is not null)) then
   update private.message_dispatches set status='cancelled',reason='GYM_OFFBOARDED' where id=d.id;
   continue;
  end if;
  if d.purpose<>'invite' and d.member_id is not null and not private.gym_utility_allowed(d.gym_id,d.member_id) then
   update private.message_dispatches set status='suppressed',reason='OPTED_OUT' where id=d.id;
   continue;
  end if;
  if d.attempts>=d.max_attempts then
   update private.message_dispatches set status='failed',reason='RETRIES_EXHAUSTED',failed_at=now() where id=d.id;
   continue;
  end if;
  update private.message_dispatches set status='dispatching',attempts=attempts+1,dispatch_id=coalesce(dispatch_id,gen_random_uuid()),dispatched_at=now() where id=d.id returning * into d;
  claimed:=claimed||jsonb_build_array(jsonb_build_object('id',d.id,'dispatchId',d.dispatch_id,'to',d.recipient,'body',d.body,'channel',d.channel,'providerTemplateId',t.provider_template_id,'attempt',d.attempts));
 end loop;
 return claimed;
end $$;

create function private.message_report(p_id uuid,p_dispatch uuid,p_outcome jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.message_dispatches;o text:=p_outcome->>'outcome';code text:=p_outcome->>'code';wait integer;
begin
 if p_outcome is null or jsonb_typeof(p_outcome)<>'object' or o is null or o not in ('accepted','rejected','transient_error','unknown') then raise exception 'Unknown provider outcome' using errcode='22023'; end if;
 select * into d from private.message_dispatches where id=p_id for update;
 if not found then raise exception 'Message not found' using errcode='PT404'; end if;
 if d.dispatch_id is distinct from p_dispatch then raise exception 'The dispatch key does not match this message' using errcode='PT409',hint='dispatch_key_mismatch'; end if;
 if d.status not in ('dispatching','held') then return private.message_view(d); end if;
 if code is not null and code !~ '^[A-Z][A-Z0-9_]{1,63}$' then raise exception 'Invalid provider code' using errcode='22023'; end if;
 if o='accepted' then
  update private.message_dispatches set status='sent',reason=null,provider_message_id=p_outcome->>'providerMessageId',sent_at=now(),body=case when purpose='invite' then '[removed after dispatch]' else body end where id=d.id returning * into d;
 elsif o='rejected' then
  update private.message_dispatches set status='failed',reason=coalesce(code,'PROVIDER_REJECTED'),failed_at=now(),body=case when purpose='invite' then '[removed after dispatch]' else body end where id=d.id returning * into d;
 elsif o='transient_error' then
  if d.attempts>=d.max_attempts then
   update private.message_dispatches set status='failed',reason='RETRIES_EXHAUSTED',failed_at=now(),body=case when purpose='invite' then '[removed after dispatch]' else body end where id=d.id returning * into d;
  else
   wait:=case d.attempts when 1 then 60 when 2 then 300 else 1800 end;
   update private.message_dispatches set status='queued',reason=coalesce(code,'PROVIDER_BUSY'),run_after=now()+make_interval(secs=>wait) where id=d.id returning * into d;
  end if;
 else
  update private.message_dispatches set status='held',reason='AMBIGUOUS_PROVIDER_RESULT',held_at=now() where id=d.id returning * into d;
 end if;
 return private.message_view(d);
end $$;

-- A held dispatch is settled by asking the provider about its idempotency key, never by sending again first. `p_lookup` is the
-- provider's answer ({found, providerMessageId}). Found: it was accepted. Not found: only after it has been held for the minimum age
-- (default five minutes, so a slow provider is not raced) does it go back to the queue, with the same key.
create function private.message_reconcile(p_id uuid,p_lookup jsonb,p_min_age_seconds integer default 300) returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.message_dispatches;
begin
 if p_lookup is null or jsonb_typeof(p_lookup)<>'object' or jsonb_typeof(p_lookup->'found')<>'boolean' or p_min_age_seconds is null or p_min_age_seconds<0 then raise exception 'Invalid reconciliation' using errcode='22023'; end if;
 select * into d from private.message_dispatches where id=p_id for update;
 if not found then raise exception 'Message not found' using errcode='PT404'; end if;
 if d.status<>'held' then return private.message_view(d); end if;
 if (p_lookup->>'found')::boolean then
  update private.message_dispatches set status='sent',reason=null,provider_message_id=coalesce(p_lookup->>'providerMessageId',provider_message_id),sent_at=now(),body=case when purpose='invite' then '[removed after dispatch]' else body end where id=d.id returning * into d;
 elsif d.held_at<=now()-make_interval(secs=>p_min_age_seconds) then
  update private.message_dispatches set status='queued',reason='RECONCILED_NOT_ACCEPTED',run_after=now() where id=d.id returning * into d;
 else
  update private.message_dispatches set reason='AWAITING_RECONCILIATION' where id=d.id returning * into d;
 end if;
 return private.message_view(d);
end $$;
create function private.message_reconcile_test(p_id uuid,p_min_age_seconds integer default 300) returns jsonb language plpgsql security definer set search_path='' as $$
declare key uuid;
begin
 select dispatch_id into key from private.message_dispatches where id=p_id;
 if key is null then raise exception 'Message not found' using errcode='PT404'; end if;
 return private.message_reconcile(p_id,private.test_provider_lookup(key),p_min_age_seconds);
end $$;

-- A provider's status callback, after its signature has been checked by the webhook function. Deduplicated on (provider, event id);
-- delivered is never downgraded, and a late `sent` or `failed` after `delivered` changes nothing.
create function private.message_status_event(p_provider text,p_event_id text,p_dispatch uuid,p_status text,p_event_time timestamptz default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.message_dispatches;fresh integer;cur integer;nxt integer;rank jsonb:='{"queued":0,"dispatching":1,"held":1,"sent":2,"failed":2,"delivered":3}'::jsonb;did boolean:=false;
begin
 if p_provider is distinct from 'test' or p_event_id is null or length(p_event_id) not between 1 and 200 or p_status is null or p_status not in ('sent','delivered','failed') then raise exception 'Invalid status event' using errcode='22023'; end if;
 insert into private.webhook_events(provider,event_id,dispatch_id,status,event_time) values(p_provider,p_event_id,p_dispatch,p_status,p_event_time) on conflict do nothing;
 get diagnostics fresh=row_count;
 if fresh=0 then return jsonb_build_object('duplicate',true,'applied',false); end if;
 select * into d from private.message_dispatches where dispatch_id=p_dispatch for update;
 if not found then return jsonb_build_object('duplicate',false,'applied',false,'reason','UNKNOWN_DISPATCH'); end if;
 cur:=(rank->>d.status)::integer;nxt:=(rank->>p_status)::integer;
 if d.status in ('sent','delivered','failed','held','dispatching') and (nxt>cur or (p_status='failed' and d.status in ('sent','held','dispatching'))) then
  update private.message_dispatches set status=p_status,reason=case when p_status='failed' then 'DELIVERY_FAILED' else null end,last_event_at=coalesce(p_event_time,now()),
   sent_at=case when p_status in ('sent','delivered') then coalesce(sent_at,coalesce(p_event_time,now())) else sent_at end,
   delivered_at=case when p_status='delivered' then coalesce(p_event_time,now()) else delivered_at end,
   failed_at=case when p_status='failed' then coalesce(p_event_time,now()) else failed_at end,
   body=case when purpose='invite' then '[removed after dispatch]' else body end where id=d.id returning * into d;
  did:=true;
 end if;
 update private.webhook_events set applied=did where provider=p_provider and event_id=p_event_id;
 return jsonb_build_object('duplicate',false,'applied',did,'status',d.status);
end $$;

-- Test-provider conveniences: claim, call the capturing provider and report in one go.
create function private.message_dispatch_test(p_worker text,p_limit integer,p_scenario text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e jsonb;done jsonb:='[]'::jsonb;
begin
 for e in select * from jsonb_array_elements(private.message_claim(p_worker,p_limit)) loop
  done:=done||jsonb_build_array(private.message_report((e->>'id')::uuid,(e->>'dispatchId')::uuid,private.test_provider_send((e->>'dispatchId')::uuid,e->>'to',e->>'body',p_scenario)));
 end loop;
 return done;
end $$;

revoke all on function private.message_claim(text,integer),private.message_report(uuid,uuid,jsonb),private.message_reconcile(uuid,jsonb,integer),private.message_reconcile_test(uuid,integer),
 private.message_status_event(text,text,uuid,text,timestamptz),private.message_dispatch_test(text,integer,text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.message_claim(text,integer),private.message_report(uuid,uuid,jsonb),private.message_reconcile(uuid,jsonb,integer),private.message_reconcile_test(uuid,integer),
 private.message_status_event(text,text,uuid,text,timestamptz),private.message_dispatch_test(text,integer,text),private.message_enqueue(uuid,uuid,text,text,jsonb,text),
 private.test_provider_send(uuid,text,text,text) to service_role;
create function public.message_enqueue_v1(p_gym uuid,p_member uuid,p_purpose text,p_language text,p_variables jsonb,p_logical_key text) returns jsonb language sql security invoker set search_path='' as $$select private.message_enqueue(p_gym,p_member,p_purpose,p_language,p_variables,p_logical_key)$$;
create function public.message_claim_v1(p_worker text,p_limit integer default 10) returns jsonb language sql security invoker set search_path='' as $$select private.message_claim(p_worker,p_limit)$$;
create function public.message_report_v1(p_id uuid,p_dispatch uuid,p_outcome jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.message_report(p_id,p_dispatch,p_outcome)$$;
create function public.message_reconcile_v1(p_id uuid,p_lookup jsonb,p_min_age_seconds integer default 300) returns jsonb language sql security invoker set search_path='' as $$select private.message_reconcile(p_id,p_lookup,p_min_age_seconds)$$;
create function public.message_reconcile_test_v1(p_id uuid,p_min_age_seconds integer default 300) returns jsonb language sql security invoker set search_path='' as $$select private.message_reconcile_test(p_id,p_min_age_seconds)$$;
create function public.message_status_event_v1(p_provider text,p_event_id text,p_dispatch uuid,p_status text,p_event_time timestamptz default null) returns jsonb language sql security invoker set search_path='' as $$select private.message_status_event(p_provider,p_event_id,p_dispatch,p_status,p_event_time)$$;
create function public.message_test_provider_send_v1(p_dispatch uuid,p_to text,p_body text,p_scenario text) returns jsonb language sql security invoker set search_path='' as $$select private.test_provider_send(p_dispatch,p_to,p_body,p_scenario)$$;
create function public.message_dispatch_test_v1(p_worker text,p_limit integer default 10,p_scenario text default 'accept') returns jsonb language sql security invoker set search_path='' as $$select private.message_dispatch_test(p_worker,p_limit,p_scenario)$$;
revoke all on function public.message_enqueue_v1(uuid,uuid,text,text,jsonb,text),public.message_claim_v1(text,integer),public.message_report_v1(uuid,uuid,jsonb),public.message_reconcile_v1(uuid,jsonb,integer),
 public.message_reconcile_test_v1(uuid,integer),public.message_status_event_v1(text,text,uuid,text,timestamptz),public.message_test_provider_send_v1(uuid,text,text,text),public.message_dispatch_test_v1(text,integer,text) from public,anon,authenticated;
grant execute on function public.message_enqueue_v1(uuid,uuid,text,text,jsonb,text),public.message_claim_v1(text,integer),public.message_report_v1(uuid,uuid,jsonb),public.message_reconcile_v1(uuid,jsonb,integer),
 public.message_reconcile_test_v1(uuid,integer),public.message_status_event_v1(text,text,uuid,text,timestamptz),public.message_test_provider_send_v1(uuid,text,text,text),public.message_dispatch_test_v1(text,integer,text) to service_role;

-- 7. What the owner and a manager see (PRD 14.2): status, reason, times and cost per message, never the text or a full number.
create function private.gym_messages(p_gym uuid,p_limit integer default 50) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 return jsonb_build_object('messages',coalesce((select jsonb_agg(private.message_view(x) order by x.created_at desc,x.id) from (select * from private.message_dispatches where gym_id=p_gym order by created_at desc,id limit greatest(1,least(coalesce(p_limit,50),100))) x),'[]'),
  'spendPaise',coalesce((select sum(cost_paise) from private.message_dispatches where gym_id=p_gym),0));
end $$;
revoke all on function private.gym_messages(uuid,integer) from public,anon;
grant execute on function private.gym_messages(uuid,integer) to authenticated;
create function public.gym_messages_v1(p_gym uuid,p_limit integer default 50) returns jsonb language sql security invoker set search_path='' as $$select private.gym_messages(p_gym,p_limit)$$;
revoke all on function public.gym_messages_v1(uuid,integer) from public,anon;
grant execute on function public.gym_messages_v1(uuid,integer) to authenticated;

-- 8. Registered for export and erasure (MB-7). Each holds a register phone number, so each is listed with what it keeps and why; none
-- holds a fitness field. They stay with the gym's records (the gym owns the register) and leave with the gym's own retention.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('message_dispatches','private.message_dispatches',null,'exclude','keep',null,null,'{}','Gym utility messages: the register phone number, status and cost; an invite body is dropped when the message is final. Kept with the gym record.'),
 ('gym_member_prefs','private.gym_member_prefs',null,'exclude','keep',null,null,'{}','A linked member''s utility-message on or off choice for one gym; holds no name, number or health field.'),
 ('test_provider_messages','private.test_provider_messages',null,'exclude','keep',null,null,'{}','Capture table of the local TEST provider only: what a provider would have been sent. Never holds real traffic.');
