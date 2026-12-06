-- G17.api attempt 2: fixes from the independent security review of the final diff. Additive: it supersedes functions of
-- 20261212090000 to 090300 with create or replace and changes data; no earlier migration is edited.
-- F2 the front-desk duplicate-reference review cannot be self-granted in any spelling; F5 no hard-coded financial period (DEC-04 is
-- open); F3 expired export bodies are emptied before the retention gate and by a sweep; F4 an offboarded gym can still revoke staff;
-- F7 the lifecycle bypass is a per-transaction marker row, not a setting any session can set; F1 the external ID is staff-only in
-- the account read; F11 the group's duplicate-member check, 404 for another gym's IDs, 422 for malformed input.

-- F5. PRD 22.3: no statutory financial period is hard-coded. Until DEC-04 is recorded the schedule holds no period, so every
-- ledger and receipt row is kept. Counsel sets the period by updating this row; the guards and the retention run read it.
update private.retention_schedule set retain_months=null,
 note='No period set: DEC-04 is open, so every gym ledger and receipt row is kept. Counsel records the period here (months after the gym closes); the guard and the retention run read this row. Not a statutory period.',
 updated_at=now() where kind='gym_ledger';

-- F7. The lifecycle bypass: a marker row for (gym, this transaction), written only by the lifecycle definer functions. A session
-- cannot reach this table (RLS on, no grants), so a setting it chooses opens nothing.
create table private.gym_lifecycle_marks (
 gym_id uuid not null,
 xid xid8 not null,
 primary key(gym_id,xid)
);
alter table private.gym_lifecycle_marks enable row level security;
revoke all on private.gym_lifecycle_marks from public,anon,authenticated;
create function private.lifecycle_mark(p_gym uuid) returns void language sql security definer set search_path='' as $$
 insert into private.gym_lifecycle_marks(gym_id,xid) values(p_gym,pg_current_xact_id()) on conflict do nothing $$;
create function private.lifecycle_clear() returns void language sql security definer set search_path='' as $$
 delete from private.gym_lifecycle_marks where xid=pg_current_xact_id() $$;
create function private.lifecycle_marked(p_gym uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.gym_lifecycle_marks where gym_id=p_gym and xid=pg_current_xact_id()) $$;
revoke all on function private.lifecycle_mark(uuid) from public,anon,authenticated;
revoke all on function private.lifecycle_clear() from public,anon,authenticated;
revoke all on function private.lifecycle_marked(uuid) from public,anon,authenticated;

-- F4, F7. The write guard of an offboarded gym.
create or replace function private.guard_gym_writable() returns trigger language plpgsql security definer set search_path='' as $$
declare gid uuid; g public.gyms;
begin
 gid:=case when tg_op='DELETE' then old.gym_id else new.gym_id end;
 if private.lifecycle_marked(gid) then return case when tg_op='DELETE' then old else new end; end if;
 if tg_op='UPDATE' and tg_table_name='gym_members' then
  if (to_jsonb(new)->>'linked_user_id') is null and (to_jsonb(old)->>'linked_user_id') is not null
   and (to_jsonb(new)-'linked_user_id'-'updated_at')=(to_jsonb(old)-'linked_user_id'-'updated_at') then return new; end if;
 end if;
 -- F4: a revoke is the only role change an offboarded gym accepts: nothing that grants or widens access may change with it.
 if tg_op='UPDATE' and tg_table_name='gym_roles' and (to_jsonb(new)->>'revoked_at') is not null
  and (to_jsonb(new)-'revoked_at'-'revoked_by'-'revision'-'updated_at')=(to_jsonb(old)-'revoked_at'-'revoked_by'-'revision'-'updated_at') then return new; end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null and not (tg_op='DELETE' and g.closed_at is not null) then
  raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423';
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;

create or replace function private.guard_gym_row_writable() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if private.lifecycle_marked(old.id) then return new; end if;
 if old.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 return new;
end $$;

-- F7, F11. The lifecycle command marks the transaction instead of setting a custom setting; an unknown member is 404.
create or replace function private.gym_lifecycle_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);gym public.gyms;res jsonb;built jsonb;fp text;eid uuid;e private.gym_exports;impact jsonb;
 cancelled integer;revoked integer;closed_requests integer;unlinked integer;months integer;mem public.gym_members;why text;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope<>'owner' then raise exception 'The owner role is required' using errcode='42501'; end if;
 if kind not in ('export.request','offboard.confirm','close.confirm','erasure.request') then raise exception 'Unsupported lifecycle operation' using errcode='22023'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select * into gym from public.gyms where id=gid and closed_at is null for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 perform private.lifecycle_mark(gid);

 if kind='export.request' then
  fp:=private.gym_data_fingerprint(gid);
  update private.gym_exports set files='{}'::jsonb,purged_at=now() where gym_id=gid and purged_at is null and expires_at<=now();
  built:=private.gym_export_build(gid,fp);
  eid:=md5(oid::text||':export')::uuid;
  insert into private.gym_exports(id,gym_id,requested_by,fingerprint,manifest,files,expires_at) values(eid,gid,uid,fp,built->'manifest',built->'files',now()+interval '48 hours') returning * into e;
  res:=jsonb_build_object('exportId',eid,'status','ready','createdAt',e.created_at,'expiresAt',e.expires_at,'files',jsonb_array_length(e.manifest->'files'),'dataFingerprint',fp);

 elsif kind='offboard.confirm' then
  if gym.offboarded_at is not null then raise exception 'This gym is already offboarded' using errcode='PT409'; end if;
  impact:=private.gym_offboard_impact(gid);
  if body->>'previewHash' is distinct from impact->>'previewHash' then raise exception 'The impact changed since the preview; review it again' using errcode='PT409'; end if;
  eid:=(body->>'exportId')::uuid;
  select * into e from private.gym_exports x where x.id=eid and x.gym_id=gid;
  if eid is null or not found or e.purged_at is not null or e.expires_at<=now() then raise exception 'A ready export is required before offboarding' using errcode='PT422'; end if;
  if e.fingerprint<>private.gym_data_fingerprint(gid) then raise exception 'The export is older than the latest change; request a new one' using errcode='PT409'; end if;
  update private.jobs j set status='cancelled',lease_owner=null,lease_expires_at=null,last_error_code='GYM_OFFBOARDED',revision=j.revision+1,updated_at=now() where j.gym_id=gid and j.status in ('queued','running') and j.kind not in ('gym.export','gym.retention');
  get diagnostics cancelled=row_count;
  update public.gym_staff_invites set status='revoked',revision=revision+1,updated_at=now() where gym_id=gid and status='pending';
  get diagnostics revoked=row_count;
  update public.gym_requests set status='cancelled',decision_reason='Gym offboarded',decided_at=now(),revision=revision+1,updated_at=now() where gym_id=gid and status='pending';
  get diagnostics closed_requests=row_count;
  update public.gyms set offboarded_at=now(),revision=revision+1 where id=gid;
  insert into private.gym_lifecycle_state(gym_id,offboarded_by) values(gid,uid) on conflict(gym_id) do update set offboarded_by=excluded.offboarded_by;
  res:=jsonb_build_object('status','offboarded','exportId',eid,'cancelledJobs',cancelled,'revokedInvites',revoked,'cancelledRequests',closed_requests,'linkedMembersKept',(impact->>'linkedMembers')::integer,'personalHistory','kept');

 elsif kind='close.confirm' then
  if gym.offboarded_at is null then raise exception 'Offboard the gym before closing it' using errcode='PT409'; end if;
  if body->>'confirm' is distinct from 'close' then raise exception 'Closing needs an explicit confirmation' using errcode='PT422'; end if;
  update public.gym_members set linked_user_id=null where gym_id=gid and linked_user_id is not null;
  get diagnostics unlinked=row_count;
  update public.gyms set closed_at=now(),revision=revision+1 where id=gid;
  select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
  res:=jsonb_build_object('status','closed','unlinkedMembers',unlinked,'personalHistory','kept','ledgerRetention',jsonb_build_object('provisional',true,'months',months,'removableAfter',case when months is null then null else now()+make_interval(months=>months) end));

 else
  select * into mem from public.gym_members where gym_id=gid and id=(body->>'memberId')::uuid;
  why:=btrim(coalesce(body->>'reason',''));
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if length(why) not between 1 and 2000 then raise exception 'A reason of up to 2,000 characters is required' using errcode='PT422'; end if;
  insert into private.gym_erasure_requests(id,gym_id,member_id,requested_by,reason,ledger_rows) values(oid,gid,mem.id,uid,why,
   exists(select 1 from public.gym_charges c where c.gym_id=gid and c.member_id=mem.id) or exists(select 1 from public.gym_payments p where p.gym_id=gid and p.member_id=mem.id));
  select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
  res:=jsonb_build_object('requestId',oid,'status','logged','reviewRequired',true,'erased',false,
   'ledgerRetained',(select ledger_rows from private.gym_erasure_requests where id=oid),
   'explanation','Request logged for review. Ledger and receipt rows are kept under the retention schedule and are not erased by this request. Identifying fields are handled by the reviewed schedule, not promised here.',
   'ledgerRetention',jsonb_build_object('provisional',true,'months',months));
 end if;

 perform private.lifecycle_clear();
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,res);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,jsonb_build_object('result',res));
 return res;
exception
 when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
 when serialization_failure then raise exception '%',sqlerrm using errcode='PT409';
 when invalid_text_representation then raise exception 'A valid ID is required' using errcode='PT422';
end $$;

-- F3, F7. The retention run empties expired export bodies before its gate, and marks the transaction instead of a setting.
create or replace function private.gym_retention_run(p_gym uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.gyms;st private.gym_lifecycle_state;months integer;removed jsonb:='{}'::jsonb;n integer;t text;purged integer;
begin
 -- F3: expired export bodies go first, whatever the gate below decides.
 purged:=private.gym_exports_purge();
 select * into g from public.gyms where id=p_gym for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select * into st from private.gym_lifecycle_state l where l.gym_id=p_gym;
 select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
 if g.closed_at is null or st.legal_hold_at is not null or months is null or g.closed_at>now()-make_interval(months=>months) then
  return jsonb_build_object('status','retained','reason',case when g.closed_at is null then 'gym_open' when st.legal_hold_at is not null then 'legal_hold' when months is null then 'kept_by_schedule' else 'period_not_elapsed' end,'removed',removed,'exportBodiesPurged',purged);
 end if;
 perform private.lifecycle_mark(p_gym);
 foreach t in array array['gym_allocations','gym_principal_events','gym_receipts','gym_charge_adjustments','gym_payments','gym_receipt_counters','gym_charges'] loop
  execute format('delete from public.%I where gym_id=$1',t) using p_gym;
  get diagnostics n=row_count;
  removed:=removed||jsonb_build_object(t,n);
 end loop;
 perform private.lifecycle_clear();
 if st.offboarded_by is not null then
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(p_gym,st.offboarded_by,gen_random_uuid(),'retention.run',jsonb_build_object('removed',removed));
 end if;
 return jsonb_build_object('status','removed','removed',removed,'exportBodiesPurged',purged);
end $$;

-- F3. The entry point for the hourly retention tick (service role): empties every expired export body and runs the retention gate
-- for each closed gym. The job queue has no system scope, so the worker calls this on a timer; per-gym `gym.retention` jobs call
-- gym_retention_run, which empties that gym's expired bodies first.
create function private.gym_retention_sweep() returns jsonb language plpgsql security definer set search_path='' as $$
declare purged integer;g record;outcome jsonb;ran integer:=0;gone integer:=0;
begin
 purged:=private.gym_exports_purge();
 for g in select id from public.gyms where closed_at is not null order by id loop
  outcome:=private.gym_retention_run(g.id);
  ran:=ran+1;
  if outcome->>'status'='removed' then gone:=gone+1; end if;
 end loop;
 return jsonb_build_object('exportBodiesPurged',purged,'closedGyms',ran,'gymsRemoved',gone);
end $$;
revoke all on function private.gym_retention_sweep() from public,anon,authenticated;
grant execute on function private.gym_retention_sweep() to service_role;
create function public.gym_retention_sweep_v1() returns jsonb language sql security invoker set search_path='' as $$select private.gym_retention_sweep()$$;
revoke all on function public.gym_retention_sweep_v1() from public,anon,authenticated;
grant execute on function public.gym_retention_sweep_v1() to service_role;

-- F11. finance.group: the same member twice is refused, another gym's group or step ID is 404, a malformed ID or number is 422.
create or replace function private.gym_finance_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);res jsonb;gym public.gyms;today date;
 rid uuid;mid uuid;rtype text;mem public.gym_members;plan public.gym_plans;reqrow public.gym_requests;proj jsonb;inner_res jsonb;note text;pend integer;target_ms public.gym_memberships;
 grp uuid;steps jsonb;links jsonb:='[]'::jsonb;member_ids uuid[]:='{}';mrow record;st jsonb;sk text;sid uuid;sp jsonb;rev integer;i integer;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select * into gym from public.gyms where id=gid and closed_at is null for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if gym.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 today:=(now() at time zone gym.timezone)::date;
 if kind='request.prepare' then
  rid:=(body->>'requestId')::uuid;mid:=(body->>'memberId')::uuid;rtype:=body->>'type';note:=btrim(coalesce(body->>'reason',''));
  if rid is null or mid is null or rtype is null or rtype not in ('membership.issue','membership.renew','membership.cancel') or length(note) not between 1 and 2000 then raise exception 'A request ID, member, type and reason are required' using errcode='PT422'; end if;
  if exists(select 1 from public.gym_requests where id=rid and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from public.gym_requests where id=rid) then raise exception 'This request ID is already used' using errcode='PT409'; end if;
  select * into mem from public.gym_members where id=mid and gym_id=gid;
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  select count(*) into pend from public.gym_requests where gym_id=gid and member_id=mid and status='pending';
  if pend>=10 then raise exception 'Resolve this member''s open requests first' using errcode='PT422'; end if;
  if rtype='membership.cancel' then
   select * into target_ms from public.gym_memberships where id=(body->>'membershipId')::uuid and gym_id=gid and member_id=mid and cancelled_on is null;
   if not found or private.try_date(body->>'effectiveOn') is null then raise exception 'Choose an open membership and an effective date' using errcode='PT422'; end if;
   insert into public.gym_requests(id,gym_id,member_id,type,membership_id,effective_on,reason,requested_by) values(rid,gid,mid,rtype,target_ms.id,private.try_date(body->>'effectiveOn'),note,uid);
  else
   select * into plan from public.gym_plans where id=(body->>'planId')::uuid and gym_id=gid and version=(body->>'planVersion')::integer and not archived;
   if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if private.try_date(body->>'startsOn') is null then raise exception 'A start date is required' using errcode='PT422'; end if;
   if rtype='membership.renew' then
    select * into target_ms from public.gym_memberships where id=(body->>'renewalOf')::uuid and gym_id=gid and member_id=mid;
    if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
   end if;
   insert into public.gym_requests(id,gym_id,member_id,type,plan_id,plan_version,starts_on,renewal_of,reason,requested_by) values(rid,gid,mid,rtype,plan.id,plan.version,private.try_date(body->>'startsOn'),target_ms.id,note,uid);
  end if;
  res:=jsonb_build_object('id',rid,'status','pending','type',rtype);
 elsif kind in ('request.approve','request.reject','request.cancel') then
  rid:=(body->>'requestId')::uuid;
  if kind<>'request.cancel' and scope not in ('owner','manager') then raise exception 'Owner or manager approval required' using errcode='42501'; end if;
  select * into reqrow from public.gym_requests where id=rid and gym_id=gid for update;
  if not found then raise exception 'Request not found' using errcode='PT404'; end if;
  if kind='request.cancel' and reqrow.requested_by<>uid and scope not in ('owner','manager') then raise exception 'Only the requester or a manager can withdraw this request' using errcode='42501'; end if;
  if reqrow.status<>'pending' or body->>'expectedRevision' is null or (body->>'expectedRevision')::integer<>reqrow.revision then raise exception 'Request changed; refresh and review' using errcode='PT409'; end if;
  note:=btrim(coalesce(body->>'reason',''));
  if kind<>'request.approve' and length(note) not between 1 and 2000 then raise exception 'A reason is required' using errcode='PT422'; end if;
  if length(note)>2000 then raise exception 'The reason is at most 2000 characters' using errcode='PT422'; end if;
  if kind='request.approve' then
   proj:=private.gym_request_projection(gid,rid);
   if body->>'previewHash' is null or body->>'previewHash'<>proj->>'previewHash' then raise exception 'Price, dates or membership changed; review the preview again' using errcode='PT409'; end if;
   if jsonb_array_length(proj->'conflicts')>0 then raise exception 'The request has a conflict: %',proj->>'conflicts' using errcode='PT409'; end if;
   select * into mem from public.gym_members where id=reqrow.member_id and gym_id=gid for update;
   if reqrow.type='membership.cancel' then
    inner_res:=private.gym_command_core(jsonb_build_object('gymId',gid,'id',md5(oid::text||':cancel')::uuid,'kind','membership.cancel','payload',jsonb_build_object(
     'memberId',reqrow.member_id,'expectedRevision',mem.revision,'membershipId',reqrow.membership_id,'membershipRevision',(proj->'membership'->>'revision')::integer,'effectiveDate',reqrow.effective_on,'reason',reqrow.reason)));
    res:=jsonb_build_object('requestId',rid,'status','approved','membershipId',reqrow.membership_id);
   else
    inner_res:=private.gym_command_core(jsonb_build_object('gymId',gid,'id',md5(oid::text||':issue')::uuid,'kind','membership.issue','payload',jsonb_build_object(
     'memberId',reqrow.member_id,'expectedRevision',mem.revision,'planId',reqrow.plan_id,'planVersion',(proj->'plan'->>'version')::integer,'membershipId',md5(rid::text||':membership')::uuid,'startsOn',reqrow.starts_on)
     ||case when reqrow.renewal_of is not null then jsonb_build_object('renewalOf',reqrow.renewal_of) else '{}'::jsonb end));
    res:=jsonb_build_object('requestId',rid,'status','approved','membershipId',inner_res->>'id','endsOn',inner_res->>'endsOn');
   end if;
   update public.gym_requests set status='approved',decided_by=uid,decided_at=now(),decision_reason=nullif(note,''),result=res,revision=revision+1 where id=rid;
  else
   update public.gym_requests set status=case when kind='request.reject' then 'rejected' else 'cancelled' end,decided_by=uid,decided_at=now(),decision_reason=note,revision=revision+1 where id=rid;
   res:=jsonb_build_object('requestId',rid,'status',case when kind='request.reject' then 'rejected' else 'cancelled' end);
  end if;
 elsif kind='finance.group' then
  if scope not in ('owner','manager') then raise exception 'Finance correction permission required' using errcode='42501'; end if;
  grp:=(body->>'groupId')::uuid;note:=btrim(coalesce(body->>'reason',''));steps:=body->'steps';
  if grp is null or length(note) not between 1 and 2000 then raise exception 'A group ID and a reason are required' using errcode='PT422'; end if;
  if exists(select 1 from public.gym_correction_groups where id=grp and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from public.gym_correction_groups where id=grp) then raise exception 'This group ID is already used' using errcode='PT409'; end if;
  if coalesce(jsonb_typeof(steps),'')<>'array' or coalesce(jsonb_typeof(body->'members'),'')<>'array' or jsonb_array_length(steps) not between 1 and 6 or jsonb_array_length(body->'members') not between 1 and 2 then raise exception 'A correction group has one to six steps and one or two members' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(body->'members') e where e->>'memberId' is null or e->>'expectedRevision' is null) then raise exception 'Each member needs an ID and the revision you reviewed' using errcode='PT422'; end if;
  if (select count(distinct e->>'memberId') from jsonb_array_elements(body->'members') e)<>jsonb_array_length(body->'members') then raise exception 'Each member appears once' using errcode='PT422'; end if;
  for mrow in select (e->>'memberId')::uuid m_id,(e->>'expectedRevision')::integer rev from jsonb_array_elements(body->'members') e order by 1 loop
   select * into mem from public.gym_members where id=mrow.m_id and gym_id=gid for update;
   if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if mem.revision<>mrow.rev then raise exception 'Member account changed; review current amounts' using errcode='40001'; end if;
   member_ids:=member_ids||mrow.m_id;
  end loop;
  if cardinality(member_ids)<>jsonb_array_length(body->'members') then raise exception 'Each member appears once' using errcode='PT422'; end if;
  for i in 0..jsonb_array_length(steps)-1 loop
   st:=steps->i;sk:=st->>'kind';sid:=(st->>'id')::uuid;sp:=st->'payload';
   if sk is null or sk not in ('payment.reverse','payment.refund','payment.record','charge.waive','credit.apply') or sid is null or jsonb_typeof(sp)<>'object' then raise exception 'Step % is not a finance step with an ID and a payload',i+1 using errcode='PT422'; end if;
   if (sp->>'memberId') is null or not ((sp->>'memberId')::uuid=any(member_ids)) then raise exception 'Step % names a member outside the group',i+1 using errcode='PT422'; end if;
   if exists(select 1 from public.gym_commands where id=sid and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if exists(select 1 from public.gym_commands where id=sid) then raise exception 'Step ID already used' using errcode='PT409'; end if;
   perform private.assert_no_health_scope(sp);
   perform private.assert_gym_ids_not_foreign(gid,sk,sp);
   select revision into rev from public.gym_members where id=(sp->>'memberId')::uuid and gym_id=gid;
   inner_res:=private.gym_command_core(jsonb_build_object('gymId',gid,'id',sid,'kind',sk,'payload',(sp-'expectedRevision')||jsonb_build_object('expectedRevision',rev)));
   links:=links||jsonb_build_array(jsonb_build_object('position',i+1,'kind',sk,'memberId',sp->>'memberId','stepId',sid,'entityId',inner_res->>'id','receipt',inner_res->>'receipt'));
  end loop;
  insert into public.gym_correction_groups(id,gym_id,reason,links,actor_id) values(grp,gid,note,links,uid);
  res:=jsonb_build_object('groupId',grp,'steps',links,'balances',(select jsonb_object_agg(m::text,private.gym_balance(gid,m)) from unnest(member_ids) m));
 else raise exception 'Unsupported gym operation' using errcode='22023';
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,res);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,jsonb_build_object('result',res-'balances','requestId',rid,'groupId',grp));
 return res;
exception
 when invalid_text_representation or invalid_datetime_format or numeric_value_out_of_range then raise exception 'A valid ID, date or number is required' using errcode='PT422';
end $$;

-- F2. The gym command wrapper.
create or replace function private.gym_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;kind text;body jsonb;scope text;
begin
 gid:=(p_command->>'gymId')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if private.member_active() and gid is not null and jsonb_typeof(body)='object' then
  scope:=private.gym_scope(gid);
  if kind='gym.create' then
   if exists(select 1 from public.gyms where id=gid) and scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
  else
   if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if scope='member' then raise exception 'A staff role is required' using errcode='42501'; end if;
  end if;
  perform private.assert_no_health_scope(body);
  perform private.assert_gym_ids_not_foreign(gid,kind,body);
  if kind<>'gym.create' then
   if exists(select 1 from public.gyms g where g.id=gid and g.offboarded_at is not null)
    and not exists(select 1 from public.gym_commands c where c.gym_id=gid and c.id::text=p_command->>'id') then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
   -- F2: the core casts this field with ::boolean, which accepts 'yes', '1', 't', 'on' and prefixes. Front desk never sends the key
   -- at all, and anyone else must send a real boolean.
   if kind='payment.record' and body ? 'reviewDuplicateReference' then
    if scope='front_desk' then raise exception 'A duplicate payment reference needs an owner or manager review' using errcode='42501'; end if;
    if jsonb_typeof(body->'reviewDuplicateReference')<>'boolean' then raise exception 'reviewDuplicateReference must be true or false' using errcode='PT422'; end if;
   end if;
  end if;
 end if;
 if kind in ('finance.group','request.prepare','request.approve','request.reject','request.cancel') then return private.gym_finance_command(p_command); end if;
 return private.gym_command_core(p_command);
exception
 when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
 when serialization_failure then raise exception '%',sqlerrm using errcode='PT409';
end $$;

-- F1. The external ID is staff-only in the account read (the direct table read is G18.api's open finding).
create or replace function private.gym_account(p_gym uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;staff boolean;pending boolean;credit bigint;
begin
 if not private.gym_record_access(p_gym,p_member) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 staff:=private.gym_role(p_gym) is not null;
 select jsonb_build_object('member',case when staff then to_jsonb(m) else to_jsonb(m)-'notes'-'tags'-'external_id' end,
  'memberships',(select coalesce(jsonb_agg(to_jsonb(x) order by starts_on desc,id),'[]') from public.gym_memberships x where gym_id=p_gym and member_id=p_member),
  'charges',(select coalesce(jsonb_agg(to_jsonb(x) order by due_on,id),'[]') from public.gym_charges x where gym_id=p_gym and member_id=p_member),
  'adjustments',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.gym_charge_adjustments x where gym_id=p_gym and member_id=p_member),
  'payments',(select coalesce(jsonb_agg(to_jsonb(x) order by received_at desc,id),'[]') from public.gym_payments x where gym_id=p_gym and member_id=p_member),
  'receipts',(select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('status',case when x.kind<>'payment' then 'issued'
     when coalesce((select sum(e.amount_paise) from public.gym_principal_events e where e.payment_id=x.payment_id and e.event_type='reversal'),0)>=(select p.amount_paise from public.gym_payments p where p.id=x.payment_id) then 'reversed'
     when coalesce((select sum(e.amount_paise) from public.gym_principal_events e where e.payment_id=x.payment_id and e.event_type='reversal'),0)>0 then 'partly_reversed' else 'valid' end) order by issued_at desc,id),'[]') from public.gym_receipts x where gym_id=p_gym and member_id=p_member),
  'principal',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.gym_principal_events x where gym_id=p_gym and member_id=p_member),
  'allocations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.gym_allocations x where gym_id=p_gym and member_id=p_member),
  'visits',(select coalesce(jsonb_agg(to_jsonb(x) order by occurred_at desc,id),'[]') from (select * from public.gym_visits where gym_id=p_gym and member_id=p_member order by occurred_at desc,id limit 100) x),
  'balance',private.gym_balance(p_gym,p_member)) into result from public.gym_members m where gym_id=p_gym and id=p_member;
 if result is null then raise exception 'Member not found' using errcode='PT404';end if;
 if staff then
  select exists(select 1 from public.gym_requests r where r.gym_id=p_gym and r.member_id=p_member and r.status='pending' and r.type in ('membership.issue','membership.renew')) into pending;
  credit:=(result->'balance'->>'credit')::bigint;
  result:=result||jsonb_build_object('requests',(select coalesce(jsonb_agg(to_jsonb(r)-'result' order by r.created_at desc,r.id),'[]') from public.gym_requests r where r.gym_id=p_gym and r.member_id=p_member),
   'creditLabel',case when credit>0 and pending then 'pending_membership_approval' when credit>0 then 'unapplied_credit' end);
 end if;
 return result;
end $$;
