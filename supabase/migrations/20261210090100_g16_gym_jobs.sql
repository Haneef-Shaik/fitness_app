-- G16.api part 2: durable jobs (architecture 003 3.5). A job is scoped to a gym (or a user, for later goals), carries the
-- requester's operation ID and a logical dedupe key, and is run by a service-role worker that leases it. A gym job runs only
-- while its requester still holds a role that may request that kind; otherwise it stops at Needs attention (PRD 22.1, AC21).
create table private.jobs (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind ~ '^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$'),
 scope text not null check(scope in ('user','gym')),
 gym_id uuid references public.gyms(id),
 user_id uuid,
 requested_by uuid references public.profiles(id),
 operation_id uuid unique,
 input_hash text,
 dedupe_key text,
 status text not null default 'queued' check(status in ('queued','running','succeeded','failed','needs_attention','cancelled')),
 payload jsonb not null default '{}' check(jsonb_typeof(payload)='object' and pg_column_size(payload)<=16384),
 result jsonb check(result is null or pg_column_size(result)<=8192),
 run_after timestamptz not null default now(),
 attempts integer not null default 0 check(attempts>=0),
 max_attempts integer not null default 3 check(max_attempts between 1 and 10),
 attempt_started_at timestamptz,
 lease_owner text,
 lease_expires_at timestamptz,
 deadline timestamptz,
 last_error_code text,
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check((scope='gym' and gym_id is not null and user_id is null) or (scope='user' and user_id is not null and gym_id is null)),
 check((status='running')=(lease_owner is not null and lease_expires_at is not null)),
 check(scope<>'gym' or requested_by is not null)
);
create unique index jobs_dedupe on private.jobs(dedupe_key) where dedupe_key is not null and status in ('queued','running');
create index jobs_available on private.jobs(run_after,created_at,id) where status='queued';
create index jobs_leases on private.jobs(lease_expires_at) where status='running';
create index jobs_gym on private.jobs(gym_id,created_at desc) where gym_id is not null;
alter table private.jobs enable row level security;
revoke all on private.jobs from public,anon,authenticated;

-- A request that was answered by an existing job (a dedupe hit) still has its operation ID recorded, so the app's outbox can
-- replay it after that job has finished without queueing a second one.
create table private.job_operations (
 operation_id uuid primary key,
 job_id uuid not null references private.jobs(id),
 gym_id uuid not null references public.gyms(id),
 requested_by uuid not null,
 input_hash text not null,
 created_at timestamptz not null default now()
);
alter table private.job_operations enable row level security;
revoke all on private.job_operations from public,anon,authenticated;

create table private.job_attempts (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null references private.jobs(id),
 attempt integer not null check(attempt>=1),
 lease_owner text,
 started_at timestamptz,
 ended_at timestamptz not null default now(),
 outcome text not null check(outcome in ('succeeded','failed','lease_expired','needs_attention')),
 error_code text,
 unique(job_id,attempt,outcome)
);
alter table private.job_attempts enable row level security;
revoke all on private.job_attempts from public,anon,authenticated;
create function private.guard_job_attempts() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from private.jobs j join public.gyms g on g.id=j.gym_id where j.id=old.job_id and g.closed_at<=now()-interval '1 year') then return old; end if;
 end if;
 raise exception 'Job attempts are append-only and kept until one year after the gym closes' using errcode='42501';
end $$;
revoke all on function private.guard_job_attempts() from public,anon,authenticated;
create trigger job_attempts_append_only before update or delete on private.job_attempts for each row execute function private.guard_job_attempts();
create trigger job_attempts_no_truncate before truncate on private.job_attempts for each statement execute function private.guard_job_attempts();

-- Who may request each kind of gym job (PRD 12.1: export and offboarding are the owner's; imports are register work).
create function private.gym_job_roles(p_kind text) returns text[] language sql immutable set search_path='' as $$
 select case p_kind
  when 'gym.export' then array['owner'] when 'gym.offboard' then array['owner']
  when 'gym.import' then array['owner','manager','front_desk']
  when 'gym.message' then array['owner','manager'] when 'gym.retention' then array['owner','manager'] end
$$;
revoke all on function private.gym_job_roles(text) from public,anon,authenticated;


create function private.gym_job_view(j private.jobs) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',j.id,'kind',j.kind,'status',j.status,'attempts',j.attempts,'maxAttempts',j.max_attempts,'lastErrorCode',j.last_error_code,'result',j.result,'runAfter',j.run_after,'createdAt',j.created_at,'updatedAt',j.updated_at)
$$;
revoke all on function private.gym_job_view(private.jobs) from public,anon,authenticated;
-- Visible: the kinds the caller's role may request; front desk sees only its own.
create function private.gym_job_visible(j private.jobs,p_scope text,p_uid uuid) returns boolean language sql immutable set search_path='' as $$
 select j.scope='gym' and p_scope=any(private.gym_job_roles(j.kind)) and (p_scope in ('owner','manager') or j.requested_by=p_uid)
$$;
revoke all on function private.gym_job_visible(private.jobs,text,uuid) from public,anon,authenticated;

create function private.gym_job_enqueue(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;job private.jobs;roles text[];dedupe text;fingerprint text:=md5(p_command::text);op private.job_operations;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into job from private.jobs where operation_id=oid;
 if found then
  if job.gym_id is distinct from gid or job.requested_by<>uid or job.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  return jsonb_build_object('id',job.id,'kind',job.kind,'status',job.status,'deduped',false);
 end if;
 select * into op from private.job_operations where operation_id=oid;
 if found then
  if op.gym_id<>gid or op.requested_by<>uid or op.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  select * into job from private.jobs where id=op.job_id;
  return jsonb_build_object('id',job.id,'kind',job.kind,'status',job.status,'deduped',true);
 end if;
 roles:=private.gym_job_roles(kind);
 if roles is null then raise exception 'Unsupported gym job' using errcode='22023'; end if;
 if not (scope=any(roles)) then raise exception 'This role cannot request this job' using errcode='42501'; end if;
 if length(body::text)>16000 then raise exception 'Job payload is too large' using errcode='PT413'; end if;
 dedupe:=nullif(body->>'dedupeKey','');
 if dedupe is not null then
  dedupe:='gym:'||gid||':'||kind||':'||dedupe||case when scope='front_desk' then ':'||uid else '' end;
  select * into job from private.jobs where dedupe_key=dedupe and status in ('queued','running');
  if found then
   insert into private.job_operations(operation_id,job_id,gym_id,requested_by,input_hash) values(oid,job.id,gid,uid,fingerprint);
   return jsonb_build_object('id',job.id,'kind',job.kind,'status',job.status,'deduped',true);
  end if;
 end if;
 insert into private.jobs(kind,scope,gym_id,requested_by,operation_id,input_hash,dedupe_key,payload,deadline)
  values(kind,'gym',gid,uid,oid,fingerprint,dedupe,body-'dedupeKey',now()+interval '1 day') returning * into job;
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,'job.enqueue',jsonb_build_object('jobId',job.id,'kind',kind));
 return jsonb_build_object('id',job.id,'kind',job.kind,'status',job.status,'deduped',false);
end $$;
revoke all on function private.gym_job_enqueue(jsonb) from public,anon;
grant execute on function private.gym_job_enqueue(jsonb) to authenticated;
create function public.gym_job_enqueue_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_job_enqueue(p_command)$$;
revoke all on function public.gym_job_enqueue_v1(jsonb) from public,anon;
grant execute on function public.gym_job_enqueue_v1(jsonb) to authenticated;

create function private.gym_job_get(p_gym uuid,p_job uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);job private.jobs;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 select * into job from private.jobs where id=p_job and gym_id=p_gym;
 if not found or not private.gym_job_visible(job,scope,auth.uid()) then raise exception 'Job not found' using errcode='PT404'; end if;
 return private.gym_job_view(job);
end $$;
revoke all on function private.gym_job_get(uuid,uuid) from public,anon;
grant execute on function private.gym_job_get(uuid,uuid) to authenticated;
create function public.gym_job_get_v1(p_gym uuid,p_job uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_job_get(p_gym,p_job)$$;
revoke all on function public.gym_job_get_v1(uuid,uuid) from public,anon;
grant execute on function public.gym_job_get_v1(uuid,uuid) to authenticated;

create function private.gym_jobs(p_gym uuid,p_limit integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare caller text:=private.gym_scope(p_gym);j private.jobs;listed jsonb:='[]'::jsonb;
begin
 if caller is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if caller not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 for j in select * from private.jobs x where x.gym_id=p_gym and private.gym_job_visible(x,caller,auth.uid()) order by x.created_at desc,x.id limit greatest(1,least(coalesce(p_limit,50),100)) loop
  listed:=listed||jsonb_build_array(private.gym_job_view(j));
 end loop;
 return listed;
end $$;
revoke all on function private.gym_jobs(uuid,integer) from public,anon;
grant execute on function private.gym_jobs(uuid,integer) to authenticated;
create function public.gym_jobs_v1(p_gym uuid,p_limit integer default 50) returns jsonb language sql security invoker set search_path='' as $$select private.gym_jobs(p_gym,p_limit)$$;
revoke all on function public.gym_jobs_v1(uuid,integer) from public,anon;
grant execute on function public.gym_jobs_v1(uuid,integer) to authenticated;

-- Worker side: service role only. Claims use a lease; an expired lease returns the job to the queue (or fails it when it has
-- no attempts left); a gym job whose requester lost the role stops at needs_attention and is never run.
create function private.job_claim(p_worker text,p_limit integer default 1,p_lease_seconds integer default 60) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;claimed jsonb:='[]'::jsonb;role text;
begin
 if p_worker is null or length(p_worker) not between 1 and 100 or p_limit is null or p_limit not between 1 and 50 or p_lease_seconds is null or p_lease_seconds not between 5 and 3600 then raise exception 'Invalid claim' using errcode='22023'; end if;
 for j in select * from private.jobs where status='running' and lease_expires_at<=now() order by lease_expires_at,id for update skip locked loop
  insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code) values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'lease_expired','LEASE_EXPIRED') on conflict do nothing;
  update private.jobs set status=case when attempts>=max_attempts or (deadline is not null and deadline<=now()) then 'failed' else 'queued' end,lease_owner=null,lease_expires_at=null,last_error_code='LEASE_EXPIRED',run_after=now(),revision=revision+1,updated_at=now() where id=j.id;
 end loop;
 update private.jobs set status='failed',last_error_code='DEADLINE_PASSED',revision=revision+1,updated_at=now() where status='queued' and deadline is not null and deadline<=now();
 for j in select * from private.jobs where status='queued' and run_after<=now() order by run_after,created_at,id for update skip locked limit p_limit loop
  if j.scope='gym' then
   role:=private.gym_role_of(j.gym_id,j.requested_by);
   if role is null or not (role=any(private.gym_job_roles(j.kind))) then
    insert into private.job_attempts(job_id,attempt,started_at,outcome,error_code) values(j.id,j.attempts+1,now(),'needs_attention','REQUESTER_ROLE_REVOKED');
    update private.jobs set status='needs_attention',last_error_code='REQUESTER_ROLE_REVOKED',revision=revision+1,updated_at=now() where id=j.id;
    insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(j.gym_id,j.requested_by,j.id,'job.needs_attention',jsonb_build_object('jobId',j.id,'kind',j.kind,'reason','REQUESTER_ROLE_REVOKED'));
    continue;
   end if;
  end if;
  update private.jobs set status='running',attempts=attempts+1,attempt_started_at=now(),lease_owner=p_worker,lease_expires_at=now()+make_interval(secs=>p_lease_seconds),last_error_code=null,revision=revision+1,updated_at=now() where id=j.id returning * into j;
  claimed:=claimed||jsonb_build_array(jsonb_build_object('id',j.id,'kind',j.kind,'scope',j.scope,'gymId',j.gym_id,'requestedBy',j.requested_by,'payload',j.payload,'attempt',j.attempts,'leaseExpiresAt',j.lease_expires_at));
 end loop;
 return claimed;
end $$;
create function private.job_complete(p_job uuid,p_worker text,p_result jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;
begin
 select * into j from private.jobs where id=p_job for update;
 if not found then raise exception 'Job not found' using errcode='PT404'; end if;
 if j.status<>'running' or j.lease_owner is distinct from p_worker or j.lease_expires_at<=now() then raise exception 'The job lease is not held' using errcode='PT409'; end if;
 if jsonb_typeof(coalesce(p_result,'{}'::jsonb))<>'object' then raise exception 'A job result is an object' using errcode='22023'; end if;
 perform private.assert_no_health_scope(p_result);
 insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome) values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'succeeded');
 update private.jobs set status='succeeded',result=coalesce(p_result,'{}'::jsonb),lease_owner=null,lease_expires_at=null,last_error_code=null,revision=revision+1,updated_at=now() where id=j.id returning * into j;
 return private.gym_job_view(j);
end $$;
create function private.job_fail(p_job uuid,p_worker text,p_error_code text,p_retry_seconds integer default 60,p_terminal boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;final boolean;
begin
 if p_error_code is null or p_error_code !~ '^[A-Z][A-Z0-9_]{1,63}$' or p_retry_seconds is null or p_retry_seconds not between 0 and 86400 then raise exception 'Invalid failure report' using errcode='22023'; end if;
 select * into j from private.jobs where id=p_job for update;
 if not found then raise exception 'Job not found' using errcode='PT404'; end if;
 if j.status<>'running' or j.lease_owner is distinct from p_worker or j.lease_expires_at<=now() then raise exception 'The job lease is not held' using errcode='PT409'; end if;
 final:=coalesce(p_terminal,false) or j.attempts>=j.max_attempts or (j.deadline is not null and now()+make_interval(secs=>p_retry_seconds)>=j.deadline);
 insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code) values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'failed',p_error_code);
 update private.jobs set status=case when final then 'failed' else 'queued' end,lease_owner=null,lease_expires_at=null,last_error_code=p_error_code,run_after=now()+make_interval(secs=>p_retry_seconds),revision=revision+1,updated_at=now() where id=j.id returning * into j;
 return private.gym_job_view(j);
end $$;
revoke all on function private.job_claim(text,integer,integer) from public,anon,authenticated;
revoke all on function private.job_complete(uuid,text,jsonb) from public,anon,authenticated;
revoke all on function private.job_fail(uuid,text,text,integer,boolean) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.job_claim(text,integer,integer),private.job_complete(uuid,text,jsonb),private.job_fail(uuid,text,text,integer,boolean) to service_role;
create function public.job_claim_v1(p_worker text,p_limit integer default 1,p_lease_seconds integer default 60) returns jsonb language sql security invoker set search_path='' as $$select private.job_claim(p_worker,p_limit,p_lease_seconds)$$;
create function public.job_complete_v1(p_job uuid,p_worker text,p_result jsonb default '{}'::jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.job_complete(p_job,p_worker,p_result)$$;
create function public.job_fail_v1(p_job uuid,p_worker text,p_error_code text,p_retry_seconds integer default 60,p_terminal boolean default false) returns jsonb language sql security invoker set search_path='' as $$select private.job_fail(p_job,p_worker,p_error_code,p_retry_seconds,p_terminal)$$;
revoke all on function public.job_claim_v1(text,integer,integer),public.job_complete_v1(uuid,text,jsonb),public.job_fail_v1(uuid,text,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.job_claim_v1(text,integer,integer),public.job_complete_v1(uuid,text,jsonb),public.job_fail_v1(uuid,text,text,integer,boolean) to service_role;
