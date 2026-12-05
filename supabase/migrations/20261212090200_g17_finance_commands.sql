-- G17.api part 3: atomic correction groups and front-desk requests on top of the gym command core, and the gym command wrapper that
-- routes to them (PRD 12.1, 13.3, 13.4; AC11, AC20, AC35, AC43). Additive to G16.api's `private.gym_command` (replaced here, same
-- scope, privacy and foreign-ID checks, plus the read-only state, the front-desk duplicate-reference rule and 409 for a conflict).

-- 1. What an approver sees before approving: today's price and dates, every conflict, and the money already received.
create function private.gym_request_projection(p_gym uuid,p_request uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.gym_requests;g public.gyms;m public.gym_members;today date;latest public.gym_plans;proposed public.gym_plans;ends date;conflicts text[]:='{}';
 prev public.gym_memberships;cur public.gym_memberships;credit bigint;body jsonb;
begin
 select * into r from public.gym_requests where id=p_request and gym_id=p_gym;
 if not found then raise exception 'Request not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=p_gym;today:=(now() at time zone g.timezone)::date;
 select * into m from public.gym_members where id=r.member_id and gym_id=p_gym;
 credit:=coalesce((private.gym_balance(p_gym,r.member_id)->>'credit')::bigint,0);
 if r.type in ('membership.issue','membership.renew') then
  select * into latest from public.gym_plans where gym_id=p_gym and id=r.plan_id order by version desc limit 1;
  select * into proposed from public.gym_plans where gym_id=p_gym and id=r.plan_id and version=r.plan_version;
  if latest.id is null then conflicts:=array_append(conflicts,'PLAN_UNKNOWN');
  else
   if latest.archived then conflicts:=array_append(conflicts,'PLAN_ARCHIVED'); end if;
   ends:=private.membership_end(r.starts_on,latest.duration_value,latest.duration_unit);
   if m.archived then conflicts:=array_append(conflicts,'MEMBER_ARCHIVED'); end if;
   if exists(select 1 from public.gym_memberships x where x.gym_id=p_gym and x.member_id=r.member_id and x.cancelled_on is null and daterange(x.starts_on,x.ends_on,'[)') && daterange(r.starts_on,ends,'[)')) then conflicts:=array_append(conflicts,'MEMBERSHIP_OVERLAP'); end if;
   if r.type='membership.renew' then
    select * into prev from public.gym_memberships where id=r.renewal_of and gym_id=p_gym and member_id=r.member_id;
    if not found then conflicts:=array_append(conflicts,'RENEWAL_TARGET_UNKNOWN');
    elsif prev.ends_on>=today and r.starts_on<>prev.ends_on then conflicts:=array_append(conflicts,'RENEWAL_MUST_START_AT_PREVIOUS_END'); end if;
   end if;
  end if;
  body:=jsonb_build_object('plan',case when latest.id is not null then jsonb_build_object('id',latest.id,'version',latest.version,'code',latest.code,'name',latest.name,'feePaise',latest.fee_paise,'durationValue',latest.duration_value,'durationUnit',latest.duration_unit) end,
   'proposedFeePaise',proposed.fee_paise,'feeChanged',proposed.id is null or proposed.fee_paise is distinct from latest.fee_paise,'startsOn',r.starts_on,'endsOn',ends,'validThrough',ends-1);
 else
  select * into cur from public.gym_memberships where id=r.membership_id and gym_id=p_gym and member_id=r.member_id;
  if not found then conflicts:=array_append(conflicts,'MEMBERSHIP_UNKNOWN'); elsif cur.cancelled_on is not null then conflicts:=array_append(conflicts,'MEMBERSHIP_ALREADY_CANCELLED'); end if;
  body:=jsonb_build_object('membership',jsonb_build_object('id',cur.id,'revision',cur.revision,'startsOn',cur.starts_on,'endsOn',cur.ends_on),'effectiveOn',r.effective_on);
 end if;
 return jsonb_build_object('requestId',r.id,'type',r.type,'status',r.status,'requestRevision',r.revision,'reason',r.reason,
  'member',jsonb_build_object('id',m.id,'name',m.name,'number',m.number,'revision',m.revision),'conflicts',to_jsonb(conflicts),'receivedCreditPaise',credit,
  'previewHash',md5(jsonb_build_object('request',r.id,'revision',r.revision,'body',body,'member',m.revision,'conflicts',conflicts,'today',today,'credit',credit)::text))||body;
end $$;
revoke all on function private.gym_request_projection(uuid,uuid) from public,anon,authenticated;

create function private.gym_request_preview(p_gym uuid,p_request uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'Owner or manager approval required' using errcode='42501'; end if;
 return private.gym_request_projection(p_gym,p_request);
end $$;
revoke all on function private.gym_request_preview(uuid,uuid) from public,anon;
grant execute on function private.gym_request_preview(uuid,uuid) to authenticated;
create function public.gym_request_preview_v1(p_gym uuid,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_request_preview(p_gym,p_request)$$;
revoke all on function public.gym_request_preview_v1(uuid,uuid) from public,anon;
grant execute on function public.gym_request_preview_v1(uuid,uuid) to authenticated;

-- 2. The commands. Scope is checked before the lock, the lock before the replay lookup (architecture 003 4.3).
create function private.gym_finance_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
  if exists(select 1 from public.gym_correction_groups where id=grp) then raise exception 'This group ID is already used' using errcode='PT409'; end if;
  if coalesce(jsonb_typeof(steps),'')<>'array' or coalesce(jsonb_typeof(body->'members'),'')<>'array' or jsonb_array_length(steps) not between 1 and 6 or jsonb_array_length(body->'members') not between 1 and 2 then raise exception 'A correction group has one to six steps and one or two members' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(body->'members') e where e->>'memberId' is null or e->>'expectedRevision' is null) then raise exception 'Each member needs an ID and the revision you reviewed' using errcode='PT422'; end if;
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
end $$;
revoke all on function private.gym_finance_command(jsonb) from public,anon,authenticated;

-- 3. The gym command wrapper: G16.api's scope, privacy and foreign-ID checks, then the read-only state and the front-desk
-- duplicate-reference rule (003 section 10, F-8d), then the right core. A conflict is 409, never 500.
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
   if kind='payment.record' and scope='front_desk' and body->>'reviewDuplicateReference'='true' then raise exception 'A duplicate payment reference needs an owner or manager review' using errcode='42501'; end if;
  end if;
 end if;
 if kind in ('finance.group','request.prepare','request.approve','request.reject','request.cancel') then return private.gym_finance_command(p_command); end if;
 return private.gym_command_core(p_command);
exception
 when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
 when serialization_failure then raise exception '%',sqlerrm using errcode='PT409';
end $$;
