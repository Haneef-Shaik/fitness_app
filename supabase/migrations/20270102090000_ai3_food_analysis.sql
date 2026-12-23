-- AI-3: food AI uploads, jobs, proposals and confirmation (PRD 10.1-10.3, 20.1, 21.3; FD06-FD09; AC04 AI part, AC28, NF-09;
-- architecture 003 3.4, 3.5, 3.9).
--
-- * Accept is one transaction: member, entitlement, AI permission, at most two open jobs, the allowance seam, the money
--   reservation on the AI-1 ledger, then a queued job. A refusal writes nothing and calls no model.
-- * Only the worker (service role) calls a model, and only after ai_dispatch_v1 answers 'reserved': under the analysis lock
--   it rechecks entitlement, permission, deadline and the reservation, once per dispatch ID.
-- * Raw model output (private.ai_outputs) and every proposal version (private.ai_proposals) are insert-only. A proposal is
--   not food: only ai_confirm_v1 creates meal items, once per candidate, through the same private.meal_save as manual food.
-- * A job ends within five minutes whether or not a worker runs: reads, submits and the 30-second tick expire it.
-- * Entitlement is a test-account list until G15.api replaces private.ai_entitled; the daily allowance is the seam
--   private.ai_allowance, also G15.api's.
-- * Photo input reuses the MB-6 asset flow (bucket personal-images, purpose food_photo) rather than a separate ai-inputs
--   bucket, so one quota, one signed-URL function and one erasure path cover it.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------- who may use it
create table private.ai_testers (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table private.ai_testers enable row level security;
revoke all on private.ai_testers from public,anon,authenticated;

-- G15.api replaces this with the verified trial or Pro entitlement. Until then only listed test accounts.
create function private.ai_entitled(p_uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.ai_testers t join public.profiles p on p.id=t.user_id where t.user_id=p_uid and p.status='active')
$$;

create function private.ai_consented(p_uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select c.decision='accepted' from public.consent_events c where c.owner_id=p_uid and c.purpose='ai_processing'
  order by c.recorded_at desc,c.id desc limit 1),false)
$$;

-- G15.api replaces this with the daily allowance. 'reserve' at accept (any answer but 'ok' refuses the request), 'consume' at
-- the first committed dispatch, 'release' once when an analysis ends without giving the member a result they can use.
create function private.ai_allowance(p_event text,p_uid uuid,p_analysis uuid,p_kind text,p_day date) returns text
 language sql volatile security definer set search_path='' as $$ select 'ok'::text $$;

-- The most one call of the pinned model can cost, held at accept (supabase/functions/_shared/ai/models.ts; a test keeps
-- the two equal). Never taken from a client.
create function private.ai_reservation() returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('model','claude-opus-5-6','micros',160000)
$$;

-- ---------------------------------------------------------------- tables
create table private.ai_analyses (
 id uuid primary key,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 job_id uuid not null unique references private.jobs(id),
 operation_id uuid not null unique,
 request_hash text not null,
 kind text not null check(kind in ('text','photo')),
 input_text text check(input_text is null or length(input_text) between 1 and 2000),
 asset_id uuid references public.assets(id) on delete set null,
 meal_date date not null,
 category text not null check(length(category) between 1 and 100),
 timezone text not null,
 retry_of uuid references private.ai_analyses(id) on delete set null,
 status text not null default 'queued' check(status in ('queued','processing','ready','failed','cancelled','permission_blocked')),
 failure_code text check(failure_code ~ '^[A-Z_]{3,40}$'),
 usage_day date not null,
 dispatch_id uuid not null unique,
 dispatched_at timestamptz,
 allowance text not null default 'reserved' check(allowance in ('reserved','consumed','released')),
 cancel_requested_at timestamptz,
 accepted_at timestamptz not null default now(),
 deadline timestamptz not null,
 finished_at timestamptz,
 model text,
 prompt_version text,
 cost_micros bigint not null default 0 check(cost_micros>=0),
 dismissed_at timestamptz,
 deleted_at timestamptz,
 check(kind='text' or input_text is null),
 check(kind='photo' or asset_id is null)
);
create index ai_analyses_owner on private.ai_analyses(owner_id,accepted_at desc);
create index ai_analyses_open on private.ai_analyses(deadline) where status in ('queued','processing');
create index ai_analyses_asset on private.ai_analyses(asset_id) where asset_id is not null;
alter table private.ai_analyses enable row level security;
revoke all on private.ai_analyses from public,anon,authenticated;

create table private.ai_outputs (
 analysis_id uuid primary key references private.ai_analyses(id) on delete cascade,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 dispatch_id uuid not null,
 raw text not null check(length(raw) between 2 and 40000),
 model text not null,
 prompt_version text not null,
 input_tokens integer check(input_tokens>=0),
 output_tokens integer check(output_tokens>=0),
 created_at timestamptz not null default now()
);
alter table private.ai_outputs enable row level security;
revoke all on private.ai_outputs from public,anon,authenticated;

-- Version 1 is the model's proposal with server IDs; each later version is what the member corrected and confirmed.
create table private.ai_proposals (
 analysis_id uuid not null references private.ai_analyses(id) on delete cascade,
 version integer not null check(version>=1),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 origin text not null check(origin in ('model','member')),
 candidates jsonb not null check(jsonb_typeof(candidates)='array' and jsonb_array_length(candidates)<=80 and pg_column_size(candidates)<=65536),
 created_at timestamptz not null default now(),
 primary key(analysis_id,version)
);
alter table private.ai_proposals enable row level security;
revoke all on private.ai_proposals from public,anon,authenticated;

create table private.ai_confirmations (
 analysis_id uuid not null references private.ai_analyses(id) on delete cascade,
 candidate_id uuid not null,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 meal_item_id uuid not null unique,
 corrected boolean not null,
 operation_id uuid not null,
 confirmed_at timestamptz not null default now(),
 primary key(analysis_id,candidate_id)
);
alter table private.ai_confirmations enable row level security;
revoke all on private.ai_confirmations from public,anon,authenticated;

-- What the model said and what was proposed are never edited. A row leaves only when the member deletes the analysis or
-- the account.
create function private.guard_ai_record() returns trigger language plpgsql set search_path='' as $$
begin
 raise exception 'AI results are never changed' using errcode='PT409';
end $$;
create trigger ai_outputs_unchanged before update on private.ai_outputs for each row execute function private.guard_ai_record();
create trigger ai_outputs_no_truncate before truncate on private.ai_outputs for each statement execute function private.guard_ai_record();
create trigger ai_proposals_unchanged before update on private.ai_proposals for each row execute function private.guard_ai_record();
create trigger ai_proposals_no_truncate before truncate on private.ai_proposals for each statement execute function private.guard_ai_record();

-- A food photo takes space only for someone who may send it (PRD 10.3: a refused request consumes nothing).
create function private.guard_food_photo_asset() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not private.ai_entitled(new.owner_id) then
  raise sqlstate 'PT403' using message='Food AI needs Pro',hint='PRO_REQUIRED';
 end if;
 if not private.ai_consented(new.owner_id) then
  raise sqlstate 'PT403' using message='Turn on AI processing first',hint='CONSENT_REQUIRED';
 end if;
 return new;
end $$;
create trigger assets_food_photo_gate before insert on public.assets for each row when (new.purpose='food_photo')
 execute function private.guard_food_photo_asset();

insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('ai_outputs','private.ai_outputs','owner_id','export','purge',5,null,array['dispatch_id'],'What the model answered for the member''s food.'),
 ('ai_proposals','private.ai_proposals','owner_id','export','purge',5,null,'{}','AI food proposals and the member''s corrections.'),
 ('ai_confirmations','private.ai_confirmations','owner_id','export','purge',5,null,array['operation_id'],'Which proposals became diary items.'),
 ('ai_analyses','private.ai_analyses','owner_id','export','purge',8,null,array['job_id','operation_id','request_hash','dispatch_id'],'The member''s AI food requests: text, photo reference, status and times.'),
 ('ai_testers','private.ai_testers','user_id','exclude','purge',5,null,'{}','Test-account entitlement flag.');

-- ---------------------------------------------------------------- inbox notices (PRD 10.1)
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check(kind in ('export_ready','export_failed','ai_ready','ai_failed'));
alter table public.notifications drop constraint notifications_destination_check;
alter table public.notifications add constraint notifications_destination_check check(
 destination ~ '^account/export/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or destination='account/exports'
 or destination ~ '^food/analysis/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

-- ---------------------------------------------------------------- ending an analysis
-- The one way an analysis stops. A reservation whose call was never authorized is certainly unbilled and is released. The
-- allowance is released once unless the member got a result or cancelled a call already in flight.
create function private.ai_close(p_analysis uuid,p_status text,p_code text) returns void language plpgsql security definer set search_path='' as $$
declare a private.ai_analyses;j private.jobs;give_back boolean;
begin
 select * into a from private.ai_analyses where id=p_analysis for update;
 if not found or a.status not in ('queued','processing') then return; end if;
 if a.dispatched_at is null then
  perform private.ai_spend_close(a.dispatch_id,'release',0,null,null,null);
 end if;
 give_back:=a.allowance<>'released' and ((p_status='failed' and p_code is distinct from 'NOT_FOOD')
   or (p_status in ('cancelled','permission_blocked') and a.allowance='reserved'));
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

-- The five-minute limit and lost workers, for one member (p_uid) or everyone (null). A call that may have reached the
-- provider is never sent again: it ends failed and stays charged.
create function private.ai_expire(p_uid uuid) returns integer language plpgsql security definer set search_path='' as $$
declare r record;n integer:=0;
begin
 for r in select a.id,a.status,a.deadline,j.status as job_status,j.lease_expires_at,j.id as job_id
   from private.ai_analyses a join private.jobs j on j.id=a.job_id
   where a.status in ('queued','processing') and (p_uid is null or a.owner_id=p_uid)
    and (a.deadline<=now() or (j.status='running' and j.lease_expires_at<=now()))
   order by a.accepted_at,a.id for update of a skip locked
 loop
  if r.deadline<=now() then
   perform private.ai_close(r.id,'failed','TIMEOUT');
  elsif r.status='processing' then
   perform private.ai_close(r.id,'failed','PROVIDER_UNCERTAIN');
  else
   insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code)
    select id,attempts,lease_owner,attempt_started_at,'lease_expired','LEASE_EXPIRED' from private.jobs where id=r.job_id on conflict do nothing;
   update private.jobs set status='queued',lease_owner=null,lease_expires_at=null,run_after=now(),last_error_code='LEASE_EXPIRED',
    revision=revision+1,updated_at=now() where id=r.job_id;
  end if;
  n:=n+1;
 end loop;
 return n;
end $$;

-- ---------------------------------------------------------------- what the member sees
create function private.ai_view(a private.ai_analyses) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'id',a.id,'kind',a.kind,'status',a.status,'text',a.input_text,
  'assetId',case when exists(select 1 from public.assets s where s.id=a.asset_id and s.status='active') then a.asset_id end,
  'date',a.meal_date,'category',a.category,'timezone',a.timezone,
  'acceptedAt',a.accepted_at,'finishedAt',a.finished_at,'deadline',a.deadline,
  'model',a.model,'promptVersion',a.prompt_version,'failureCode',a.failure_code,
  'cancelRequested',a.cancel_requested_at is not null and a.status='processing',
  'retryOf',a.retry_of,'dismissed',a.dismissed_at is not null,'deleted',a.deleted_at is not null,
  'proposalVersion',coalesce(p.version,0),
  'candidates',case when a.status='ready' then coalesce(p.candidates,'[]'::jsonb) else '[]'::jsonb end,
  'confirmed',coalesce((select jsonb_agg(jsonb_build_object('candidateId',c.candidate_id,'mealItemId',c.meal_item_id,'corrected',c.corrected)
    order by c.confirmed_at,c.candidate_id) from private.ai_confirmations c where c.analysis_id=a.id),'[]'::jsonb))
 from (select 1) one
 left join lateral (select x.version,x.candidates from private.ai_proposals x where x.analysis_id=a.id order by x.version desc limit 1) p on true
$$;

-- The member's row, locked for a command that changes it. A read must not come here: ai_claim skips locked rows, so a
-- status poll holding this lock would make the wake miss the job until the next tick.
create function private.ai_owned(p_id uuid,p_uid uuid) returns private.ai_analyses language plpgsql security definer set search_path='' as $$
declare a private.ai_analyses;
begin
 select * into a from private.ai_analyses where id=p_id and owner_id=p_uid for update;
 if not found then raise sqlstate 'PT404' using message='Analysis not found',hint='NOT_FOUND'; end if;
 return a;
end $$;

create function private.ai_status() returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();
begin
 perform private.ai_expire(uid);
 return jsonb_build_object('entitled',private.ai_entitled(uid),'consented',private.ai_consented(uid),
  'openJobs',(select count(*) from private.ai_analyses where owner_id=uid and status in ('queued','processing')),'maxOpenJobs',2);
end $$;

create function private.ai_consent_set(p_decision text) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();r record;
begin
 if p_decision is null or p_decision not in ('accepted','withdrawn') then raise exception 'Say accepted or withdrawn' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('fitlog.ai:'||uid::text,0));
 if private.ai_consented(uid)<>(p_decision='accepted') then
  insert into public.consent_events(owner_id,purpose,version,decision,source,recorded_at)
   values(uid,'ai_processing','ai-food-2026-12-23',p_decision,'settings',clock_timestamp());
 end if;
 if p_decision='withdrawn' then
  for r in select id,status from private.ai_analyses where owner_id=uid and status in ('queued','processing') order by accepted_at,id for update loop
   if r.status='queued' then
    perform private.ai_close(r.id,'permission_blocked','CONSENT_REQUIRED');
   else
    update private.ai_analyses set cancel_requested_at=coalesce(cancel_requested_at,now()) where id=r.id;
   end if;
  end loop;
 end if;
 return private.ai_status();
end $$;

-- ---------------------------------------------------------------- accept
create function private.ai_accept(p_uid uuid,p_id uuid,p_operation uuid,p_hash text,p_kind text,p_text text,p_asset uuid,
 p_date date,p_category text,p_zone text,p_retry_of uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 a private.ai_analyses;day date:=(now() at time zone 'utc')::date;dispatch uuid:=gen_random_uuid();
 held jsonb:=private.ai_reservation();reserved text;jid uuid;due timestamptz:=now()+interval '5 minutes';
begin
 -- One lock per member: the open-job limit and the replay check cannot race with another submit.
 perform pg_advisory_xact_lock(hashtextextended('fitlog.ai:'||p_uid::text,0));
 select * into a from private.ai_analyses where operation_id=p_operation;
 if found then
  if a.owner_id<>p_uid or a.request_hash<>p_hash then raise exception 'Operation ID reused with different input' using errcode='22023'; end if;
  return private.ai_view(a);
 end if;
 if not private.ai_entitled(p_uid) then raise sqlstate 'PT403' using message='Food AI needs Pro',hint='PRO_REQUIRED'; end if;
 if not private.ai_consented(p_uid) then raise sqlstate 'PT403' using message='Turn on AI processing first',hint='CONSENT_REQUIRED'; end if;
 perform private.ai_expire(p_uid);
 if (select count(*) from private.ai_analyses where owner_id=p_uid and status in ('queued','processing'))>=2 then
  raise sqlstate 'PT429' using message='Two analyses are already running',hint='AI_BUSY';
 end if;
 if (select count(*) from private.ai_analyses where owner_id=p_uid and accepted_at>now()-interval '1 hour')>=60 then
  raise sqlstate 'PT429' using message='Too many analyses this hour',hint='AI_QUOTA';
 end if;
 if exists(select 1 from private.ai_analyses where id=p_id) then raise exception 'Analysis already exists' using errcode='22023'; end if;
 if p_kind='photo' and not exists(select 1 from public.assets s where s.id=p_asset and s.owner_id=p_uid and s.purpose='food_photo'
   and s.variant='original' and s.status='active' and s.content_type in ('image/jpeg','image/png') for share) then
  raise exception 'Upload the photo first' using errcode='22023';
 end if;
 if private.ai_allowance('reserve',p_uid,p_id,p_kind,day)<>'ok' then
  raise sqlstate 'PT429' using message='Today''s AI allowance is used up',hint='AI_QUOTA';
 end if;
 reserved:=private.ai_spend_reserve(dispatch,held->>'model',p_kind,(held->>'micros')::bigint)->>'status';
 if reserved='cap_exceeded' then raise sqlstate 'PT429' using message='Food AI is over its limit for now',hint='AI_CAP'; end if;
 if reserved<>'reserved' then raise sqlstate 'PT503' using message='Food AI is unavailable',hint='AI_UNAVAILABLE'; end if;
 insert into private.jobs(kind,scope,user_id,requested_by,operation_id,payload,max_attempts,deadline)
  values('ai.food_analysis','user',p_uid,p_uid,p_operation,'{}'::jsonb,4,due) returning id into jid;
 insert into private.ai_analyses(id,owner_id,job_id,operation_id,request_hash,kind,input_text,asset_id,meal_date,category,timezone,
   retry_of,usage_day,dispatch_id,deadline)
  values(p_id,p_uid,jid,p_operation,p_hash,p_kind,p_text,p_asset,p_date,p_category,p_zone,p_retry_of,day,dispatch,due) returning * into a;
 return private.ai_view(a);
end $$;

create function private.ai_submit(p jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();aid uuid;oid uuid;v_kind text;v_text text;v_asset uuid;v_date date;v_category text;v_zone text;
begin
 if jsonb_typeof(p) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p) k where k not in
   ('id','operationId','kind','text','assetId','date','category','timezone')) then
  raise exception 'Invalid request' using errcode='22023';
 end if;
 aid:=private.plan_uuid(p->'id','analysis id');
 oid:=private.plan_uuid(p->'operationId','operation id');
 v_kind:=p->>'kind';
 if v_kind is null or v_kind not in ('text','photo') then raise exception 'Invalid request' using errcode='22023'; end if;
 if v_kind='text' then
  if jsonb_typeof(p->'text') is distinct from 'string' or p ? 'assetId' then raise exception 'Describe the meal' using errcode='22023'; end if;
  v_text:=btrim(p->>'text');
  if length(v_text) not between 1 and 2000 then raise exception 'Describe the meal in 1 to 2000 characters' using errcode='22023'; end if;
 else
  if p ? 'text' then raise exception 'Invalid request' using errcode='22023'; end if;
  v_asset:=private.plan_uuid(p->'assetId','photo id');
 end if;
 v_date:=private.food_date(p->'date','date');
 if v_date is null or v_date>private.member_today()+1 then raise exception 'Invalid date' using errcode='22023'; end if;
 v_category:=private.plan_text(p->'category','category',1,100);
 v_zone:=private.food_zone(p->'timezone','time zone');
 return private.ai_accept(uid,aid,oid,md5((p-'operationId')::text),v_kind,v_text,v_asset,v_date,v_category,v_zone,null);
end $$;

-- A manual retry is a new linked job with its own permission check, reservation and allowance (PRD 10.3).
create function private.ai_retry(p_id uuid,p_new_id uuid,p_operation uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();a private.ai_analyses;
begin
 if p_new_id is null or p_operation is null then raise exception 'Invalid request' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('fitlog.ai:'||uid::text,0));
 perform private.ai_expire(uid);
 a:=private.ai_owned(p_id,uid);
 if a.status not in ('failed','cancelled','permission_blocked') or a.deleted_at is not null then
  raise sqlstate 'PT409' using message='Only a stopped analysis can be tried again',hint='AI_CLOSED';
 end if;
 return private.ai_accept(uid,p_new_id,p_operation,md5('retry:'||p_id::text||':'||p_new_id::text),a.kind,a.input_text,a.asset_id,
  a.meal_date,a.category,a.timezone,a.id);
end $$;

create function private.ai_get(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();found_view jsonb;
begin
 perform private.ai_expire(uid);
 -- No row lock (see ai_owned), and one statement, so the row and its proposal come from one snapshot.
 select private.ai_view(x) into found_view from private.ai_analyses x where x.id=p_id and x.owner_id=uid;
 if found_view is null then raise sqlstate 'PT404' using message='Analysis not found',hint='NOT_FOUND'; end if;
 return found_view;
end $$;

create function private.ai_list(p_limit integer) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'The limit is 1 to 100' using errcode='22023'; end if;
 perform private.ai_expire(uid);
 return coalesce((select jsonb_agg(private.ai_view(x) order by x.accepted_at desc,x.id desc) from (
  select * from private.ai_analyses where owner_id=uid and deleted_at is null order by accepted_at desc,id desc limit p_limit) x),'[]'::jsonb);
end $$;

create function private.ai_cancel(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();a private.ai_analyses;
begin
 perform private.ai_expire(uid);
 a:=private.ai_owned(p_id,uid);
 if a.status='queued' then
  perform private.ai_close(a.id,'cancelled','CANCELLED');
 elsif a.status='processing' then
  update private.ai_analyses set cancel_requested_at=coalesce(cancel_requested_at,now()) where id=a.id;
 end if;
 return private.ai_view(private.ai_owned(p_id,uid));
end $$;

create function private.ai_dismiss(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();a private.ai_analyses;
begin
 a:=private.ai_owned(p_id,uid);
 if a.status in ('queued','processing') then raise sqlstate 'PT409' using message='Cancel it first',hint='AI_OPEN'; end if;
 update private.ai_analyses set dismissed_at=coalesce(dismissed_at,now()) where id=a.id;
 return private.ai_view(private.ai_owned(p_id,uid));
end $$;

-- Deletes the input and the result. Diary items already confirmed stay. The photo is marked for deletion; the phone purges
-- it through personal-image-url-v1, and the worker's sweep otherwise.
create function private.ai_delete(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=private.require_member();a private.ai_analyses;
begin
 a:=private.ai_owned(p_id,uid);
 if a.status in ('queued','processing') then
  if a.status='processing' then raise sqlstate 'PT409' using message='Wait for the analysis to finish',hint='AI_OPEN'; end if;
  perform private.ai_close(a.id,'cancelled','CANCELLED');
 end if;
 delete from private.ai_outputs where analysis_id=a.id;
 delete from private.ai_proposals where analysis_id=a.id;
 update private.ai_analyses set input_text=null,request_hash='deleted',deleted_at=coalesce(deleted_at,now()) where id=a.id;
 if a.asset_id is not null and not exists(select 1 from private.ai_analyses x where x.asset_id=a.asset_id and x.id<>a.id and x.deleted_at is null) then
  update public.assets set status='deleting' where id=a.asset_id and owner_id=uid and status='active';
 end if;
 return private.ai_view(private.ai_owned(p_id,uid));
end $$;

-- ---------------------------------------------------------------- confirm
-- Confirming never checks Pro or AI permission: it saves the member's own values and calls no model (PRD 10.3).
create function private.ai_confirm(p jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 uid uuid:=private.require_member();a private.ai_analyses;oid uuid;latest private.ai_proposals;item jsonb;old jsonb;edited jsonb;
 cid uuid;mid uuid;corrected boolean;changed boolean:=false;rows jsonb;meal jsonb;snap jsonb;amount jsonb;n jsonb;fid uuid;ver integer;
 qty numeric;v_unit text;v_name text;consumed timestamptz;
begin
 if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'items') is distinct from 'array'
   or jsonb_array_length(p->'items') not between 1 and 40 then
  raise exception 'Choose at least one item' using errcode='22023';
 end if;
 oid:=private.plan_uuid(p->'operationId','operation id');
 a:=private.ai_owned(private.plan_uuid(p->'analysisId','analysis id'),uid);
 if a.status<>'ready' or a.deleted_at is not null then raise sqlstate 'PT409' using message='This analysis has nothing to confirm',hint='AI_CLOSED'; end if;
 select * into latest from private.ai_proposals x where x.analysis_id=a.id order by x.version desc limit 1;
 rows:=latest.candidates;
 -- The member's calendar date for this meal with the current time of day in their zone.
 consumed:=(a.meal_date+(now() at time zone a.timezone)::time) at time zone a.timezone;
 for item in select * from jsonb_array_elements(p->'items') loop
  if jsonb_typeof(item) is distinct from 'object' then raise exception 'Invalid item' using errcode='22023'; end if;
  cid:=private.plan_uuid(item->'candidateId','candidate id');
  -- One candidate is confirmed at most once, whatever operation asks again.
  if exists(select 1 from private.ai_confirmations c where c.analysis_id=a.id and c.candidate_id=cid) then continue; end if;
  if a.dismissed_at is not null then raise sqlstate 'PT409' using message='This analysis was closed',hint='AI_CLOSED'; end if;
  mid:=private.plan_uuid(item->'mealItemId','meal id');
  v_name:=private.plan_text(item->'name','name',1,100);
  qty:=private.food_num(item->'quantity','quantity',0,100000,true);
  v_unit:=private.plan_text(item->'unit','unit',1,20);
  fid:=case when jsonb_typeof(item->'foodId')='string' then private.plan_uuid(item->'foodId','food id') end;
  select e into old from jsonb_array_elements(rows) e where e->>'id'=cid::text limit 1;
  if fid is not null then
   ver:=case when jsonb_typeof(item->'foodVersion')='number' then private.plan_int(item->'foodVersion','food version',null) end;
   snap:=private.food_snapshot(uid,fid,ver);
   amount:=private.ai_amount(snap,qty,v_unit);
   if amount is null then raise exception 'Choose a unit this food has' using errcode='22023'; end if;
   meal:=jsonb_build_object('source','food','foodId',fid,'foodVersion',(snap->>'version')::integer,'amount',amount);
   n:=private.food_scaled(snap,amount)->'nutrients';
   ver:=(snap->>'version')::integer;
  else
   n:=private.food_nutrients(item->'nutrients','nutrients');
   if not private.has_any_nutrient(n) then raise exception 'Give at least one value' using errcode='22023'; end if;
   meal:=jsonb_build_object('source','quick','label',v_name,'nutrients',n);
   ver:=null;
  end if;
  edited:=jsonb_build_object('id',cid,'name',v_name,'quantity',qty,'unit',v_unit,'foodId',fid,'foodVersion',ver,'nutrients',n,
   'detectionConfidence',old->'detectionConfidence',
   'resolution',case when fid is not null then 'catalog' when old is null then 'member' else 'model' end,
   'assumptions',coalesce(old->'assumptions','[]'::jsonb),'userCorrected',false);
  corrected:=old is null or old->>'name' is distinct from v_name or (old->>'quantity')::numeric is distinct from qty
   or old->>'unit' is distinct from v_unit or old->>'foodId' is distinct from fid::text
   or (fid is null and old->'nutrients' is distinct from n);
  edited:=edited||jsonb_build_object('userCorrected',corrected);
  perform private.meal_save(uid,mid,0,'meal.log',jsonb_build_object('meal',meal||jsonb_build_object('id',mid,'category',a.category,
   'consumedAt',consumed,'localDate',a.meal_date,'timezone',a.timezone)));
  if fid is null then
   update public.meal_items set quantity=qty,unit=v_unit,estimate=true,
    source=case when old is null then 'member-ai-review:v1' else 'ai-estimate:'||coalesce(a.model,'model') end where id=mid;
  end if;
  insert into private.ai_confirmations(analysis_id,candidate_id,owner_id,meal_item_id,corrected,operation_id) values(a.id,cid,uid,mid,corrected,oid);
  if corrected then
   changed:=true;
   if old is null then rows:=rows||jsonb_build_array(edited);
   else rows:=(select jsonb_agg(case when e->>'id'=cid::text then edited else e end order by o) from jsonb_array_elements(rows) with ordinality u(e,o));
   end if;
  end if;
 end loop;
 if changed then
  insert into private.ai_proposals(analysis_id,version,owner_id,origin,candidates) values(a.id,latest.version+1,uid,'member',rows);
 end if;
 return private.ai_view(private.ai_owned(a.id,uid));
end $$;

-- A quantity and unit as the food's own amount: its reference unit, or one of its household portions. Null when the food
-- has neither: a unit is never converted by guesswork (PRD 9.1).
create function private.ai_amount(p_snapshot jsonb,p_quantity numeric,p_unit text) returns jsonb language sql immutable set search_path='' as $$
 select case
  when p_quantity is null or p_quantity<=0 or p_unit is null then null
  when p_unit=p_snapshot->>'reference_unit' and p_quantity<=case when p_unit='serving' then 1000 else 100000 end
   then jsonb_build_object('kind','reference','quantity',p_quantity,'unit',p_unit)
  when p_quantity<=1000 then (select jsonb_build_object('kind','portion','name',e->>'name','count',p_quantity)
    from jsonb_array_elements(p_snapshot->'servings') e
    where lower(e->>'name')=lower(p_unit) and e->>'unit'=p_snapshot->>'reference_unit'
     and p_quantity*(e->>'quantity')::numeric<=case when p_snapshot->>'reference_unit'='serving' then 1000 else 100000 end limit 1)
 end
$$;

-- ---------------------------------------------------------------- worker (service role)
create function private.ai_claim(p_worker text,p_limit integer,p_lease_seconds integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r record;claimed jsonb:='[]'::jsonb;v_path text;v_type text;
begin
 if p_worker is null or length(p_worker) not between 1 and 100 or p_limit is null or p_limit not between 1 and 10
   or p_lease_seconds is null or p_lease_seconds not between 30 and 600 then
  raise exception 'Invalid claim' using errcode='22023';
 end if;
 perform private.ai_expire(null);
 for r in select a.id,a.owner_id,a.kind,a.input_text,a.asset_id,a.dispatch_id,a.job_id,a.deadline
   from private.ai_analyses a join private.jobs j on j.id=a.job_id
   where a.status='queued' and j.status='queued' and j.run_after<=now()
   order by j.run_after,a.accepted_at,a.id for update of a,j skip locked limit p_limit
 loop
  if not exists(select 1 from public.profiles p where p.id=r.owner_id and p.status='active') then
   perform private.ai_close(r.id,'cancelled','ACCOUNT_UNAVAILABLE');
   continue;
  end if;
  v_path:=null;v_type:=null;
  if r.kind='photo' then
   select s.object_path,s.content_type into v_path,v_type from public.assets s where s.id=r.asset_id and s.owner_id=r.owner_id and s.status='active';
   if v_path is null then
    perform private.ai_close(r.id,'failed','IMAGE_UNAVAILABLE');
    continue;
   end if;
  end if;
  update private.jobs set status='running',attempts=attempts+1,attempt_started_at=now(),lease_owner=p_worker,
   lease_expires_at=now()+make_interval(secs=>p_lease_seconds),last_error_code=null,revision=revision+1,updated_at=now() where id=r.job_id;
  claimed:=claimed||jsonb_build_array(jsonb_build_object('analysisId',r.id,'dispatchId',r.dispatch_id,'kind',r.kind,
   'text',r.input_text,'objectPath',v_path,'contentType',v_type,'deadline',r.deadline));
 end loop;
 return claimed;
end $$;

-- Dispatch committed (PRD 10.3): the ordering point against cancellation and withdrawal. Only 'reserved' permits a call.
create function private.ai_dispatch(p_dispatch uuid,p_model text,p_micros bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.ai_analyses;
begin
 select * into a from private.ai_analyses where dispatch_id=p_dispatch for update;
 if not found then return jsonb_build_object('status','unknown'); end if;
 if a.status='processing' then return jsonb_build_object('status','duplicate'); end if;
 if a.status<>'queued' then return jsonb_build_object('status','closed'); end if;
 if not exists(select 1 from private.jobs j where j.id=a.job_id and j.status='running' and j.lease_expires_at>now()) then
  return jsonb_build_object('status','not_claimed');
 end if;
 if a.deadline<=now() then
  perform private.ai_close(a.id,'failed','TIMEOUT');
  return jsonb_build_object('status','expired');
 end if;
 if not private.ai_entitled(a.owner_id) then
  perform private.ai_close(a.id,'permission_blocked','PRO_REQUIRED');
  return jsonb_build_object('status','blocked');
 end if;
 if not private.ai_consented(a.owner_id) then
  perform private.ai_close(a.id,'permission_blocked','CONSENT_REQUIRED');
  return jsonb_build_object('status','blocked');
 end if;
 -- The reservation made for this dispatch must still be open and cover exactly this call.
 if not exists(select 1 from private.ai_spend_events e where e.dispatch_id=p_dispatch and e.kind='reserve' and e.model=p_model and e.micros=p_micros)
   or exists(select 1 from private.ai_spend_events e where e.dispatch_id=p_dispatch and e.kind<>'reserve') then
  return jsonb_build_object('status','mismatch');
 end if;
 if a.allowance='reserved' then perform private.ai_allowance('consume',a.owner_id,a.id,a.kind,a.usage_day); end if;
 update private.jobs set lease_expires_at=greatest(lease_expires_at,now()+interval '150 seconds'),updated_at=now() where id=a.job_id;
 update private.ai_analyses set status='processing',dispatched_at=now(),
  allowance=case when allowance='reserved' then 'consumed' else allowance end where id=a.id;
 return jsonb_build_object('status','reserved');
end $$;

-- Server-assigned candidate IDs, and each item matched to the member's or the shared catalogue when a food carries its name
-- and unit; anything else stays visibly the model's estimate.
create function private.ai_candidates(p_uid uuid,p_items jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare item jsonb;out jsonb:='[]'::jsonb;f record;amount jsonb;n jsonb;fid uuid;ver integer;
begin
 for item in select * from jsonb_array_elements(p_items) loop
  fid:=null;ver:=null;n:=item->'nutrients';
  select x.id,x.version into f from public.foods x
   where (x.owner_id is null or x.owner_id=p_uid) and not x.archived
    and exists(select 1 from public.food_revisions v where v.food_id=x.id and v.version=x.version)
    and (lower(x.name)=lower(item->>'name') or lower(item->>'name')=any(select lower(al) from unnest(x.aliases) al))
   order by (x.owner_id is null),(lower(x.name)<>lower(item->>'name')),x.id limit 1;
  if f.id is not null and jsonb_typeof(item->'quantity')='number' then
   amount:=private.ai_amount(private.food_snapshot(p_uid,f.id,f.version),(item->>'quantity')::numeric,item->>'unit');
   if amount is not null then
    fid:=f.id;ver:=f.version;
    n:=private.food_scaled(private.food_snapshot(p_uid,f.id,f.version),amount)->'nutrients';
   end if;
  end if;
  out:=out||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name',item->>'name','quantity',item->'quantity','unit',item->'unit',
   'foodId',fid,'foodVersion',ver,'nutrients',n,'detectionConfidence',item->'confidence',
   'resolution',case when fid is null then 'model' else 'catalog' end,
   'assumptions',coalesce(item->'assumptions','[]'::jsonb),'userCorrected',false));
 end loop;
 return out;
end $$;

create function private.ai_finish(p_dispatch uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.ai_analyses;j private.jobs;v_code text;delay integer;next_dispatch uuid;held jsonb:=private.ai_reservation();spent bigint;
begin
 if jsonb_typeof(p) is distinct from 'object' or p->>'outcome' is null or p->>'outcome' not in ('ready','failed') then
  raise exception 'Invalid report' using errcode='22023';
 end if;
 select * into a from private.ai_analyses where dispatch_id=p_dispatch for update;
 if not found or a.status not in ('queued','processing') then return jsonb_build_object('status','stale'); end if;
 spent:=coalesce((p->>'costMicros')::bigint,0);
 update private.ai_analyses set cost_micros=cost_micros+spent where id=a.id;
 if p->>'outcome'='ready' then
  -- Only a committed call can have an answer.
  if a.status<>'processing' then return jsonb_build_object('status','stale'); end if;
  insert into private.ai_outputs(analysis_id,owner_id,dispatch_id,raw,model,prompt_version,input_tokens,output_tokens)
   values(a.id,a.owner_id,p_dispatch,p->>'raw',p->>'model',p->>'promptVersion',(p->>'inputTokens')::integer,(p->>'outputTokens')::integer);
  update private.ai_analyses set model=p->>'model',prompt_version=p->>'promptVersion' where id=a.id;
  if a.cancel_requested_at is not null then
   -- The result finishes privately: the member asked to stop.
   perform private.ai_close(a.id,'cancelled','CANCELLED');
   return jsonb_build_object('status','cancelled');
  end if;
  insert into private.ai_proposals(analysis_id,version,owner_id,origin,candidates)
   values(a.id,1,a.owner_id,'model',private.ai_candidates(a.owner_id,p->'items'));
  perform private.ai_close(a.id,'ready',null);
  return jsonb_build_object('status','ready');
 end if;
 v_code:=coalesce(p->>'code','PROVIDER_UNAVAILABLE');
 if a.cancel_requested_at is not null then
  perform private.ai_close(a.id,'cancelled','CANCELLED');
  return jsonb_build_object('status','cancelled');
 end if;
 select * into j from private.jobs where id=a.job_id for update;
 if j.lease_owner is distinct from p->>'worker' then return jsonb_build_object('status','stale'); end if;
 -- A transient failure is tried again (PRD 10.3: timeout, 429, 5xx), each try under its own dispatch ID and reservation; a
 -- try that may have been billed stays charged. A lost worker is never resent (ai_expire).
 if coalesce((p->>'retryable')::boolean,false) and j.status='running' and j.attempts<j.max_attempts then
  delay:=(array[5,30,120])[least(j.attempts,3)];
  if a.deadline>now()+make_interval(secs=>delay) then
   if a.dispatched_at is null then perform private.ai_spend_close(p_dispatch,'release',0,null,null,null); end if;
   next_dispatch:=gen_random_uuid();
   if private.ai_spend_reserve(next_dispatch,held->>'model',a.kind,(held->>'micros')::bigint)->>'status'<>'reserved' then
    -- No money for another try: end it.
    perform private.ai_close(a.id,'failed','CAP_EXCEEDED');
    return jsonb_build_object('status','failed');
   end if;
   insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code)
    values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'failed',v_code) on conflict do nothing;
   update private.ai_analyses set status='queued',dispatch_id=next_dispatch,dispatched_at=null where id=a.id;
   update private.jobs set status='queued',lease_owner=null,lease_expires_at=null,run_after=now()+make_interval(secs=>delay),
    last_error_code=v_code,revision=revision+1,updated_at=now() where id=j.id;
   return jsonb_build_object('status','retry','delaySeconds',delay);
  end if;
 end if;
 perform private.ai_close(a.id,'failed',v_code);
 return jsonb_build_object('status','failed');
end $$;

-- Temporary photos: unsaved AI inputs after 30 days, uploads never submitted after 24 hours, and ones marked for deletion
-- (PRD 10.1, 22). A photo an open analysis still needs is never due. The worker removes the object through the Storage API,
-- then confirms.
create function private.ai_image_due(s public.assets) returns boolean language sql stable security definer set search_path='' as $$
 select s.purpose='food_photo'
  and (s.status='deleting' or (s.status in ('reserved','rejected') and s.created_at<=now()-interval '24 hours')
   or (s.status='active' and (s.created_at<=now()-interval '30 days'
    or (s.created_at<=now()-interval '24 hours' and not exists(select 1 from private.ai_analyses a where a.asset_id=s.id)))))
  and not exists(select 1 from private.ai_analyses a where a.asset_id=s.id and a.status in ('queued','processing'))
$$;
create function private.ai_images_expired(p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r record;out jsonb:='[]'::jsonb;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 for r in select s.id,s.object_path from public.assets s where s.purpose='food_photo' and private.ai_image_due(s)
   order by s.created_at,s.id for update of s skip locked limit p_limit loop
  -- A reserved or rejected row keeps its status: only an image that holds space may be 'deleting'.
  update public.assets set status='deleting' where id=r.id and status='active';
  out:=out||jsonb_build_array(jsonb_build_object('assetId',r.id,'objectPath',r.object_path));
 end loop;
 return out;
end $$;

create function private.ai_image_purged(p_asset uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.assets;
begin
 select * into s from public.assets where id=p_asset and purpose='food_photo' for update;
 if not found or s.status='deleted' or not private.ai_image_due(s) or exists(select 1 from storage.objects o where o.bucket_id='personal-images' and o.name=s.object_path) then
  return jsonb_build_object('status','kept');
 end if;
 update public.assets set status='deleted',deleted_at=now() where id=s.id;
 return jsonb_build_object('status','deleted');
end $$;

-- ---------------------------------------------------------------- wake and tick
-- Posts to worker-v1 when the two Vault secrets exist (set per environment, never in a migration); otherwise does nothing.
-- pg_net sends after the caller's transaction commits.
create function private.ai_wake() returns void language plpgsql security definer set search_path='' as $$
declare target text;key text;
begin
 select s.decrypted_secret into target from vault.decrypted_secrets s where s.name='ai_worker_url';
 select s.decrypted_secret into key from vault.decrypted_secrets s where s.name='ai_worker_key';
 if target is null or key is null then return; end if;
 perform net.http_post(url:=target,body:='{}'::jsonb,
  headers:=jsonb_build_object('content-type','application/json','authorization','Bearer '||key),timeout_milliseconds:=150000);
end $$;
create function private.ai_wake_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.ai_wake();
 return null;
end $$;
create trigger ai_analyses_wake after insert on private.ai_analyses for each statement execute function private.ai_wake_trigger();

create function private.ai_tick() returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.ai_expire(null);
 if exists(select 1 from private.ai_analyses a join private.jobs j on j.id=a.job_id where a.status='queued' and j.status='queued' and j.run_after<=now())
   or exists(select 1 from public.assets s where s.purpose='food_photo' and private.ai_image_due(s)) then
  perform private.ai_wake();
 end if;
end $$;
select cron.schedule('ai-food-tick','30 seconds','select private.ai_tick()');

-- The generic job claim (G16.api) takes every queued job that is not an account job; AI jobs have their own claim.
do $$
declare def text;
begin
 def:=pg_get_functiondef('private.job_claim(text,integer,integer)'::regprocedure);
 if (length(def)-length(replace(def,'kind not like ''account.%''','')))/length('kind not like ''account.%''')<>3 then
  raise exception 'job_claim changed; update this migration';
 end if;
 execute replace(def,'kind not like ''account.%''','kind not like ''account.%'' and kind not like ''ai.%''');
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function
 private.ai_entitled(uuid),private.ai_consented(uuid),private.ai_allowance(text,uuid,uuid,text,date),private.ai_reservation(),
 private.guard_ai_record(),private.guard_food_photo_asset(),private.ai_close(uuid,text,text),private.ai_expire(uuid),
 private.ai_view(private.ai_analyses),private.ai_owned(uuid,uuid),private.ai_accept(uuid,uuid,uuid,text,text,text,uuid,date,text,text,uuid),
 private.ai_amount(jsonb,numeric,text),private.ai_image_due(public.assets),private.ai_candidates(uuid,jsonb),private.ai_wake(),private.ai_wake_trigger(),private.ai_tick()
 from public,anon,authenticated;
revoke all on function private.ai_status(),private.ai_consent_set(text),private.ai_submit(jsonb),private.ai_retry(uuid,uuid,uuid),
 private.ai_get(uuid),private.ai_list(integer),private.ai_cancel(uuid),private.ai_dismiss(uuid),private.ai_delete(uuid),private.ai_confirm(jsonb),
 private.ai_claim(text,integer,integer),private.ai_dispatch(uuid,text,bigint),private.ai_finish(uuid,jsonb),private.ai_images_expired(integer),
 private.ai_image_purged(uuid) from public,anon,authenticated;
grant execute on function private.ai_status(),private.ai_consent_set(text),private.ai_submit(jsonb),private.ai_retry(uuid,uuid,uuid),
 private.ai_get(uuid),private.ai_list(integer),private.ai_cancel(uuid),private.ai_dismiss(uuid),private.ai_delete(uuid),private.ai_confirm(jsonb)
 to authenticated;
grant execute on function private.ai_claim(text,integer,integer),private.ai_dispatch(uuid,text,bigint),private.ai_finish(uuid,jsonb),
 private.ai_images_expired(integer),private.ai_image_purged(uuid) to service_role;

create function public.ai_food_status_v1() returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_status()$$;
create function public.ai_consent_set_v1(p_decision text) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_consent_set(p_decision)$$;
create function public.ai_submit_v1(p_request jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_submit(p_request)$$;
create function public.ai_retry_v1(p_id uuid,p_new_id uuid,p_operation_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_retry(p_id,p_new_id,p_operation_id)$$;
create function public.ai_analysis_v1(p_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_get(p_id)$$;
create function public.ai_analyses_v1(p_limit integer default 30) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_list(p_limit)$$;
create function public.ai_cancel_v1(p_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_cancel(p_id)$$;
create function public.ai_dismiss_v1(p_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_dismiss(p_id)$$;
create function public.ai_delete_v1(p_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_delete(p_id)$$;
create function public.ai_confirm_v1(p_command jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_confirm(p_command)$$;

create function public.ai_tester_set_v1(p_user uuid,p_entitled boolean) returns void language plpgsql volatile security definer set search_path='' as $$
begin
 if p_entitled then insert into private.ai_testers(user_id) values(p_user) on conflict do nothing;
 else delete from private.ai_testers where user_id=p_user; end if;
end $$;
create function public.ai_job_claim_v1(p_worker text,p_limit integer default 1,p_lease_seconds integer default 120) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_claim(p_worker,p_limit,p_lease_seconds)$$;
create function public.ai_dispatch_v1(p_dispatch uuid,p_model text,p_micros bigint) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_dispatch(p_dispatch,p_model,p_micros)$$;
create function public.ai_finish_v1(p_dispatch uuid,p_report jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_finish(p_dispatch,p_report)$$;
create function public.ai_images_expired_v1(p_limit integer default 20) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_images_expired(p_limit)$$;
create function public.ai_image_purged_v1(p_asset_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ai_image_purged(p_asset_id)$$;

revoke all on function public.ai_food_status_v1(),public.ai_consent_set_v1(text),public.ai_submit_v1(jsonb),public.ai_retry_v1(uuid,uuid,uuid),
 public.ai_analysis_v1(uuid),public.ai_analyses_v1(integer),public.ai_cancel_v1(uuid),public.ai_dismiss_v1(uuid),public.ai_delete_v1(uuid),
 public.ai_confirm_v1(jsonb) from public,anon;
grant execute on function public.ai_food_status_v1(),public.ai_consent_set_v1(text),public.ai_submit_v1(jsonb),public.ai_retry_v1(uuid,uuid,uuid),
 public.ai_analysis_v1(uuid),public.ai_analyses_v1(integer),public.ai_cancel_v1(uuid),public.ai_dismiss_v1(uuid),public.ai_delete_v1(uuid),
 public.ai_confirm_v1(jsonb) to authenticated;
revoke all on function public.ai_tester_set_v1(uuid,boolean),public.ai_job_claim_v1(text,integer,integer),public.ai_dispatch_v1(uuid,text,bigint),
 public.ai_finish_v1(uuid,jsonb),public.ai_images_expired_v1(integer),public.ai_image_purged_v1(uuid) from public,anon,authenticated;
grant execute on function public.ai_tester_set_v1(uuid,boolean),public.ai_job_claim_v1(text,integer,integer),public.ai_dispatch_v1(uuid,text,bigint),
 public.ai_finish_v1(uuid,jsonb),public.ai_images_expired_v1(integer),public.ai_image_purged_v1(uuid) to service_role;
