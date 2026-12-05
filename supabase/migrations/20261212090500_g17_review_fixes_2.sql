-- G17.api attempt 2, part 2 (review of the attempt-2 delta): one closed gym's failure must not roll back the sweep's export purge or
-- the other gyms, and finance.group checks that steps and members are arrays in a statement of their own, so a non-array is a 422
-- whatever order the planner evaluates a condition in.
create or replace function private.gym_retention_sweep() returns jsonb language plpgsql security definer set search_path='' as $$
declare purged integer;g record;outcome jsonb;ran integer:=0;gone integer:=0;failed integer:=0;
begin
 purged:=private.gym_exports_purge();
 for g in select id from public.gyms where closed_at is not null order by id loop
  begin
   outcome:=private.gym_retention_run(g.id);
   if outcome->>'status'='removed' then gone:=gone+1; end if;
  exception when others then
   failed:=failed+1;
  end;
  ran:=ran+1;
 end loop;
 return jsonb_build_object('exportBodiesPurged',purged,'closedGyms',ran,'gymsRemoved',gone,'gymsFailed',failed);
end $$;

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
  if coalesce(jsonb_typeof(steps),'')<>'array' or coalesce(jsonb_typeof(body->'members'),'')<>'array' then raise exception 'A correction group has one to six steps and one or two members' using errcode='PT422'; end if;
  if jsonb_array_length(steps) not between 1 and 6 or jsonb_array_length(body->'members') not between 1 and 2 then raise exception 'A correction group has one to six steps and one or two members' using errcode='PT422'; end if;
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

-- The retention run removes finance correction groups with the rest of the ledger (a group is guarded like a ledger row, and blocks the gym row).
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
 foreach t in array array['gym_allocations','gym_principal_events','gym_receipts','gym_charge_adjustments','gym_payments','gym_receipt_counters','gym_charges','gym_correction_groups'] loop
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
