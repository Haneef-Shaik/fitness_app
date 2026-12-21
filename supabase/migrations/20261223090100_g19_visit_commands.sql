-- G19.api part 2: the commands and the read routes (PRD 15.1, 17, 20.1.1; AC08, AC24, AC32, AC37, AC39).
--   gym_poster_command_v1   poster.issue, poster.revoke           owner, manager
--   gym_poster_v1           the current poster and its versions   any staff role
--   gym_checkin_v1          a linked adult's own check-in         the linked member
--   gym_command_v1          visit.record, visit.review, visit.rebuild, visit.reconcile, visit.import (routed from the existing wrapper)
--   gym_visit_import_preview_v1                                   owner, manager
--   gym_visits_v1           the evidence behind each visit        any staff role
--   gym_my_visits_v1        a member's own visits, pinned keys    the linked member
-- Behaviour changes to know: visit.record now keeps a visit for an archived register row (reason `archived`, it cannot rank) instead of
-- refusing it, because "archived at occurrence" is a fact kept as history; an unlinked row is kept the same way (reason `not_linked`).
-- Every refusal that stores nothing is raised (and so rolls back). A member route returns only decided keys; the device id, the external
-- event id, actor keys and the evidence flags stay staff-side.

-- 1. A strict ISO-8601 instant. Postgres also accepts words such as 'yesterday' or 'now', which a client must never be able to send.
create function private.visit_ts(p text) returns timestamptz language plpgsql stable set search_path='' as $$
begin
 if p is null or p !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$' then return null; end if;
 return p::timestamptz;
exception when others then return null;
end $$;
revoke all on function private.visit_ts(text) from public,anon,authenticated;

-- 2. The one answer every visit route builds from the stored rows.
create function private.visit_answer(p_visit uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',v.id,'localDate',v.local_date,'verification',v.verification,'eligible',e.eligible,'reasons',to_jsonb(e.reasons),'eligibilityVersion',e.version,
  'counted',exists(select 1 from private.gym_visit_days d where d.visit_id=v.id),
  'duplicate',exists(select 1 from public.gym_visits o where o.gym_id=v.gym_id and o.member_id=v.member_id and o.local_date=v.local_date and o.id<>v.id and (o.received_at,o.id)<(v.received_at,v.id)))
 from public.gym_visits v join private.gym_visit_eligibility e on e.visit_id=v.id where v.id=p_visit order by e.version desc limit 1
$$;
revoke all on function private.visit_answer(uuid) from public,anon,authenticated;

-- 3. One event in: the visit row, its evidence, its first eligibility version and the day's counting visit.
create function private.visit_event_insert(p_gym uuid,p_member uuid,p_visit uuid,p_occurred timestamptz,p_source text,p_verification text,p_class text,p_actor uuid,p_op uuid,p_band text,p_poster integer,p_skew text,p_device text,p_ext text,p_orig_op uuid,p_orig_actor uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare tz text;d date;
begin
 select timezone into tz from public.gyms where id=p_gym;
 d:=(p_occurred at time zone tz)::date;
 insert into public.gym_visits(id,gym_id,member_id,occurred_at,local_date,source,verification,eligible,reason,actor_id,received_at) values(p_visit,p_gym,p_member,p_occurred,d,p_source,p_verification,false,'Pending evaluation',p_actor,clock_timestamp());
 insert into private.gym_visit_meta(visit_id,gym_id,member_id,local_date,mutation_key,base_class,location_band,poster_version,device_id,external_event_id,skew_review,reconciled_original_op,reconciled_original_actor)
  values(p_visit,p_gym,p_member,d,p_op,p_class,p_band,p_poster,p_device,p_ext,p_skew,p_orig_op,p_orig_actor);
 perform private.visit_eligibility_append(p_visit,'occurrence','occurrence',p_op);
 perform private.gym_visit_day_settle(p_gym,p_member,d);
 return private.visit_answer(p_visit);
end $$;
revoke all on function private.visit_event_insert(uuid,uuid,uuid,timestamptz,text,text,text,uuid,uuid,text,integer,text,text,text,uuid,uuid) from public,anon,authenticated;

-- Why an instant needs a time review: a device clock more than ten minutes from the server, or an event that reaches the server more than 72 hours late.
create function private.visit_skew(p_occurred timestamptz,p_client timestamptz) returns text language sql stable set search_path='' as $$
 select case when p_client is not null and abs(extract(epoch from p_client-now()))>600 then 'clock_skew' when now()-p_occurred>interval '72 hours' then 'late_sync' end
$$;
revoke all on function private.visit_skew(timestamptz,timestamptz) from public,anon,authenticated;

-- 4. Posters.
create function private.gym_poster_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();scope text;g public.gyms;previous public.gym_commands;fp text:=md5(p_command::text);result jsonb;ver integer;k private.gym_poster_keys;
begin
 if not private.member_active() or jsonb_typeof(p_command)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if gid is null or oid is null or jsonb_typeof(body)<>'object' or kind not in ('poster.issue','poster.revoke') then raise exception 'A valid poster command is required' using errcode='PT422'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'An owner or manager is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 if kind='poster.issue' then
  if body-'revokePrevious'<>'{}'::jsonb or (body ? 'revokePrevious' and jsonb_typeof(body->'revokePrevious')<>'boolean') then raise exception 'Unsupported poster option' using errcode='PT422'; end if;
  select coalesce(max(version),0)+1 into ver from private.gym_poster_keys where gym_id=gid;
  insert into private.gym_poster_keys(gym_id,version,secret,issued_by) values(gid,ver,extensions.gen_random_bytes(32),uid);
  if coalesce((body->>'revokePrevious')::boolean,false) then update private.gym_poster_keys set revoked_by=uid,revoked_at=now() where gym_id=gid and version<ver and revoked_at is null; end if;
  select * into k from private.gym_poster_keys where gym_id=gid and version=ver;
  result:=jsonb_build_object('version',ver,'payload',private.poster_text(gid,ver),'issuedAt',k.issued_at);
 else
  if body-'version'<>'{}'::jsonb or jsonb_typeof(body->'version')<>'number' or (body->>'version') !~ '^[1-9][0-9]{0,5}$' then raise exception 'A poster version is required' using errcode='PT422'; end if;
  ver:=(body->>'version')::integer;
  select * into k from private.gym_poster_keys where gym_id=gid and version=ver for update;
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if k.revoked_at is null then update private.gym_poster_keys set revoked_by=uid,revoked_at=now() where gym_id=gid and version=ver returning * into k; end if;
  result:=jsonb_build_object('version',ver,'revokedAt',k.revoked_at);
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fp,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,jsonb_build_object('version',ver));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'A valid poster command is required' using errcode='PT422';
end $$;
revoke all on function private.gym_poster_command(jsonb) from public,anon;
grant execute on function private.gym_poster_command(jsonb) to authenticated;
create function public.gym_poster_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_poster_command(p_command)$$;
revoke all on function public.gym_poster_command_v1(jsonb) from public,anon;
grant execute on function public.gym_poster_command_v1(jsonb) to authenticated;

create function private.gym_poster_read(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);cur private.gym_poster_keys;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 select * into cur from private.gym_poster_keys where gym_id=p_gym and revoked_at is null order by version desc limit 1;
 return jsonb_build_object('gymId',p_gym,
  'current',case when cur.gym_id is null then null else jsonb_build_object('version',cur.version,'payload',private.poster_text(p_gym,cur.version),'issuedAt',cur.issued_at) end,
  'versions',coalesce((select jsonb_agg(jsonb_build_object('version',k.version,'issuedAt',k.issued_at,'revokedAt',k.revoked_at) order by k.version) from private.gym_poster_keys k where k.gym_id=p_gym),'[]'::jsonb));
end $$;
revoke all on function private.gym_poster_read(uuid) from public,anon;
grant execute on function private.gym_poster_read(uuid) to authenticated;
create function public.gym_poster_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_poster_read(p_gym)$$;
revoke all on function public.gym_poster_v1(uuid) from public,anon;
grant execute on function public.gym_poster_v1(uuid) to authenticated;

-- 5. The member's own check-in. Linked adults only (a claim needs an adult); a person whose link was withdrawn says link_revoked, anyone else 404.
create function private.gym_checkin(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();mem public.gym_members;g public.gyms;previous public.gym_commands;fp text:=md5(p_command::text);
 occurred timestamptz;client timestamptz;vid uuid;ps_status text;ps_version integer;cls text;skew text;ver text;band text;result jsonb;ans jsonb;existing public.gym_visits;counting uuid;
begin
 if not private.member_active() or jsonb_typeof(p_command)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 body:=p_command->'payload';
 if jsonb_typeof(body)='object' then perform private.assert_no_raw_location(body); end if;
 gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;kind:=p_command->>'kind';
 if gid is null or oid is null or kind is distinct from 'visit.checkin' or jsonb_typeof(body)<>'object'
  or exists(select 1 from jsonb_object_keys(body) k where k not in ('visitId','occurredAt','clientNow','poster','locationBand'))
  or not (body ?& array['visitId','occurredAt','clientNow','locationBand']) then raise exception 'A valid check-in is required' using errcode='PT422',hint='invalid_input'; end if;
 vid:=(body->>'visitId')::uuid;occurred:=private.visit_ts(body->>'occurredAt');client:=private.visit_ts(body->>'clientNow');band:=body->>'locationBand';
 if vid is null or occurred is null or client is null or band is null or band not in ('inside','outside','unknown') or (body ? 'poster' and jsonb_typeof(body->'poster') not in ('string','null')) then raise exception 'A valid check-in is required' using errcode='PT422',hint='invalid_input'; end if;
 -- A check-in this account already sent is answered from the stored result, whatever has changed since (the link, the gym's state).
 select * into previous from public.gym_commands where id=oid and gym_id=gid and actor_id=uid;
 if found then
  if previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select m.* into mem from public.gym_members m join public.gyms x on x.id=m.gym_id where m.gym_id=gid and m.linked_user_id=uid and x.closed_at is null;
 if not found then
  if exists(select 1 from private.gym_link_events e where e.gym_id=gid and e.actor_id=uid and e.kind='invite_claimed') then raise exception 'Your link to this gym was withdrawn; staff must review a late check-in' using errcode='42501',hint='link_revoked'; end if;
  raise exception 'Gym record not found' using errcode='PT404';
 end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 if occurred>now()+interval '5 minutes' then raise exception 'A visit cannot be in the future' using errcode='PT422',hint='future_time'; end if;
 cls:='unverified';
 if jsonb_typeof(body->'poster')='string' then
  select c.status,c.version into ps_status,ps_version from private.poster_check(gid,body->>'poster') c;
  if ps_status='invalid' then raise exception 'This poster is not valid' using errcode='PT422',hint='poster_invalid'; end if;
  if ps_status='revoked' then raise exception 'This poster was withdrawn by the gym' using errcode='PT422',hint='poster_revoked'; end if;
  if band='inside' then cls:='self_verified'; end if;
 end if;
 skew:=private.visit_skew(occurred,client);
 ver:=case when skew is not null then 'needs_review' else cls end;
 select * into existing from public.gym_visits where id=vid;
 if found then
  if existing.gym_id<>gid or existing.member_id<>mem.id then raise exception 'Gym record not found' using errcode='PT404'; end if;
  ans:=private.visit_answer(vid);
 else
  -- One person cannot fill the gym's tables: a generous cap of self events per gym-local day (a real day has a handful, including offline retries).
  if (select count(*) from public.gym_visits o where o.gym_id=gid and o.member_id=mem.id and o.source='self' and o.local_date=(occurred at time zone g.timezone)::date)>=20 then
   raise exception 'Too many check-ins for one day' using errcode='PT422',hint='too_many_checkins';
  end if;
  ans:=private.visit_event_insert(gid,mem.id,vid,occurred,'self',ver,cls,uid,oid,band,ps_version,skew,null,null,null,null);
 end if;
 select d.visit_id into counting from private.gym_visit_days d where d.gym_id=gid and d.member_id=mem.id and d.local_date=(ans->>'localDate')::date;
 result:=jsonb_build_object('eventId',vid,'visitId',coalesce(counting,vid),'localDate',ans->'localDate','occurredAt',(select to_jsonb(v.occurred_at) from public.gym_visits v where v.id=vid),
  'verification',ans->'verification','eligible',ans->'eligible','reasons',ans->'reasons','eligibilityVersion',ans->'eligibilityVersion','counted',ans->'counted','duplicate',ans->'duplicate');
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'visit.checkin',fp,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,'visit.checkin',jsonb_build_object('visitId',vid,'memberId',mem.id));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow then raise exception 'A valid check-in is required' using errcode='PT422',hint='invalid_input';
end $$;
revoke all on function private.gym_checkin(jsonb) from public,anon;
grant execute on function private.gym_checkin(jsonb) to authenticated;
create function public.gym_checkin_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_checkin(p_command)$$;
revoke all on function public.gym_checkin_v1(jsonb) from public,anon;
grant execute on function public.gym_checkin_v1(jsonb) to authenticated;

-- 6. The staff visit commands (routed from private.gym_command, after the owner id, scope, privacy tripwire, foreign-ID and offboarded checks).
create function private.gym_visit_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 role text:=private.gym_scope((p_command->>'gymId')::uuid);fp text:=md5(p_command::text);previous public.gym_commands;result jsonb;ans jsonb;
 vid uuid;mid uuid;occurred timestamptz;client timestamptz;roster timestamptz;skew text;ver text;existing public.gym_visits;v public.gym_visits;m private.gym_visit_meta;
 decision text;cause text;orig_op uuid;orig_actor uuid;
begin
 if role is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if role not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 if jsonb_typeof(body)<>'object' or gid is null or oid is null then raise exception 'A valid visit command is required' using errcode='PT422'; end if;
 perform private.assert_no_raw_location(body);
 if kind in ('visit.review','visit.rebuild','visit.reconcile','visit.import') and role not in ('owner','manager') then raise exception 'An owner or manager is required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 -- A command that was queued, never applied, and has since been reconciled by an owner is never applied afterwards.
 if exists(select 1 from private.gym_visit_reconciliations r where r.gym_id=gid and r.original_operation_id=oid) then raise exception 'An owner already reconciled this queued operation' using errcode='PT409',hint='already_reconciled'; end if;
 if kind='visit.record' then
  mid:=(body->>'memberId')::uuid;vid:=(body->>'visitId')::uuid;occurred:=private.visit_ts(body->>'occurredAt');
  if body-'memberId'-'visitId'-'occurredAt'-'clientNow'-'rosterSyncedAt'<>'{}'::jsonb or mid is null or vid is null or occurred is null then raise exception 'A member, a visit id and an ISO time are required' using errcode='PT422',hint='invalid_input'; end if;
  if body ? 'clientNow' then client:=private.visit_ts(body->>'clientNow'); if client is null then raise exception 'clientNow must be an ISO time' using errcode='PT422',hint='invalid_input'; end if; end if;
  if body ? 'rosterSyncedAt' then
   roster:=private.visit_ts(body->>'rosterSyncedAt');
   if roster is null then raise exception 'rosterSyncedAt must be an ISO time' using errcode='PT422',hint='invalid_input'; end if;
   if occurred-roster>interval '24 hours' then raise exception 'The roster on that device was more than 24 hours old; the visit needs an owner review' using errcode='PT422',hint='roster_stale'; end if;
  end if;
  perform 1 from public.gym_members where id=mid and gym_id=gid;
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if occurred>now()+interval '5 minutes' then raise exception 'A visit cannot be in the future' using errcode='PT422',hint='future_time'; end if;
  skew:=private.visit_skew(occurred,client);
  ver:=case when skew is not null then 'needs_review' else 'staff_verified' end;
  select * into existing from public.gym_visits where id=vid;
  if found then
   if existing.gym_id<>gid or existing.member_id<>mid then raise exception 'Gym record not found' using errcode='PT404'; end if;
   result:=private.visit_answer(vid);
  else result:=private.visit_event_insert(gid,mid,vid,occurred,'staff',ver,'staff_verified',uid,oid,null,null,skew,null,null,null,null); end if;
 elsif kind='visit.review' then
  vid:=(body->>'visitId')::uuid;decision:=body->>'decision';
  if body-'visitId'-'decision'<>'{}'::jsonb or vid is null or coalesce(decision not in ('accept','reject'),true) then raise exception 'A visit and a decision are required' using errcode='PT422',hint='invalid_input'; end if;
  select * into v from public.gym_visits where id=vid and gym_id=gid;
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  select * into m from private.gym_visit_meta where visit_id=vid for update;
  if m.review is not null then raise exception 'This visit was already reviewed' using errcode='PT409',hint='already_reviewed'; end if;
  if decision='accept' and m.skew_review is null then raise exception 'Only a visit under time review can be accepted' using errcode='PT422',hint='not_in_review'; end if;
  update private.gym_visit_meta set review=case when decision='accept' then 'accepted' else 'rejected' end,reviewed_by=uid,reviewed_at=now() where visit_id=vid;
  perform private.gym_visit_day_settle(gid,v.member_id,v.local_date);
  perform private.visit_eligibility_append(vid,'review',case when decision='accept' then 'review_accepted' else 'review_rejected' end,oid);
  ans:=private.visit_answer(vid);
  result:=jsonb_build_object('id',vid,'decision',decision,'review',case when decision='accept' then 'accepted' else 'rejected' end,'eligible',ans->'eligible','reasons',ans->'reasons','eligibilityVersion',ans->'eligibilityVersion');
 elsif kind='visit.rebuild' then
  mid:=(body->>'memberId')::uuid;cause:=body->>'cause';
  if body-'memberId'-'cause'<>'{}'::jsonb or mid is null or coalesce(cause not in ('membership_correction','link_correction','age_correction'),true) then raise exception 'A member and a correction cause are required' using errcode='PT422',hint='invalid_input'; end if;
  if not exists(select 1 from public.gym_members where id=mid and gym_id=gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  result:=private.visit_rebuild(gid,mid,'explicit',cause,null,null,oid);
 elsif kind='visit.reconcile' then
  vid:=(body->>'visitId')::uuid;mid:=(body->>'memberId')::uuid;orig_op:=(body->>'originalOperationId')::uuid;orig_actor:=(body->>'originalActorId')::uuid;decision:=body->>'decision';occurred:=private.visit_ts(body->>'occurredAt');
  if body-'visitId'-'memberId'-'originalOperationId'-'originalActorId'-'occurredAt'-'decision'<>'{}'::jsonb or vid is null or mid is null or orig_op is null or orig_actor is null or occurred is null or coalesce(decision not in ('accept','reject'),true) then raise exception 'A complete reconciliation is required' using errcode='PT422',hint='invalid_input'; end if;
  if not exists(select 1 from public.gym_members where id=mid and gym_id=gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from public.gym_visits x where x.id=vid and x.gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from private.gym_visit_reconciliations r where r.gym_id=gid and r.original_operation_id=orig_op) then raise exception 'An owner already reconciled this queued operation' using errcode='PT409',hint='already_reconciled'; end if;
  if exists(select 1 from public.gym_commands c where c.id=orig_op) or exists(select 1 from public.gym_visits x where x.id=vid) then raise exception 'That operation was already applied' using errcode='PT409',hint='already_applied'; end if;
  if not exists(select 1 from public.gym_roles r where r.gym_id=gid and r.user_id=orig_actor) then raise exception 'The original actor never held a role in this gym' using errcode='PT422',hint='unknown_original_actor'; end if;
  if occurred>now()+interval '5 minutes' then raise exception 'A visit cannot be in the future' using errcode='PT422',hint='future_time'; end if;
  if decision='accept' then
   ans:=private.visit_event_insert(gid,mid,vid,occurred,'staff','staff_verified','staff_verified',uid,oid,null,null,null,null,null,orig_op,orig_actor);
   insert into private.gym_visit_reconciliations(gym_id,original_operation_id,decision,visit_id,original_actor_id,occurred_at,reconciled_by) values(gid,orig_op,'accept',vid,orig_actor,occurred,uid);
   result:=ans||jsonb_build_object('decision','accept','originalOperationId',orig_op);
  else
   insert into private.gym_visit_reconciliations(gym_id,original_operation_id,decision,visit_id,original_actor_id,occurred_at,reconciled_by) values(gid,orig_op,'reject',null,orig_actor,occurred,uid);
   result:=jsonb_build_object('id',null,'decision','reject','originalOperationId',orig_op);
  end if;
 elsif kind='visit.import' then
  if body-'deviceId'-'rows'<>'{}'::jsonb then raise exception 'A device id and rows are required' using errcode='PT422',hint='invalid_input'; end if;
  result:=private.visit_import_run(gid,body->>'deviceId',body->'rows',true,uid,oid);
 else raise exception 'Unsupported gym operation' using errcode='22023'; end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fp,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,jsonb_build_object('result',result,'memberId',mid));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow then raise exception 'A valid visit command is required' using errcode='PT422',hint='invalid_input';
end $$;
revoke all on function private.gym_visit_command(jsonb) from public,anon,authenticated;

-- 7. The device-file import. One routine serves the preview (reads only) and the commit, so the preview cannot promise what the commit will not do.
create function private.visit_import_run(p_gym uuid,p_device text,p_rows jsonb,p_commit boolean,p_actor uuid,p_op uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;i integer:=0;st text;mid uuid;occurred timestamptz;ext text;d date;tz text;seen_ext text[]:=array[]::text[];seen_day text[]:=array[]::text[];statuses jsonb:='[]'::jsonb;
 counts jsonb:=jsonb_build_object('new',0,'sameDay',0,'duplicateEvent',0,'unknownMember',0,'invalidTime',0,'futureTime',0,'invalidRow',0);
 vid uuid;ans jsonb;created integer:=0;counted integer:=0;key text;num integer;
begin
 if p_device is null or p_device !~ '^[A-Za-z0-9._-]{1,60}$' then raise exception 'A device id is plain letters, digits, dot, dash or underscore' using errcode='PT422',hint='invalid_device'; end if;
 if coalesce(jsonb_typeof(p_rows)<>'array',true) or jsonb_array_length(p_rows)=0 then raise exception 'The file has no rows' using errcode='PT422',hint='empty_file'; end if;
 if jsonb_array_length(p_rows)>500 then raise exception 'A file holds at most 500 rows' using errcode='PT422',hint='too_many_rows'; end if;
 perform private.assert_no_raw_location(p_rows);
 select timezone into tz from public.gyms where id=p_gym;
 for r in select * from jsonb_array_elements(p_rows) loop
  st:='new';mid:=null;occurred:=null;ext:=null;
  if jsonb_typeof(r)<>'object' or exists(select 1 from jsonb_object_keys(r) k where k not in ('externalEventId','memberNumber','occurredAt'))
   or coalesce(jsonb_typeof(r->'externalEventId')<>'string',true) or coalesce((r->>'externalEventId') !~ '^[A-Za-z0-9._:-]{1,100}$',true)
   or coalesce(jsonb_typeof(r->'memberNumber')<>'number',true) or coalesce((r->>'memberNumber') !~ '^[1-9][0-9]{0,8}$',true) or coalesce(jsonb_typeof(r->'occurredAt')<>'string',true) then st:='invalid_row';
  else
   ext:=r->>'externalEventId';num:=(r->>'memberNumber')::integer;occurred:=private.visit_ts(r->>'occurredAt');
   if occurred is null then st:='invalid_time';
   elsif occurred>now()+interval '5 minutes' then st:='future_time';
   else
    select id into mid from public.gym_members where gym_id=p_gym and number=num;
    if mid is null then st:='unknown_member';
    elsif ext=any(seen_ext) or exists(select 1 from private.gym_visit_meta x where x.gym_id=p_gym and x.device_id=p_device and x.external_event_id=ext) then st:='duplicate_event';
    else
     d:=(occurred at time zone tz)::date;
     if (mid::text||'|'||d::text)=any(seen_day) or exists(select 1 from public.gym_visits v where v.gym_id=p_gym and v.member_id=mid and v.local_date=d) then st:='same_day'; end if;
    end if;
   end if;
  end if;
  if st in ('new','same_day') then
   seen_ext:=array_append(seen_ext,ext);seen_day:=array_append(seen_day,mid::text||'|'||d::text);
   if p_commit then
    vid:=gen_random_uuid();
    ans:=private.visit_event_insert(p_gym,mid,vid,occurred,'device','staff_verified','staff_verified',p_actor,p_op,null,null,null,p_device,ext,null,null);
    created:=created+1;
    if (ans->>'counted')::boolean then counted:=counted+1; end if;
   end if;
  end if;
  key:=case st when 'new' then 'new' when 'same_day' then 'sameDay' when 'duplicate_event' then 'duplicateEvent' when 'unknown_member' then 'unknownMember' when 'invalid_time' then 'invalidTime' when 'future_time' then 'futureTime' else 'invalidRow' end;
  counts:=jsonb_set(counts,array[key],to_jsonb((counts->>key)::integer+1));
  statuses:=statuses||jsonb_build_array(jsonb_build_object('index',i,'status',st));
  i:=i+1;
 end loop;
 if p_commit then
  -- counted is read after every row is in: an event that counted when it arrived may lose the day to a later, better one in the same file.
  select count(*) into counted from private.gym_visit_days dd join private.gym_visit_meta mm on mm.visit_id=dd.visit_id where mm.mutation_key=p_op and mm.device_id=p_device;
  return jsonb_build_object('created',created,'counted',counted,'duplicateEvents',(counts->>'duplicateEvent')::integer,'unknownMembers',(counts->>'unknownMember')::integer,'invalid',(counts->>'invalidTime')::integer+(counts->>'futureTime')::integer+(counts->>'invalidRow')::integer);
 end if;
 return jsonb_build_object('rows',statuses,'counts',counts);
end $$;
revoke all on function private.visit_import_run(uuid,text,jsonb,boolean,uuid,uuid) from public,anon,authenticated;

create function private.gym_visit_import_preview(p_gym uuid,p_device text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'An owner or manager is required' using errcode='42501'; end if;
 return private.visit_import_run(p_gym,p_device,p_rows,false,auth.uid(),null);
end $$;
revoke all on function private.gym_visit_import_preview(uuid,text,jsonb) from public,anon;
grant execute on function private.gym_visit_import_preview(uuid,text,jsonb) to authenticated;
create function public.gym_visit_import_preview_v1(p_gym uuid,p_device text,p_rows jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_visit_import_preview(p_gym,p_device,p_rows)$$;
revoke all on function public.gym_visit_import_preview_v1(uuid,text,jsonb) from public,anon;
grant execute on function public.gym_visit_import_preview_v1(uuid,text,jsonb) to authenticated;

-- 8. Read routes.
create function private.gym_visits_staff(p_gym uuid,p_member uuid,p_status text,p_from date,p_to date,p_limit integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 if p_status is not null and p_status not in ('needs_review','ineligible','counted','rejected') then raise exception 'Unknown visit status filter' using errcode='PT422'; end if;
 return jsonb_build_object('visits',coalesce((select jsonb_agg(row order by occ desc,vid) from (
  select v.id vid,v.occurred_at occ,jsonb_build_object('id',v.id,'memberId',v.member_id,'occurredAt',v.occurred_at,'localDate',v.local_date,'receivedAt',v.received_at,'source',v.source,'verification',v.verification,
   'counted',exists(select 1 from private.gym_visit_days d where d.visit_id=v.id),'eligible',e.eligible,'eligibilityVersion',e.version,'reasons',to_jsonb(e.reasons),'review',m.review,
   'locationBand',m.location_band,'posterVersion',m.poster_version,'deviceId',m.device_id,'externalEventId',m.external_event_id,'actorId',case when v.source='self' then null else v.actor_id end,
   'reconciledFrom',case when m.reconciled_original_op is null then null else jsonb_build_object('operationId',m.reconciled_original_op,'actorId',m.reconciled_original_actor) end,
   'versions',(select jsonb_agg(jsonb_build_object('version',x.version,'eligible',x.eligible,'reasons',to_jsonb(x.reasons),'cause',x.cause,'at',x.created_at) order by x.version) from private.gym_visit_eligibility x where x.visit_id=v.id)) row
  from public.gym_visits v join private.gym_visit_meta m on m.visit_id=v.id
   join lateral (select * from private.gym_visit_eligibility z where z.visit_id=v.id order by z.version desc limit 1) e on true
  where v.gym_id=p_gym and (p_member is null or v.member_id=p_member) and (p_from is null or v.local_date>=p_from) and (p_to is null or v.local_date<=p_to)
   and (p_status is null or (p_status='needs_review' and m.skew_review is not null and m.review is null) or (p_status='ineligible' and not e.eligible) or (p_status='rejected' and m.review='rejected')
    or (p_status='counted' and exists(select 1 from private.gym_visit_days d where d.visit_id=v.id)))
  order by v.occurred_at desc,v.id limit least(greatest(coalesce(p_limit,200),1),500)) q),'[]'::jsonb));
end $$;
revoke all on function private.gym_visits_staff(uuid,uuid,text,date,date,integer) from public,anon;
grant execute on function private.gym_visits_staff(uuid,uuid,text,date,date,integer) to authenticated;
create function public.gym_visits_v1(p_gym uuid,p_member uuid default null,p_status text default null,p_from date default null,p_to date default null,p_limit integer default 200) returns jsonb language sql security invoker set search_path='' as $$select private.gym_visits_staff(p_gym,p_member,p_status,p_from,p_to,p_limit)$$;
revoke all on function public.gym_visits_v1(uuid,uuid,text,date,date,integer) from public,anon;
grant execute on function public.gym_visits_v1(uuid,uuid,text,date,date,integer) to authenticated;

-- The member's own visits: decided keys only. No device or event id, no actor, no evidence flag, nothing a staff member typed.
create function private.gym_my_visits(p_gym uuid,p_limit integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare mid uuid;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select m.id into mid from public.gym_members m join public.gyms x on x.id=m.gym_id where m.gym_id=p_gym and m.linked_user_id=auth.uid() and x.closed_at is null;
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 return jsonb_build_object('visits',coalesce((select jsonb_agg(row order by occ desc,vid) from (
  select v.id vid,v.occurred_at occ,jsonb_build_object('id',v.id,'occurredAt',v.occurred_at,'localDate',v.local_date,'receivedAt',v.received_at,'source',v.source,'verification',v.verification,
   'counted',exists(select 1 from private.gym_visit_days d where d.visit_id=v.id),'eligible',e.eligible,'eligibilityVersion',e.version,'reasons',to_jsonb(e.reasons),'review',m.review) row
  from public.gym_visits v join private.gym_visit_meta m on m.visit_id=v.id
   join lateral (select * from private.gym_visit_eligibility z where z.visit_id=v.id order by z.version desc limit 1) e on true
  where v.gym_id=p_gym and v.member_id=mid order by v.occurred_at desc,v.id limit least(greatest(coalesce(p_limit,50),1),200)) q),'[]'::jsonb));
end $$;
revoke all on function private.gym_my_visits(uuid,integer) from public,anon;
grant execute on function private.gym_my_visits(uuid,integer) to authenticated;
create function public.gym_my_visits_v1(p_gym uuid,p_limit integer default 50) returns jsonb language sql security invoker set search_path='' as $$select private.gym_my_visits(p_gym,p_limit)$$;
revoke all on function public.gym_my_visits_v1(uuid,integer) from public,anon;
grant execute on function public.gym_my_visits_v1(uuid,integer) to authenticated;

-- 9. The wrapper every gym_command_v1 call goes through: the G17.owner body, with the visit kinds routed to the new command and a distinct
-- reason (hint role_revoked, still HTTP 404) for staff whose role was revoked, so a queued visit goes to Needs attention instead of looking
-- like a missing gym. Nothing is stored for it.
create or replace function private.gym_command(p_command jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare gid uuid;kind text;body jsonb;scope text;cmd jsonb;uid uuid;owner_text text;
begin
 if jsonb_typeof(p_command) is distinct from 'object' or not (p_command ? 'ownerId') then
  raise exception 'This command does not say which account queued it' using errcode='PT412',hint='owner_missing';
 end if;
 owner_text:=case when jsonb_typeof(p_command->'ownerId')='string' then p_command->>'ownerId' end;
 if owner_text is null or owner_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise exception 'The owner id must be the id of an account' using errcode='PT422',hint='owner_invalid';
 end if;
 uid:=auth.uid();
 if uid is null or owner_text::uuid<>uid then
  raise exception 'This command was queued by another account and was not applied' using errcode='PT412',hint='owner_mismatch';
 end if;
 cmd:=p_command-'ownerId';
 gid:=(cmd->>'gymId')::uuid;kind:=cmd->>'kind';body:=cmd->'payload';
 if private.member_active() and gid is not null and jsonb_typeof(body)='object' then
  scope:=private.gym_scope(gid);
  if kind='gym.create' then
   if exists(select 1 from public.gyms where id=gid) and scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
  else
   if scope is null then
    if kind like 'visit.%' and exists(select 1 from public.gym_roles r where r.gym_id=gid and r.user_id=uid and r.revoked_at is not null) then
     raise exception 'Gym record not found' using errcode='PT404',hint='role_revoked';
    end if;
    raise exception 'Gym record not found' using errcode='PT404';
   end if;
   if scope='member' then raise exception 'A staff role is required' using errcode='42501'; end if;
  end if;
  perform private.assert_no_health_scope(body);
  perform private.assert_gym_ids_not_foreign(gid,kind,body);
  if kind<>'gym.create' then
   if exists(select 1 from public.gyms g where g.id=gid and g.offboarded_at is not null)
    and not exists(select 1 from public.gym_commands c where c.gym_id=gid and c.id::text=cmd->>'id') then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
   if kind='payment.record' and body ? 'reviewDuplicateReference' then
    if scope='front_desk' then raise exception 'A duplicate payment reference needs an owner or manager review' using errcode='42501'; end if;
    if jsonb_typeof(body->'reviewDuplicateReference')<>'boolean' then raise exception 'reviewDuplicateReference must be true or false' using errcode='PT422'; end if;
   end if;
  end if;
 end if;
 if kind in ('visit.record','visit.review','visit.rebuild','visit.reconcile','visit.import') then return private.gym_visit_command(cmd); end if;
 if kind in ('finance.group','request.prepare','request.approve','request.reject','request.cancel') then return private.gym_finance_command(cmd); end if;
 return private.gym_command_core(cmd);
exception
 when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
 when serialization_failure then
  if sqlerrm like 'Possible duplicate payment reference%' then raise exception '%',sqlerrm using errcode='PT409',hint='duplicate_reference'; end if;
  if sqlerrm in ('Member account changed; review current amounts','Member changed','Membership changed') then raise exception '%',sqlerrm using errcode='PT409',hint='stale_revision'; end if;
  raise exception '%',sqlerrm using errcode='PT409';
end $function$;
revoke all on function private.gym_command(jsonb) from public,anon;
grant execute on function private.gym_command(jsonb) to authenticated;
