-- MB-7 part 4: account erasure (PRD 22.3, 5.1; AC30; architecture 003 3.3 deletion graph and tombstone register).
-- Request: a recent sign-in (reauthentication, ten minutes, as for an ownership transfer), the consequences preview, an
-- explicit confirmation, then step 1 in the same transaction: the profile becomes deletion_pending, live staff roles are
-- revoked, every session ends, the auth user is banned, queued exports are cancelled and bundles purged. A background job
-- (private.jobs, kind account.erase) then runs the remaining steps in order, each one recorded:
--   2. append the tombstone to the external register and wait for its confirmation, then set actors.erased_at;
--   3. once no upload URL issued before step 1 can still deliver bytes (7,500 s, MB-6's measured upload-token lifetime plus
--      margin), delete every object under <account id>/ in every personal bucket through the Storage API, then confirm
--      none is left;
--   4. delete derived and source rows in the registry's order;
--   5. delete the profile, which clears the gym link (SET NULL);
--   6. delete the auth user.
-- A failed step records an operator alert and retries. Progress is readable by request ID with the service role only
-- (support and operator tooling); a public status page goes through a server-side function. Restores replay the
-- external register through private.restore_tombstones (PL-5's runbook), so an erased account never comes back.

create table private.account_erasures (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null unique references private.actors(id) on delete restrict,
 job_id uuid not null unique references private.jobs(id),
 operation_id uuid not null unique,
 source text not null check(source in ('app','web')),
 requested_at timestamptz not null default now(),
 due_at timestamptz not null,
 revoked_at timestamptz not null,
 objects_after timestamptz not null,
 tombstoned_at timestamptz,
 register_receipt text check(register_receipt is null or length(register_receipt) between 1 and 200),
 objects_cleared_at timestamptz,
 rows_purged_at timestamptz,
 auth_deleted_at timestamptz,
 completed_at timestamptz,
 updated_at timestamptz not null default now(),
 check(due_at=requested_at+interval '30 days'),
 check(objects_after>=revoked_at+interval '7500 seconds'),
 check(tombstoned_at is not null or objects_cleared_at is null),
 check(objects_cleared_at is not null or rows_purged_at is null),
 check(rows_purged_at is not null or auth_deleted_at is null),
 check(auth_deleted_at is not null or completed_at is null)
);
alter table private.account_erasures enable row level security;
revoke all on private.account_erasures from public,anon,authenticated;

-- Operator alerts for failed lifecycle steps and missed deadlines (PRD 22.3; 003 3.11 signals). PL-9 routes them.
create table private.ops_alerts (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('erasure_step_failed','export_failed','deadline_missed')),
 job_id uuid not null references private.jobs(id),
 error_code text not null check(error_code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
 created_at timestamptz not null default now()
);
alter table private.ops_alerts enable row level security;
revoke all on private.ops_alerts from public,anon,authenticated;

-- The personal buckets whose <account id>/ prefix erasure empties (003 3.4). Only personal-images exists today; ai-inputs
-- and exports are named so that adding them is enough.
create function private.personal_buckets() returns text[] language sql immutable set search_path='' as $$
 select array['personal-images','ai-inputs','exports']
$$;
revoke all on function private.personal_buckets() from public,anon,authenticated;

create function private.erasure_view(e private.account_erasures) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('requestId',e.id,'status',case when e.completed_at is not null then 'completed' else 'in_progress' end,
  'requestedAt',e.requested_at,'dueBy',e.due_at,'completedAt',e.completed_at)
$$;
revoke all on function private.erasure_view(private.account_erasures) from public,anon,authenticated;

-- Live owner roles that nobody else holds at a gym that is not closed: those must be transferred, or the gym closed, first.
create function private.sole_owner_gyms(p_uid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('gymId',g.id,'name',g.name) order by g.name),'[]'::jsonb)
 from public.gym_roles r join public.gyms g on g.id=r.gym_id
 where r.user_id=p_uid and r.role='owner' and r.revoked_at is null and g.closed_at is null
  and not exists(select 1 from public.gym_roles o where o.gym_id=r.gym_id and o.user_id<>p_uid and o.role='owner' and o.revoked_at is null)
$$;
revoke all on function private.sole_owner_gyms(uuid) from public,anon,authenticated;

create function private.recent_sign_in() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s where s.id::text=(select auth.jwt()->>'session_id') and s.user_id=(select auth.uid())
  and now()-s.created_at<=interval '10 minutes')
$$;
revoke all on function private.recent_sign_in() from public,anon,authenticated;

-- What deletion means for this account, shown before the member confirms (PRD 22.3). Pending sync is the app's own check.
create function private.account_deletion_preview() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 return jsonb_build_object(
  'reauthenticationRequired',not private.recent_sign_in(),
  'soleOwnerGyms',private.sole_owner_gyms(uid),
  'staffRoles',(select count(*) from public.gym_roles r where r.user_id=uid and r.revoked_at is null),
  'linkedGymCards',(select count(*) from public.gym_members m where m.linked_user_id=uid),
  'activeExports',(select count(*) from private.jobs j where j.kind='account.export' and j.user_id=uid and j.status in ('queued','running')),
  'photos',(select count(*) from public.assets a where a.owner_id=uid and a.status='active'),
  'subscription','none',
  'erasureDays',30,
  'consequences',jsonb_build_array('sign_out_everywhere','personal_data_erased','gym_records_kept_by_gym','store_subscription_not_cancelled','export_first'));
end $$;

-- Step 1 for one account. Shared by the request and by the restore replay. A role that is the last live owner of an open
-- gym is left as it is (the gym guard refuses to revoke it): the request refuses sole owners first, so only a restored
-- snapshot reaches this, and the erased actor's role is inert because the actor can never be active again.
create function private.erasure_revoke(p_uid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.profiles set status='deletion_pending',updated_at=now() where id=p_uid and status<>'deletion_pending';
 update public.gym_roles r set revoked_at=now(),revoked_by=p_uid where r.user_id=p_uid and r.revoked_at is null
  and not (r.role='owner'
   and not exists(select 1 from public.gym_roles o where o.gym_id=r.gym_id and o.user_id<>p_uid and o.role='owner' and o.revoked_at is null)
   and exists(select 1 from public.gyms g where g.id=r.gym_id and g.closed_at is null));
 update private.jobs set status='cancelled',lease_owner=null,lease_expires_at=null,last_error_code='ACCOUNT_ERASURE',revision=revision+1,updated_at=now()
  where kind='account.export' and user_id=p_uid and status in ('queued','running');
 delete from private.account_exports where owner_id=p_uid;
 delete from auth.sessions where user_id=p_uid;
 update auth.users set banned_until=now()+interval '100 years' where id=p_uid;
end $$;
revoke all on function private.erasure_revoke(uuid) from public,anon,authenticated;

create function private.account_deletion_request(p_operation_id uuid,p_confirmed boolean,p_source text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();e private.account_erasures;jid uuid;owned jsonb;
begin
 if uid is null then raise exception 'Active account required' using errcode='42501'; end if;
 if p_operation_id is null or p_source is null or p_source not in ('app','web') then raise exception 'Invalid deletion request' using errcode='22023'; end if;
 select * into e from private.account_erasures where operation_id=p_operation_id;
 if found then
  if e.actor_id<>uid then raise exception 'Operation ID already used' using errcode='PT409'; end if;
  return private.erasure_view(e);
 end if;
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 if p_confirmed is not true then raise exception 'Confirm the deletion' using errcode='22023'; end if;
 if not private.recent_sign_in() then raise exception 'Reauthentication required: sign in again to delete your account' using errcode='42501'; end if;
 owned:=private.sole_owner_gyms(uid);
 if jsonb_array_length(owned)>0 then
  raise exception 'Transfer ownership of your gym, or close it, before deleting your account' using errcode='PT409',detail=owned::text;
 end if;
 perform private.erasure_revoke(uid);
 insert into private.jobs(kind,scope,user_id,dedupe_key,max_attempts) values('account.erase','user',uid,'account.erase:'||uid::text,10) returning id into jid;
 insert into private.account_erasures(actor_id,job_id,operation_id,source,requested_at,due_at,revoked_at,objects_after)
  values(uid,jid,p_operation_id,p_source,now(),now()+interval '30 days',now(),now()+interval '7500 seconds') returning * into e;
 return private.erasure_view(e);
end $$;

-- Progress by request ID, for the service role only: status and dates only, no account or personal field.
create function private.account_deletion_status(p_request uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e private.account_erasures;
begin
 select * into e from private.account_erasures where id=p_request;
 if not found then raise exception 'Request not found' using errcode='PT404'; end if;
 return private.erasure_view(e);
end $$;
revoke all on function private.account_deletion_preview(),private.account_deletion_request(uuid,boolean,text),private.account_deletion_status(uuid) from public,anon,authenticated;
grant execute on function private.account_deletion_preview(),private.account_deletion_request(uuid,boolean,text) to authenticated;
create function public.account_deletion_preview_v1() returns jsonb language sql security invoker set search_path='' as $$select private.account_deletion_preview()$$;
create function public.account_deletion_request_v1(p_operation_id uuid,p_confirmed boolean,p_source text default 'app') returns jsonb language sql security invoker set search_path='' as $$select private.account_deletion_request(p_operation_id,p_confirmed,p_source)$$;
-- Status by request ID, for support and operator tooling (service role). No RPC is executable by anon (the plans and food
-- guards), and the account is banned from step 1, so a public status page goes through a server-side function (PL).
create function public.account_deletion_status_v1(p_request uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.account_deletion_status(p_request)$$;
revoke all on function public.account_deletion_preview_v1(),public.account_deletion_request_v1(uuid,boolean,text),public.account_deletion_status_v1(uuid) from public,anon,authenticated;
grant execute on function public.account_deletion_preview_v1(),public.account_deletion_request_v1(uuid,boolean,text) to authenticated;
grant execute on function private.account_deletion_status(uuid),public.account_deletion_status_v1(uuid) to service_role;

-- Steps 4 and 5 for one account: every registry relation marked purge, in its order (relations sharing an order go in one
-- statement, so the session and occurrence references between them resolve together), then the profile. Shared by the
-- worker and the restore replay.
create function private.erasure_purge_rows(p_uid uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o integer;stmt text;counts jsonb:='{}'::jsonb;n integer;e record;
begin
 for o in select distinct purge_order from private.personal_entities where erase='purge' order by purge_order loop
  select 'with '||string_agg(format('%I as (delete from %s x where x.%I=$1 returning 1)',p.entity,p.relation::regclass,p.owner_column),',')
    ||' select '||string_agg(format('(select count(*) from %I)',p.entity),'+')
   into stmt from private.personal_entities p where p.erase='purge' and p.purge_order=o;
  execute stmt using p_uid into n;
  counts:=counts||jsonb_build_object(o::text,n);
 end loop;
 delete from public.profiles where id=p_uid;
 return counts;
end $$;
revoke all on function private.erasure_purge_rows(uuid) from public,anon,authenticated;

-- Worker side (service role).
create function private.erasure_for_job(p_job uuid,p_worker text) returns private.account_erasures language plpgsql security definer set search_path='' as $$
declare e private.account_erasures;
begin
 perform private.account_lease(p_job,p_worker,'account.erase');
 select * into e from private.account_erasures where job_id=p_job for update;
 if not found then raise exception 'Erasure not found' using errcode='PT404'; end if;
 return e;
end $$;
revoke all on function private.erasure_for_job(uuid,text) from public,anon,authenticated;

-- What the worker does next for this job.
create function private.account_erasure_next(p_job uuid,p_worker text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.account_erasures;
begin
 e:=private.erasure_for_job(p_job,p_worker);
 return jsonb_build_object('requestId',e.id,'actorId',e.actor_id,'requestedAt',e.requested_at,
  'next',case when e.tombstoned_at is null then 'tombstone' when e.objects_cleared_at is null and now()<e.objects_after then 'wait'
   when e.objects_cleared_at is null then 'objects' when e.rows_purged_at is null then 'purge' when e.auth_deleted_at is null then 'auth' else 'done' end,
  'waitUntil',e.objects_after,'buckets',to_jsonb(private.personal_buckets()));
end $$;

-- Step 2, after the register confirmed the append: only now is erased_at set.
create function private.account_erasure_tombstoned(p_job uuid,p_worker text,p_receipt text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.account_erasures;
begin
 e:=private.erasure_for_job(p_job,p_worker);
 if p_receipt is null or length(p_receipt) not between 1 and 200 then raise exception 'A register receipt is required' using errcode='22023'; end if;
 if e.tombstoned_at is null then
  update private.account_erasures set tombstoned_at=now(),register_receipt=p_receipt,updated_at=now() where id=e.id;
  update private.actors set erased_at=coalesce(erased_at,now()) where id=e.actor_id and kind='member';
 end if;
 return private.account_erasure_next(p_job,p_worker);
end $$;

-- Puts the job back until `p_after` (the object step's wait); it is not a failed attempt.
create function private.account_job_defer(p_job uuid,p_worker text,p_after timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;
begin
 j:=private.account_lease(p_job,p_worker,'account.erase');
 if p_after is null or p_after>now()+interval '1 day' then raise exception 'Invalid deferral' using errcode='22023'; end if;
 update private.jobs set status='queued',attempts=greatest(attempts-1,0),lease_owner=null,lease_expires_at=null,run_after=p_after,revision=revision+1,updated_at=now() where id=j.id returning * into j;
 return private.account_job_view(j);
end $$;

-- Step 3 is done only when no object row is left under the account's prefix in any personal bucket.
create function private.account_erasure_objects_cleared(p_job uuid,p_worker text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.account_erasures;left_over bigint;
begin
 e:=private.erasure_for_job(p_job,p_worker);
 if e.tombstoned_at is null then raise exception 'The tombstone is not confirmed' using errcode='PT409'; end if;
 if now()<e.objects_after then raise exception 'Upload URLs issued before the request may still be live' using errcode='PT409'; end if;
 select count(*) into left_over from storage.objects o where o.bucket_id=any(private.personal_buckets()) and o.name like e.actor_id::text||'/%';
 if left_over>0 then raise exception 'Objects remain under the account prefix' using errcode='PT409'; end if;
 update private.account_erasures set objects_cleared_at=coalesce(objects_cleared_at,now()),updated_at=now() where id=e.id;
 return private.account_erasure_next(p_job,p_worker);
end $$;

create function private.account_erasure_purge(p_job uuid,p_worker text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.account_erasures;
begin
 e:=private.erasure_for_job(p_job,p_worker);
 if e.objects_cleared_at is null then raise exception 'Objects are not cleared' using errcode='PT409'; end if;
 if e.rows_purged_at is null then
  perform private.erasure_purge_rows(e.actor_id);
  update private.account_erasures set rows_purged_at=now(),updated_at=now() where id=e.id;
 end if;
 return private.account_erasure_next(p_job,p_worker);
end $$;

create function private.account_erasure_auth(p_job uuid,p_worker text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.account_erasures;
begin
 e:=private.erasure_for_job(p_job,p_worker);
 if e.rows_purged_at is null then raise exception 'Rows are not purged' using errcode='PT409'; end if;
 delete from auth.users where id=e.actor_id;
 update private.account_erasures set auth_deleted_at=coalesce(auth_deleted_at,now()),completed_at=coalesce(completed_at,now()),updated_at=now() where id=e.id;
 perform private.job_complete(p_job,p_worker,jsonb_build_object('requestId',e.id));
 return jsonb_build_object('requestId',e.id,'next','done');
end $$;

-- A failed step: the attempt is recorded, an operator alert is raised, and the job retries (account_job_failed).
-- An erasure never ends failed (PRD 22.3: "a failed purge alerts operators and retries"): its attempt cap is raised past
-- every attempt, so it is retried until it completes, and every failure alerts.
create function private.account_erasure_failed(p_job uuid,p_worker text,p_error_code text,p_retry_seconds integer) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.account_lease(p_job,p_worker,'account.erase');
 insert into private.ops_alerts(kind,job_id,error_code) values('erasure_step_failed',p_job,p_error_code);
 update private.jobs set max_attempts=greatest(max_attempts,attempts+1) where id=p_job;
 return private.account_job_failed(p_job,p_worker,p_error_code,p_retry_seconds);
end $$;

-- Deadline signal (003 3.11): exports past their 24 hours and erasures past their 30 days, each alerted once.
create function private.account_lifecycle_overdue() returns jsonb language plpgsql security definer set search_path='' as $$
declare late jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('jobId',j.id,'kind',j.kind,'status',j.status,'dueBy',coalesce(e.due_at,j.deadline)) order by j.created_at),'[]'::jsonb) into late
 from private.jobs j left join private.account_erasures e on e.job_id=j.id
 where (j.kind='account.export' and j.status in ('queued','running','failed') and j.deadline<=now())
    or (j.kind='account.erase' and e.completed_at is null and e.due_at<=now());
 insert into private.ops_alerts(kind,job_id,error_code)
  select 'deadline_missed',(x->>'jobId')::uuid,'DEADLINE_MISSED' from jsonb_array_elements(late) x
  where not exists(select 1 from private.ops_alerts a where a.job_id=(x->>'jobId')::uuid and a.kind='deadline_missed');
 return late;
end $$;
revoke all on function private.account_erasure_next(uuid,text),private.account_erasure_tombstoned(uuid,text,text),private.account_job_defer(uuid,text,timestamptz),
 private.account_erasure_objects_cleared(uuid,text),private.account_erasure_purge(uuid,text),private.account_erasure_auth(uuid,text),
 private.account_erasure_failed(uuid,text,text,integer),private.account_lifecycle_overdue() from public,anon,authenticated;
grant execute on function private.account_erasure_next(uuid,text),private.account_erasure_tombstoned(uuid,text,text),private.account_job_defer(uuid,text,timestamptz),
 private.account_erasure_objects_cleared(uuid,text),private.account_erasure_purge(uuid,text),private.account_erasure_auth(uuid,text),
 private.account_erasure_failed(uuid,text,text,integer),private.account_lifecycle_overdue() to service_role;
create function public.account_erasure_next_v1(p_job uuid,p_worker text) returns jsonb language sql security invoker set search_path='' as $$select private.account_erasure_next(p_job,p_worker)$$;
create function public.account_erasure_tombstoned_v1(p_job uuid,p_worker text,p_receipt text) returns jsonb language sql security invoker set search_path='' as $$select private.account_erasure_tombstoned(p_job,p_worker,p_receipt)$$;
create function public.account_job_defer_v1(p_job uuid,p_worker text,p_after timestamptz) returns jsonb language sql security invoker set search_path='' as $$select private.account_job_defer(p_job,p_worker,p_after)$$;
create function public.account_erasure_objects_cleared_v1(p_job uuid,p_worker text) returns jsonb language sql security invoker set search_path='' as $$select private.account_erasure_objects_cleared(p_job,p_worker)$$;
create function public.account_erasure_purge_v1(p_job uuid,p_worker text) returns jsonb language sql security invoker set search_path='' as $$select private.account_erasure_purge(p_job,p_worker)$$;
create function public.account_erasure_auth_v1(p_job uuid,p_worker text) returns jsonb language sql security invoker set search_path='' as $$select private.account_erasure_auth(p_job,p_worker)$$;
create function public.account_erasure_failed_v1(p_job uuid,p_worker text,p_error_code text,p_retry_seconds integer default 300) returns jsonb language sql security invoker set search_path='' as $$select private.account_erasure_failed(p_job,p_worker,p_error_code,p_retry_seconds)$$;
create function public.account_lifecycle_overdue_v1() returns jsonb language sql security invoker set search_path='' as $$select private.account_lifecycle_overdue()$$;
revoke all on function public.account_erasure_next_v1(uuid,text),public.account_erasure_tombstoned_v1(uuid,text,text),public.account_job_defer_v1(uuid,text,timestamptz),
 public.account_erasure_objects_cleared_v1(uuid,text),public.account_erasure_purge_v1(uuid,text),public.account_erasure_auth_v1(uuid,text),
 public.account_erasure_failed_v1(uuid,text,text,integer),public.account_lifecycle_overdue_v1() from public,anon,authenticated;
grant execute on function public.account_erasure_next_v1(uuid,text),public.account_erasure_tombstoned_v1(uuid,text,text),public.account_job_defer_v1(uuid,text,timestamptz),
 public.account_erasure_objects_cleared_v1(uuid,text),public.account_erasure_purge_v1(uuid,text),public.account_erasure_auth_v1(uuid,text),
 public.account_erasure_failed_v1(uuid,text,text,integer),public.account_lifecycle_overdue_v1() to service_role;

-- Restore replay (PL-5's runbook, run as postgres in the isolated restored project before it serves anyone). `p_entries` is
-- the external register's list: [{"actorId": uuid, "erasedAt": time, "jobId": uuid}]. Every listed account, and every
-- account already marked erased, is revoked, marked erased and purged in the erasure order. Object rows under a tombstoned
-- prefix are removed only when `p_drop_object_rows` says the restore has no object copy (R-7); otherwise the runbook deletes
-- the objects through the Storage API and restore_check confirms none is left.
create function private.restore_tombstones(p_entries jsonb,p_drop_object_rows boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare entry jsonb;uid uuid;done jsonb:='[]'::jsonb;
begin
 if jsonb_typeof(p_entries)<>'array' or p_drop_object_rows is null
   or exists(select 1 from jsonb_array_elements(p_entries) e where jsonb_typeof(e)<>'object' or e->>'actorId' is null) then
  raise exception 'Invalid register' using errcode='22023';
 end if;
 for uid in
  select distinct x.id from (
   select (e->>'actorId')::uuid as id from jsonb_array_elements(p_entries) e
   union select a.id from private.actors a where a.erased_at is not null and a.kind='member') x
 loop
  select e into entry from jsonb_array_elements(p_entries) e where (e->>'actorId')::uuid=uid limit 1;
  insert into private.actors(id,kind,erased_at) values(uid,'member',coalesce((entry->>'erasedAt')::timestamptz,now())) on conflict(id) do nothing;
  update private.actors set erased_at=coalesce(erased_at,(entry->>'erasedAt')::timestamptz,now()) where id=uid;
  perform private.erasure_revoke(uid);
  update private.jobs set status='cancelled',lease_owner=null,lease_expires_at=null,last_error_code='RESTORE_TOMBSTONE',revision=revision+1,updated_at=now()
   where user_id=uid and status in ('queued','running');
  if p_drop_object_rows then
   perform set_config('storage.allow_delete_query','true',true);
   delete from storage.objects o where o.bucket_id=any(private.personal_buckets()) and o.name like uid::text||'/%';
  end if;
  perform private.erasure_purge_rows(uid);
  delete from auth.users where id=uid;
  done:=done||to_jsonb(uid);
 end loop;
 -- A restored account that was a gym's last owner keeps an inert owner role: the gym needs a new owner (support).
 return jsonb_build_object('purged',done,'remaining',private.restore_check(p_entries),
  'gymsNeedingOwner',coalesce((select jsonb_agg(distinct r.gym_id) from public.gym_roles r
   join private.actors a on a.id=r.user_id and a.erased_at is not null where r.role='owner' and r.revoked_at is null),'[]'::jsonb));
end $$;

-- What is left of tombstoned accounts: personal rows, profiles, auth users and object rows. Empty means clients may connect.
create function private.restore_check(p_entries jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid;e private.personal_entities;n bigint;left_over jsonb:='[]'::jsonb;
begin
 for uid in
  select distinct x.id from (select (v->>'actorId')::uuid as id from jsonb_array_elements(p_entries) v
   union select a.id from private.actors a where a.erased_at is not null and a.kind='member') x
 loop
  for e in select * from private.personal_entities where erase in ('purge','profile','auth') and owner_column is not null loop
   execute format('select count(*) from %s x where x.%I=$1',e.relation::regclass,e.owner_column) using uid into n;
   if n>0 then left_over:=left_over||jsonb_build_array(jsonb_build_object('actorId',uid,'entity',e.entity,'rows',n)); end if;
  end loop;
  select count(*) into n from storage.objects o where o.bucket_id=any(private.personal_buckets()) and o.name like uid::text||'/%';
  if n>0 then left_over:=left_over||jsonb_build_array(jsonb_build_object('actorId',uid,'entity','objects','rows',n)); end if;
  if not exists(select 1 from private.actors a where a.id=uid and a.erased_at is not null) then
   left_over:=left_over||jsonb_build_array(jsonb_build_object('actorId',uid,'entity','actors','rows',0));
  end if;
 end loop;
 return left_over;
end $$;
revoke all on function private.restore_tombstones(jsonb,boolean),private.restore_check(jsonb) from public,anon,authenticated,service_role;

-- The erasure record itself joins the registry: it outlives the account, with no personal field, so the request ID keeps
-- answering and the deadline signal can be checked.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,reason) values
 ('account_erasures','private.account_erasures','actor_id','exclude','keep','Erasure request record: actor id, request id, step times and the register receipt; no personal field.');
