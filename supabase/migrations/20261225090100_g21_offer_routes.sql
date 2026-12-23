-- G21.api part 2: the routes (PRD 6, 16.1, 16.2; AC09, AC26). Nothing here replaces or edits an existing gym function: the offer commands have their own
-- entry point (gym_programme_command_v1), like G18's invite command and G19's poster command, so the G17 and G19 command wrapper is untouched.
--   Staff (owner and manager only; front desk and every other role answer 403, a stranger and another gym 404): save, archive, restore and move
--   templates, preview and send offers, withdraw a pending offer, read templates and offer STATUS.
--   The linked member (the addressee only): list and read their own offers, accept or decline, read where a copy came from.
-- Accepting copies exactly the offered version into public.programmes under the member's own id, once. The gym's own tables never hold the
-- copy's id: the member-side answers are not written to gym_commands or gym_audit (owners and managers can read those).

-- 1. Internal helpers (executable by nobody but the definer functions below).
create function private.gym_programme_staff(p_gym uuid) returns text language plpgsql stable security definer set search_path='' as $$
declare v_scope text:=private.gym_scope(p_gym);
begin
 if v_scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if v_scope not in ('owner','manager') then raise exception 'An owner or manager is required' using errcode='42501'; end if;
 return v_scope;
end $$;
revoke all on function private.gym_programme_staff(uuid) from public,anon,authenticated;

-- One prescription of a template, rebuilt from the catalogue. A gym template uses CATALOGUE exercises only (owner null, live): the staff member's
-- own custom exercises are private to them and must never reach a member. Every key is checked, so nothing unknown can ride in.
create function private.gym_template_rx(p_rx jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ex public.exercises;k text;v_eid uuid;v_ever integer;v_sets integer;v_min integer;v_max integer;v_rest integer;v_load jsonb;v_dur jsonb;v_dist jsonb;v_sup jsonb;n numeric;
begin
 if jsonb_typeof(p_rx) is distinct from 'object' then raise exception 'Invalid prescription' using errcode='22023'; end if;
 for k in select jsonb_object_keys(p_rx) loop
  if k<>all(array['id','exerciseId','exerciseVersion','sets','repsMin','repsMax','loadKg','durationSeconds','distanceMetres','restSeconds','supersetId']) then raise exception 'Unknown prescription field' using errcode='22023'; end if;
 end loop;
 v_eid:=private.plan_uuid(p_rx->'exerciseId','exercise');
 v_ever:=private.plan_int(p_rx->'exerciseVersion','exercise version',null);
 v_sets:=private.plan_int(p_rx->'sets','sets',null);
 v_min:=private.plan_int(p_rx->'repsMin','minimum reps',null);
 v_max:=private.plan_int(p_rx->'repsMax','maximum reps',null);
 v_rest:=private.plan_int(p_rx->'restSeconds','rest',null);
 if v_sets not between 1 and 50 or v_min not between 1 and 1000 or v_max not between 1 and 1000 or v_min>v_max or v_rest not between 0 and 3600 then raise exception 'Invalid prescription numbers' using errcode='22023'; end if;
 v_load:=coalesce(p_rx->'loadKg','null'::jsonb);
 if jsonb_typeof(v_load)<>'null' then
  if jsonb_typeof(v_load)<>'number' then raise exception 'Invalid load' using errcode='22023'; end if;
  n:=(v_load #>> '{}')::numeric;
  if n<0 or n>2000 then raise exception 'Invalid load' using errcode='22023'; end if;
 end if;
 v_dur:=coalesce(p_rx->'durationSeconds','null'::jsonb);
 if jsonb_typeof(v_dur)<>'null' then
  v_dur:=to_jsonb(private.plan_int(v_dur,'duration',null));
  if (v_dur #>> '{}')::integer not between 1 and 86400 then raise exception 'Invalid duration' using errcode='22023'; end if;
 end if;
 v_dist:=coalesce(p_rx->'distanceMetres','null'::jsonb);
 if jsonb_typeof(v_dist)<>'null' then
  if jsonb_typeof(v_dist)<>'number' then raise exception 'Invalid distance' using errcode='22023'; end if;
  n:=(v_dist #>> '{}')::numeric;
  if n<=0 or n>1000000 then raise exception 'Invalid distance' using errcode='22023'; end if;
 end if;
 v_sup:=coalesce(p_rx->'supersetId','null'::jsonb);
 if jsonb_typeof(v_sup)<>'null' then v_sup:=to_jsonb(private.plan_uuid(v_sup,'superset')); end if;
 select * into ex from public.exercises where id=v_eid and version=v_ever and owner_id is null and not archived;
 if not found then raise exception 'Only a live catalogue exercise can be used in a gym template' using errcode='PT422',hint='exercise_unavailable'; end if;
 return jsonb_build_object('id',private.plan_uuid(p_rx->'id','prescription id'),
  'exercise',jsonb_build_object('id',ex.id,'version',ex.version,'name',ex.name,'type',ex.logging_type,'loadBasis',ex.load_basis,'multiplier',ex.multiplier,
   'equipment',ex.equipment,'primaryMuscles',to_jsonb(ex.primary_muscles),'secondaryMuscles',to_jsonb(ex.secondary_muscles),'instructions',ex.instructions,
   'aliases',to_jsonb(ex.aliases),'ownerId',ex.owner_id,'archived',ex.archived),
  'sets',v_sets,'repsMin',v_min,'repsMax',v_max,'loadKg',v_load,'durationSeconds',v_dur,'distanceMetres',v_dist,'restSeconds',v_rest,'supersetId',v_sup);
end $$;
revoke all on function private.gym_template_rx(jsonb) from public,anon,authenticated;

-- The days of a template, rebuilt and checked against the same persisted schema a member programme must satisfy, so an offer can always be accepted.
create function private.gym_template_days(p_days jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d jsonb;rx jsonb;k text;v_out jsonb:='[]'::jsonb;v_rx jsonb;v_total integer:=0;
begin
 if jsonb_typeof(p_days) is distinct from 'array' or jsonb_array_length(p_days) not between 1 and 14 then raise exception 'A template has 1 to 14 days' using errcode='22023'; end if;
 for d in select value from jsonb_array_elements(p_days) loop
  if jsonb_typeof(d) is distinct from 'object' then raise exception 'Invalid day' using errcode='22023'; end if;
  for k in select jsonb_object_keys(d) loop
   if k<>all(array['id','name','notes','weekdays','exercises']) then raise exception 'Unknown day field' using errcode='22023'; end if;
  end loop;
  if jsonb_typeof(d->'exercises') is distinct from 'array' or jsonb_array_length(d->'exercises')>30 then raise exception 'A day has at most 30 exercises' using errcode='22023'; end if;
  v_rx:='[]'::jsonb;
  for rx in select value from jsonb_array_elements(d->'exercises') loop
   v_rx:=v_rx||jsonb_build_array(private.gym_template_rx(rx));
   v_total:=v_total+1;
  end loop;
  v_out:=v_out||jsonb_build_array(jsonb_build_object('id',private.plan_uuid(d->'id','day id'),'name',private.plan_text(d->'name','day name',1,100),
   'notes',coalesce(private.plan_text(coalesce(d->'notes','""'::jsonb),'notes',0,2000),''),'exercises',v_rx,'weekdays',private.plan_weekdays(d->'weekdays')));
 end loop;
 if v_total=0 then raise exception 'A template needs at least one exercise' using errcode='22023'; end if;
 if (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(v_out) x)
  or exists(select 1 from jsonb_array_elements(v_out) x cross join lateral jsonb_array_elements(x->'exercises') p group by p->>'id' having count(*)>1) then
  raise exception 'Duplicate plan identifiers' using errcode='22023';
 end if;
 perform private.assert_contract('days',v_out);
 return v_out;
end $$;
revoke all on function private.gym_template_days(jsonb) from public,anon,authenticated;

-- Why one register row cannot be offered one template now, in a fixed order (the reference is offerBlockers in packages/domain/src/gymOffers.ts).
create function private.gym_offer_blockers(p_gym uuid,p_member uuid,p_template uuid) returns text[] language plpgsql stable security definer set search_path='' as $$
declare g public.gyms;mem public.gym_members;tpl private.gym_programme_templates;b text[]:='{}'::text[];
begin
 select * into g from public.gyms where id=p_gym;
 select * into mem from public.gym_members where id=p_member and gym_id=p_gym;
 select * into tpl from private.gym_programme_templates where id=p_template and gym_id=p_gym;
 if g.offboarded_at is not null or g.closed_at is not null then b:=array_append(b,'gym_offboarded'); end if;
 if tpl.archived then b:=array_append(b,'template_archived'); end if;
 if mem.archived then b:=array_append(b,'member_archived'); end if;
 if mem.linked_user_id is null then b:=array_append(b,'not_linked'); end if;
 if mem.age_status is distinct from 'adult' then b:=array_append(b,'not_adult'); end if;
 if exists(select 1 from private.gym_programme_offers o where o.member_id=p_member and o.template_id=p_template and o.status='pending') then b:=array_append(b,'offer_pending'); end if;
 return b;
end $$;
revoke all on function private.gym_offer_blockers(uuid,uuid,uuid) from public,anon,authenticated;

-- 2. The staff command entry point.
create function private.gym_programme_result(p_template uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('templateId',t.id,'version',t.latest_version,'name',v.name,'position',t.sort_order,'archived',t.archived)
 from private.gym_programme_templates t join private.gym_programme_template_versions v on v.template_id=t.id and v.version=t.latest_version where t.id=p_template
$$;
revoke all on function private.gym_programme_result(uuid) from public,anon,authenticated;

create function private.gym_programme_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();
 previous public.gym_commands;fingerprint text:=md5(p_command::text);result jsonb;detail jsonb;g public.gyms;
 tid uuid;tpl private.gym_programme_templates;base integer;nv integer;v_days jsonb;nm text;descr text;note text;pos integer;ids uuid[];k text;
 mid uuid;offer_id uuid;ver integer;mem public.gym_members;o private.gym_programme_offers;blockers text[];
begin
 if jsonb_typeof(p_command) is distinct from 'object' or not private.member_active() then raise exception 'Active account and command required' using errcode='42501'; end if;
 begin
  gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;
 exception when invalid_text_representation then raise exception 'A gym ID and a command ID are required' using errcode='PT422';
 end;
 kind:=p_command->>'kind';body:=p_command->'payload';
 if gid is null or oid is null or kind is null or jsonb_typeof(body) is distinct from 'object' then raise exception 'A gym, a command ID, a kind and a payload are required' using errcode='PT422'; end if;
 perform private.gym_programme_staff(gid);
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 if kind not in ('template.save','template.archive','template.restore','template.move','offer.send','offer.withdraw') then raise exception 'Unsupported programme operation' using errcode='PT422'; end if;
 select * into g from public.gyms where id=gid and closed_at is null;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 begin
  if kind='template.save' then
   for k in select jsonb_object_keys(body) loop
    if k<>all(array['templateId','baseVersion','name','description','staffNote','days']) then raise exception 'Unknown field' using errcode='22023'; end if;
   end loop;
   begin tid:=(body->>'templateId')::uuid; exception when invalid_text_representation then raise exception 'A valid template ID is required' using errcode='22023'; end;
   if tid is null then raise exception 'A template ID is required' using errcode='22023'; end if;
   base:=private.plan_int(body->'baseVersion','base version',null);
   if base<0 then raise exception 'Invalid base version' using errcode='22023'; end if;
   nm:=private.plan_text(body->'name','name',1,100);
   descr:=coalesce(private.plan_text(coalesce(body->'description','""'::jsonb),'description',0,2000),'');
   note:=case when body ? 'staffNote' then private.plan_text(body->'staffNote','staff note',0,500) end;
   v_days:=private.gym_template_days(body->'days');
   if base=0 then
    if exists(select 1 from private.gym_programme_templates where id=tid and gym_id<>gid) then raise exception 'Template not found' using errcode='PT404'; end if;
    if exists(select 1 from private.gym_programme_templates where id=tid) then raise exception 'This template ID is already used; save it with its current version' using errcode='PT409',hint='template_exists'; end if;
    if (select count(*) from private.gym_programme_templates where gym_id=gid)>=100 then raise exception 'A gym keeps at most 100 templates' using errcode='PT409',hint='too_many_templates'; end if;
    insert into private.gym_programme_templates(id,gym_id,sort_order,latest_version,staff_note,created_by)
     values(tid,gid,coalesce((select max(sort_order)+1 from private.gym_programme_templates where gym_id=gid),0),1,coalesce(note,''),uid);
    nv:=1;
   else
    select * into tpl from private.gym_programme_templates where id=tid and gym_id=gid for update;
    if not found then raise exception 'Template not found' using errcode='PT404'; end if;
    if tpl.archived then raise exception 'Restore the template before editing it' using errcode='PT409',hint='template_archived'; end if;
    if tpl.latest_version<>base then raise exception 'The template changed; review its current version' using errcode='PT409',hint='version_changed'; end if;
    nv:=tpl.latest_version+1;
    update private.gym_programme_templates set latest_version=nv,staff_note=coalesce(note,staff_note) where id=tid;
   end if;
   insert into private.gym_programme_template_versions(template_id,version,gym_id,name,description,days,saved_by) values(tid,nv,gid,nm,descr,v_days,uid);
   result:=private.gym_programme_result(tid);
   detail:=jsonb_build_object('templateId',tid,'version',nv);
  elsif kind in ('template.archive','template.restore','template.move') then
   for k in select jsonb_object_keys(body) loop
    if k<>all(case when kind='template.move' then array['templateId','position'] else array['templateId'] end) then raise exception 'Unknown field' using errcode='22023'; end if;
   end loop;
   begin tid:=(body->>'templateId')::uuid; exception when invalid_text_representation then raise exception 'A valid template ID is required' using errcode='22023'; end;
   select * into tpl from private.gym_programme_templates where id=tid and gym_id=gid for update;
   if not found then raise exception 'Template not found' using errcode='PT404'; end if;
   if kind='template.move' then
    pos:=private.plan_int(body->'position','position',null);
    select coalesce(array_agg(t.id order by t.sort_order,t.id),'{}'::uuid[]) into ids from private.gym_programme_templates t where t.gym_id=gid and t.id<>tid;
    if pos<0 or pos>cardinality(ids) then raise exception 'Invalid position' using errcode='22023'; end if;
    ids:=ids[1:pos]||tid||ids[pos+1:cardinality(ids)];
    update private.gym_programme_templates t set sort_order=s.o-1 from (select u.id,u.o from unnest(ids) with ordinality u(id,o)) s where t.id=s.id;
   else
    update private.gym_programme_templates set archived=(kind='template.archive') where id=tid;
   end if;
   result:=private.gym_programme_result(tid);
   detail:=jsonb_build_object('templateId',tid);
  elsif kind='offer.send' then
   for k in select jsonb_object_keys(body) loop
    if k<>all(array['offerId','memberId','templateId','version']) then raise exception 'Unknown field' using errcode='22023'; end if;
   end loop;
   offer_id:=private.plan_uuid(body->'offerId','offer ID');
   mid:=private.plan_uuid(body->'memberId','member ID');
   tid:=private.plan_uuid(body->'templateId','template ID');
   ver:=private.plan_int(body->'version','version',null);
   if exists(select 1 from private.gym_programme_offers where id=offer_id and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if exists(select 1 from private.gym_programme_offers where id=offer_id) then raise exception 'This offer ID is already used' using errcode='PT409',hint='offer_id_used'; end if;
   select * into mem from public.gym_members where id=mid and gym_id=gid for update;
   if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
   select * into tpl from private.gym_programme_templates where id=tid and gym_id=gid;
   if not found then raise exception 'Template not found' using errcode='PT404'; end if;
   if not exists(select 1 from private.gym_programme_template_versions where template_id=tid and version=ver) then raise exception 'Template version not found' using errcode='PT404',hint='version_unknown'; end if;
   blockers:=private.gym_offer_blockers(gid,mid,tid);
   if cardinality(blockers)>0 then raise exception 'This offer cannot be sent now (%)',blockers[1] using errcode='PT409',hint=blockers[1]; end if;
   insert into private.gym_programme_offers(id,gym_id,member_id,recipient,template_id,template_version,offered_by) values(offer_id,gid,mid,mem.linked_user_id,tid,ver,uid);
   insert into private.gym_programme_events(gym_id,offer_id,actor_id,kind) values(gid,offer_id,uid,'sent');
   result:=jsonb_build_object('offerId',offer_id,'memberId',mid,'templateId',tid,'templateVersion',ver,'status','pending');
   detail:=result;
  else
   for k in select jsonb_object_keys(body) loop
    if k<>'offerId' then raise exception 'Unknown field' using errcode='22023'; end if;
   end loop;
   offer_id:=private.plan_uuid(body->'offerId','offer ID');
   select * into o from private.gym_programme_offers where id=offer_id and gym_id=gid for update;
   if not found then raise exception 'Offer not found' using errcode='PT404'; end if;
   if o.status='accepted' then raise exception 'The member already accepted this offer; the copy is theirs' using errcode='PT409',hint='already_accepted'; end if;
   if o.status='declined' then raise exception 'The member already declined this offer' using errcode='PT409',hint='already_declined'; end if;
   if o.status='pending' then
    update private.gym_programme_offers set status='withdrawn',reason='staff',decided_at=now() where id=offer_id;
    insert into private.gym_programme_events(gym_id,offer_id,actor_id,kind,reason) values(gid,offer_id,uid,'withdrawn','staff');
   end if;
   result:=jsonb_build_object('offerId',offer_id,'status','withdrawn');
   detail:=result;
  end if;
 exception when sqlstate '22023' then
  raise exception '%',sqlerrm using errcode='PT422';
 end;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,detail);
 return result;
end $$;
revoke all on function private.gym_programme_command(jsonb) from public,anon;
grant execute on function private.gym_programme_command(jsonb) to authenticated;
create function public.gym_programme_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_programme_command(p_command)$$;
revoke all on function public.gym_programme_command_v1(jsonb) from public,anon;
grant execute on function public.gym_programme_command_v1(jsonb) to authenticated;

-- 3. Staff reads (owner and manager). Pinned keys; nothing the member does with a copy, and no copy id.
create function private.gym_programme_templates_list(p_gym uuid,p_archived text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.gym_programme_staff(p_gym);
 if p_archived is null or p_archived not in ('exclude','include','only') then raise exception 'Invalid filter' using errcode='PT422'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',v.name,'description',v.description,'version',t.latest_version,'position',t.sort_order,'archived',t.archived,
   'dayCount',jsonb_array_length(v.days),'exerciseCount',(select coalesce(sum(jsonb_array_length(d->'exercises')),0) from jsonb_array_elements(v.days) d),
   'updatedAt',t.updated_at,'versions',(select jsonb_agg(jsonb_build_object('version',x.version,'name',x.name,'createdAt',x.created_at) order by x.version desc) from private.gym_programme_template_versions x where x.template_id=t.id))
   order by t.sort_order,t.id)
  from private.gym_programme_templates t join private.gym_programme_template_versions v on v.template_id=t.id and v.version=t.latest_version
  where t.gym_id=p_gym and (p_archived='include' or (p_archived='exclude' and not t.archived) or (p_archived='only' and t.archived))),'[]'::jsonb);
end $$;
revoke all on function private.gym_programme_templates_list(uuid,text) from public,anon;
grant execute on function private.gym_programme_templates_list(uuid,text) to authenticated;
create function public.gym_programme_templates_v1(p_gym uuid,p_archived text default 'exclude') returns jsonb language sql security invoker set search_path='' as $$select private.gym_programme_templates_list(p_gym,p_archived)$$;
revoke all on function public.gym_programme_templates_v1(uuid,text) from public,anon;
grant execute on function public.gym_programme_templates_v1(uuid,text) to authenticated;

create function private.gym_programme_template_read(p_gym uuid,p_template uuid,p_version integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t private.gym_programme_templates;v private.gym_programme_template_versions;
begin
 perform private.gym_programme_staff(p_gym);
 select * into t from private.gym_programme_templates where id=p_template and gym_id=p_gym;
 if not found then raise exception 'Template not found' using errcode='PT404'; end if;
 select * into v from private.gym_programme_template_versions where template_id=t.id and version=coalesce(p_version,t.latest_version);
 if not found then raise exception 'Template version not found' using errcode='PT404'; end if;
 return jsonb_build_object('id',t.id,'name',v.name,'description',v.description,'version',v.version,'latestVersion',t.latest_version,'archived',t.archived,
  'position',t.sort_order,'staffNote',t.staff_note,'days',v.days,'savedAt',v.created_at);
end $$;
revoke all on function private.gym_programme_template_read(uuid,uuid,integer) from public,anon;
grant execute on function private.gym_programme_template_read(uuid,uuid,integer) to authenticated;
create function public.gym_programme_template_v1(p_gym uuid,p_template uuid,p_version integer default null) returns jsonb language sql security invoker set search_path='' as $$select private.gym_programme_template_read(p_gym,p_template,p_version)$$;
revoke all on function public.gym_programme_template_v1(uuid,uuid,integer) from public,anon;
grant execute on function public.gym_programme_template_v1(uuid,uuid,integer) to authenticated;

create function private.gym_offers_list(p_gym uuid,p_member uuid,p_status text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.gym_programme_staff(p_gym);
 if p_status is not null and p_status not in ('pending','accepted','declined','withdrawn') then raise exception 'Invalid filter' using errcode='PT422'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'memberId',x.member_id,'templateId',x.template_id,'templateVersion',x.template_version,'templateName',x.name,
   'status',x.status,'sentAt',x.created_at,'decidedAt',x.decided_at) order by x.created_at desc,x.id)
  from (select o.*,v.name from private.gym_programme_offers o join private.gym_programme_template_versions v on v.template_id=o.template_id and v.version=o.template_version
   where o.gym_id=p_gym and (p_member is null or o.member_id=p_member) and (p_status is null or o.status=p_status) order by o.created_at desc,o.id limit 500) x),'[]'::jsonb);
end $$;
revoke all on function private.gym_offers_list(uuid,uuid,text) from public,anon;
grant execute on function private.gym_offers_list(uuid,uuid,text) to authenticated;
create function public.gym_offers_v1(p_gym uuid,p_member uuid default null,p_status text default null) returns jsonb language sql security invoker set search_path='' as $$select private.gym_offers_list(p_gym,p_member,p_status)$$;
revoke all on function public.gym_offers_v1(uuid,uuid,text) from public,anon;
grant execute on function public.gym_offers_v1(uuid,uuid,text) to authenticated;

create function private.gym_offer_preview(p_gym uuid,p_member uuid,p_template uuid,p_version integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g public.gyms;mem public.gym_members;v private.gym_programme_template_versions;b text[];
begin
 perform private.gym_programme_staff(p_gym);
 select * into mem from public.gym_members where id=p_member and gym_id=p_gym;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if not exists(select 1 from private.gym_programme_templates where id=p_template and gym_id=p_gym) then raise exception 'Template not found' using errcode='PT404'; end if;
 select * into v from private.gym_programme_template_versions where template_id=p_template and version=p_version;
 if not found then raise exception 'Template version not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=p_gym;
 b:=private.gym_offer_blockers(p_gym,p_member,p_template);
 return jsonb_build_object('eligible',cardinality(b)=0,'blockers',to_jsonb(b),'gymName',g.name,'memberName',mem.name,
  'template',jsonb_build_object('id',p_template,'name',v.name,'description',v.description,'version',v.version,'dayCount',jsonb_array_length(v.days),
   'exerciseCount',(select coalesce(sum(jsonb_array_length(d->'exercises')),0) from jsonb_array_elements(v.days) d)));
end $$;
revoke all on function private.gym_offer_preview(uuid,uuid,uuid,integer) from public,anon;
grant execute on function private.gym_offer_preview(uuid,uuid,uuid,integer) to authenticated;
create function public.gym_offer_preview_staff_v1(p_gym uuid,p_member uuid,p_template uuid,p_version integer) returns jsonb language sql security invoker set search_path='' as $$select private.gym_offer_preview(p_gym,p_member,p_template,p_version)$$;
revoke all on function public.gym_offer_preview_staff_v1(uuid,uuid,uuid,integer) from public,anon;
grant execute on function public.gym_offer_preview_staff_v1(uuid,uuid,uuid,integer) to authenticated;

-- 4. The member side. Each function needs an active account and answers only for offers addressed to the caller.
create function private.gym_offer_available(p_offer private.gym_programme_offers) returns boolean language sql stable security definer set search_path='' as $$
 select p_offer.status='pending'
  and exists(select 1 from public.gym_members m where m.id=p_offer.member_id and m.gym_id=p_offer.gym_id and m.linked_user_id=p_offer.recipient and not m.archived)
  and exists(select 1 from public.gyms g where g.id=p_offer.gym_id and g.closed_at is null and g.offboarded_at is null)
$$;
revoke all on function private.gym_offer_available(private.gym_programme_offers) from public,anon,authenticated;

create function private.my_gym_offers(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'gymId',o.gym_id,'gymName',g.name,'templateName',v.name,'templateVersion',o.template_version,'status',o.status,
   'available',private.gym_offer_available(o),'sentAt',o.created_at,'decidedAt',o.decided_at) order by o.created_at desc,o.id)
  from private.gym_programme_offers o join public.gyms g on g.id=o.gym_id
  join private.gym_programme_template_versions v on v.template_id=o.template_id and v.version=o.template_version
  where o.recipient=uid and (p_gym is null or o.gym_id=p_gym)),'[]'::jsonb);
end $$;
revoke all on function private.my_gym_offers(uuid) from public,anon;
grant execute on function private.my_gym_offers(uuid) to authenticated;
create function public.my_gym_offers_v1(p_gym uuid default null) returns jsonb language sql security invoker set search_path='' as $$select private.my_gym_offers(p_gym)$$;
revoke all on function public.my_gym_offers_v1(uuid) from public,anon;
grant execute on function public.my_gym_offers_v1(uuid) to authenticated;

-- The offered version's content, shown while the offer can still be answered or after it was accepted or declined; a withdrawn or unavailable one shows none.
create function private.my_gym_offer(p_offer uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();o private.gym_programme_offers;g public.gyms;v private.gym_programme_template_versions;avail boolean;shown boolean;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select * into o from private.gym_programme_offers where id=p_offer and recipient=uid;
 if not found then raise exception 'Offer not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=o.gym_id;
 select * into v from private.gym_programme_template_versions where template_id=o.template_id and version=o.template_version;
 avail:=private.gym_offer_available(o);
 shown:=o.status in ('accepted','declined') or (o.status='pending' and avail);
 return jsonb_build_object('id',o.id,'gymId',o.gym_id,'gymName',g.name,'templateName',v.name,'templateVersion',o.template_version,'status',o.status,'available',avail,
  'sentAt',o.created_at,'decidedAt',o.decided_at,'description',case when shown then v.description end,'days',case when shown then v.days end);
end $$;
revoke all on function private.my_gym_offer(uuid) from public,anon;
grant execute on function private.my_gym_offer(uuid) to authenticated;
create function public.my_gym_offer_v1(p_offer uuid) returns jsonb language sql security invoker set search_path='' as $$select private.my_gym_offer(p_offer)$$;
revoke all on function public.my_gym_offer_v1(uuid) from public,anon;
grant execute on function public.my_gym_offer_v1(uuid) to authenticated;

-- Accepting: the member's plan lock, then the offer row. A repeat answers from the stored copy, whoever asks and however often.
create function private.gym_offer_accept(p_offer uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();o private.gym_programme_offers;c private.gym_programme_copies;mem public.gym_members;g public.gyms;v private.gym_programme_template_versions;pid uuid;
begin
 if not private.member_active() or p_offer is null then raise exception 'Active account required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into o from private.gym_programme_offers where id=p_offer and recipient=uid for update;
 if not found then raise exception 'Offer not found' using errcode='PT404'; end if;
 if o.status='accepted' then
  select * into c from private.gym_programme_copies where offer_id=o.id;
  if not found then raise exception 'The copy is no longer held' using errcode='PT409',hint='copy_missing'; end if;
  return jsonb_build_object('offerId',o.id,'status','accepted','programmeId',c.programme_id,'duplicate',true);
 end if;
 if o.status='declined' then raise exception 'You already declined this offer' using errcode='PT409',hint='already_declined'; end if;
 if o.status='withdrawn' then raise exception 'The gym withdrew this offer' using errcode='PT409',hint='offer_withdrawn'; end if;
 select * into g from public.gyms where id=o.gym_id;
 select * into mem from public.gym_members where id=o.member_id and gym_id=o.gym_id;
 if g.closed_at is not null or g.offboarded_at is not null then raise exception 'This gym is no longer active' using errcode='PT409',hint='gym_offboarded'; end if;
 if mem.id is null or mem.linked_user_id is distinct from uid or mem.archived then raise exception 'You are not linked to this gym' using errcode='PT409',hint='not_linked'; end if;
 select * into v from private.gym_programme_template_versions where template_id=o.template_id and version=o.template_version;
 pid:=gen_random_uuid();
 insert into public.programmes(id,owner_id,name,description,version,days,current) values(pid,uid,v.name,v.description,1,v.days,false);
 insert into private.gym_programme_copies(offer_id,owner_id,programme_id,gym_id,gym_name,template_id,template_name,template_version)
  values(o.id,uid,pid,o.gym_id,g.name,o.template_id,v.name,o.template_version);
 update private.gym_programme_offers set status='accepted',decided_at=now() where id=o.id;
 insert into private.gym_programme_events(gym_id,offer_id,actor_id,kind) values(o.gym_id,o.id,uid,'accepted');
 return jsonb_build_object('offerId',o.id,'status','accepted','programmeId',pid,'duplicate',false);
end $$;
revoke all on function private.gym_offer_accept(uuid) from public,anon;
grant execute on function private.gym_offer_accept(uuid) to authenticated;
create function public.gym_offer_accept_v1(p_offer uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_offer_accept(p_offer)$$;
revoke all on function public.gym_offer_accept_v1(uuid) from public,anon;
grant execute on function public.gym_offer_accept_v1(uuid) to authenticated;

create function private.gym_offer_decline(p_offer uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();o private.gym_programme_offers;
begin
 if not private.member_active() or p_offer is null then raise exception 'Active account required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into o from private.gym_programme_offers where id=p_offer and recipient=uid for update;
 if not found then raise exception 'Offer not found' using errcode='PT404'; end if;
 if o.status='accepted' then raise exception 'You already accepted this offer; the copy is yours' using errcode='PT409',hint='already_accepted'; end if;
 if o.status='withdrawn' then raise exception 'The gym withdrew this offer' using errcode='PT409',hint='offer_withdrawn'; end if;
 if o.status='declined' then return jsonb_build_object('offerId',o.id,'status','declined','duplicate',true); end if;
 update private.gym_programme_offers set status='declined',decided_at=now() where id=o.id;
 insert into private.gym_programme_events(gym_id,offer_id,actor_id,kind) values(o.gym_id,o.id,uid,'declined');
 return jsonb_build_object('offerId',o.id,'status','declined','duplicate',false);
end $$;
revoke all on function private.gym_offer_decline(uuid) from public,anon;
grant execute on function private.gym_offer_decline(uuid) to authenticated;
create function public.gym_offer_decline_v1(p_offer uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_offer_decline(p_offer)$$;
revoke all on function public.gym_offer_decline_v1(uuid) from public,anon;
grant execute on function public.gym_offer_decline_v1(uuid) to authenticated;

create function private.my_programme_sources() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('programmeId',c.programme_id,'offerId',c.offer_id,'gymId',c.gym_id,'gymName',c.gym_name,'templateName',c.template_name,
   'templateVersion',c.template_version,'acceptedAt',c.accepted_at) order by c.accepted_at desc,c.offer_id)
  from private.gym_programme_copies c where c.owner_id=auth.uid()),'[]'::jsonb);
end $$;
revoke all on function private.my_programme_sources() from public,anon;
grant execute on function private.my_programme_sources() to authenticated;
create function public.my_programme_sources_v1() returns jsonb language sql security invoker set search_path='' as $$select private.my_programme_sources()$$;
revoke all on function public.my_programme_sources_v1() from public,anon;
grant execute on function public.my_programme_sources_v1() to authenticated;

-- 5. A pending offer ends (withdrawn, status only) when the member unlinks or the gym is offboarded. An accepted copy is never touched.
create function private.gym_programme_unlink_sweep() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.linked_user_id is not null and new.linked_user_id is distinct from old.linked_user_id then
  with w as (update private.gym_programme_offers set status='withdrawn',reason='unlinked',decided_at=now() where member_id=new.id and status='pending' returning id,gym_id)
  insert into private.gym_programme_events(gym_id,offer_id,actor_id,kind,reason) select w.gym_id,w.id,'00000000-0000-4000-8000-00000000a001'::uuid,'withdrawn','unlinked' from w;
 end if;
 return null;
end $$;
revoke all on function private.gym_programme_unlink_sweep() from public,anon,authenticated;
create trigger gym_programme_unlink after update of linked_user_id on public.gym_members for each row execute function private.gym_programme_unlink_sweep();

create function private.gym_programme_offboard_sweep() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.offboarded_at is not null and old.offboarded_at is null then
  with w as (update private.gym_programme_offers set status='withdrawn',reason='gym_offboarded',decided_at=now() where gym_id=new.id and status='pending' returning id,gym_id)
  insert into private.gym_programme_events(gym_id,offer_id,actor_id,kind,reason) select w.gym_id,w.id,'00000000-0000-4000-8000-00000000a001'::uuid,'withdrawn','gym_offboarded' from w;
 end if;
 return null;
end $$;
revoke all on function private.gym_programme_offboard_sweep() from public,anon,authenticated;
create trigger gym_programme_offboard after update of offboarded_at on public.gyms for each row execute function private.gym_programme_offboard_sweep();
