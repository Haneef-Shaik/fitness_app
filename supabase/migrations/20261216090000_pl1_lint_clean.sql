-- PL-1: the replayed schemas lint clean (`supabase db lint --schema public,private --level warning`, the hosted backend job's step).
--
-- Nothing here changes what any function returns, raises or writes. Each change only removes a finding the linter (plpgsql_check) made
-- in CLI 2.121.0 against the schemas as the migrations left them:
--
--  1. Volatility. private.food_date, private.food_amount, private.food_scaled, private.try_date and private.member_date were declared IMMUTABLE, but their
--     bodies are STABLE (a text-to-date cast reads DateStyle; jsonb_build_object is STABLE). A caller may cache an IMMUTABLE call or
--     fold it into an index, so the declaration must not promise more than the body keeps. They become STABLE. Nothing depended on the
--     old label: no index expression, generated column, column default, check constraint, view or policy references any of the five
--     (pg_depend and a catalogue search found none; see docs/plan/runs/PL-1/ci-lint-fix.md). Their callers are plpgsql bodies that
--     are STABLE or VOLATILE themselves, so no caller becomes a new finding.
--  2. `'{}'` assigned to a uuid[] or text[] variable is an implicit text-to-array cast; it is now written `'{}'::uuid[]` or
--     `'{}'::text[]` (gym_finance_command, recipe_save, meal_copy, gym_request_projection). The value is the same empty array.
--  3. Unused variables are dropped: `opening` (gym_import_command), `totals` (recipe_save), `e` (erasure_purge_rows), and in gym_finance_command `today` with
--     its assignment (never read; gym.timezone is checked against pg_timezone_names where a gym is created, 20261210090000) and the
--     outer `i`, which the `for i in` loop shadowed.
--  4. private.gym_retention_run deleted each ledger table through `execute format('delete from public.%I ...', t)` in a
--     `foreach t in array`. At runtime that loop is correct (verify-gym-lifecycle removes every table's rows through it); the linter
--     reported "relation public.{gym_allocations,...} does not exist" because it folds the loop variable to the whole array literal.
--     The deletes are now eight static statements, in the same order (foreign keys and the ledger guards depend on it), each scoped to
--     `gym_id = p_gym`, so the linter can check every table and a reader can see the one gym each statement touches.
--
-- Each function is CREATE OR REPLACEd with its signature, owner, grants and attributes unchanged (the bodies below are the live
-- definitions with only the edits above). The old definitions are in 20261207090100 (food, recipe, meal), 20261214090100 (member_date),
-- 20261215090300 (erasure_purge_rows), 20261212090200
-- (gym_request_projection), 20261212090500 (gym_retention_run) and 20261212090600 (gym_import_command, gym_finance_command).

alter function private.food_date(jsonb, text) stable;
alter function private.food_amount(jsonb, jsonb) stable;
alter function private.food_scaled(jsonb, jsonb) stable;
alter function private.try_date(text) stable;
alter function private.member_date(jsonb, text) stable;

CREATE OR REPLACE FUNCTION private.gym_import_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);gym public.gyms;today date;mode text;rows_in jsonb;checked jsonb;summary jsonb;batch public.gym_import_batches;
 res jsonb;bid uuid;selected integer[];reviewed integer[];sel_hash text;bad integer[];notice text;created integer:=0;updated integer:=0;seq integer;rw record;member_id uuid;
 extid text;outcomes jsonb:='[]'::jsonb;plan public.gym_plans;mrow public.gym_members;membership_id uuid;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 if kind not in ('import.preview','import.commit') then raise exception 'Unsupported import operation' using errcode='22023'; end if;
 if octet_length(p_command::text)>10000000 then raise exception 'The import is larger than 10 MB' using errcode='PT413'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  if previous.kind='import.preview' then
   select * into batch from public.gym_import_batches where id=(previous.result->>'batchId')::uuid;
   return jsonb_build_object('batchId',batch.id,'status','previewed','mode',batch.mode,'summary',private.gym_import_summary(batch.rows),'previewHash',batch.preview_hash,'rows',(select jsonb_agg(r-'raw' order by (r->>'row')::integer) from jsonb_array_elements(batch.rows) r));
  end if;
  return previous.result;
 end if;
 select * into gym from public.gyms where id=gid and closed_at is null for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if gym.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 today:=(now() at time zone gym.timezone)::date;
 if kind='import.preview' then
  perform private.assert_no_health_scope(body-'rows');
  bid:=(body->>'batchId')::uuid;mode:=coalesce(body->>'mode','create');rows_in:=body->'rows';
  if bid is null or mode not in ('create','create_update') then raise exception 'A batch ID and a mode (create or create_update) are required' using errcode='PT422'; end if;
  if exists(select 1 from public.gym_import_batches where id=bid and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from public.gym_import_batches where id=bid) then raise exception 'This batch ID is already used' using errcode='PT409'; end if;
  if jsonb_typeof(rows_in)<>'array' or jsonb_array_length(rows_in)=0 then raise exception 'The file has no data rows' using errcode='PT422'; end if;
  if jsonb_array_length(rows_in)>2000 then raise exception 'The file has more than 2,000 data rows' using errcode='PT413'; end if;
  if mode='create_update' and scope='front_desk' then raise exception 'Updating existing members needs an owner or manager' using errcode='42501'; end if;
  if length(coalesce(body->>'fileName',''))>200 then raise exception 'The file name is at most 200 characters' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(rows_in) e where jsonb_typeof(e)<>'object') then raise exception 'Every row is an object' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(rows_in) e,jsonb_object_keys(e) k where k not in ('row','external_member_id','name','phone','email','age_status','joined_on','plan_code','starts_on','ends_on','opening_due','tags')) then raise exception 'The file has a column that is not in the template' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(rows_in) e,jsonb_each(e-'row') kv where jsonb_typeof(kv.value)='string' and length(kv.value#>>'{}')>500) then raise exception 'A cell is longer than 500 characters' using errcode='PT422'; end if;
  select jsonb_agg(jsonb_build_object('row',c.rownum,'status',c.status,'errors',to_jsonb(c.errors),'warnings',to_jsonb(c.warnings),'normalized',c.normalized,'duplicate',c.duplicate,'raw',c.raw,'outcome',null) order by c.rownum)
   into checked from private.gym_import_check(gid,scope,mode,rows_in,today) c;
  if exists(select 1 from jsonb_array_elements(checked) r where r->>'row' is null) or (select count(distinct r->>'row') from jsonb_array_elements(checked) r)<>jsonb_array_length(checked) then raise exception 'Row numbers must be positive and unique' using errcode='PT422'; end if;
  summary:=private.gym_import_summary(checked);
  insert into public.gym_import_batches(id,gym_id,created_by,mode,file_name,row_count,valid_count,error_count,duplicate_count,update_count,preview_hash,rows)
   values(bid,gid,uid,mode,coalesce(body->>'fileName',''),(summary->>'rows')::integer,(summary->>'valid')::integer,(summary->>'errors')::integer,(summary->>'duplicates')::integer,(summary->>'updates')::integer,
    md5(checked::text),checked);
  res:=jsonb_build_object('batchId',bid,'status','previewed','mode',mode,'summary',summary,'previewHash',md5(checked::text),'rows',(select jsonb_agg(r-'raw' order by (r->>'row')::integer) from jsonb_array_elements(checked) r));
  insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'import.preview',fingerprint,jsonb_build_object('batchId',bid,'status','previewed','summary',summary,'previewHash',md5(checked::text)));
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,'import.preview',jsonb_build_object('batchId',bid,'summary',summary));
  return res;
 end if;
 -- import.commit
 bid:=(body->>'batchId')::uuid;
 select * into batch from public.gym_import_batches where id=bid and gym_id=gid for update;
 if not found then raise exception 'Import batch not found' using errcode='PT404'; end if;
 if scope='front_desk' and batch.created_by<>uid then raise exception 'Import batch not found' using errcode='PT404'; end if;
 if jsonb_typeof(body->'selectedRows')<>'array' or exists(select 1 from jsonb_array_elements(body->'selectedRows') e where jsonb_typeof(e)<>'number' or (e#>>'{}') !~ '^[1-9][0-9]{0,6}$') then raise exception 'Select the rows to save' using errcode='PT422'; end if;
 selected:=array(select distinct (e#>>'{}')::integer from jsonb_array_elements(body->'selectedRows') e order by 1);
 if cardinality(selected)=0 then raise exception 'Select at least one row to save' using errcode='PT422'; end if;
 reviewed:='{}';
 if body ? 'reviewedDuplicates' then
  if jsonb_typeof(body->'reviewedDuplicates')<>'array' or exists(select 1 from jsonb_array_elements(body->'reviewedDuplicates') e where jsonb_typeof(e)<>'number' or (e#>>'{}') !~ '^[1-9][0-9]{0,6}$') then raise exception 'Reviewed duplicates are row numbers' using errcode='PT422'; end if;
  reviewed:=array(select distinct (e#>>'{}')::integer from jsonb_array_elements(body->'reviewedDuplicates') e order by 1);
  if cardinality(reviewed)>0 and scope not in ('owner','manager') then raise exception 'Possible duplicates need an owner or manager review' using errcode='42501'; end if;
 end if;
 sel_hash:=md5(selected::text||'|'||reviewed::text);
 if batch.status='committed' then
  if batch.selection_hash<>sel_hash then raise exception 'This batch was already saved with a different selection' using errcode='PT409'; end if;
  insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'import.commit',fingerprint,batch.result);
  return batch.result;
 end if;
 if body->>'previewHash' is null or body->>'previewHash'<>batch.preview_hash then raise exception 'The preview changed; preview the file again' using errcode='PT409'; end if;
 notice:=nullif(btrim(coalesce(body->>'noticeVersion','')),'');
 if notice is null or length(notice)>100 then raise exception 'The notice version is required' using errcode='PT422'; end if;
 if exists(select 1 from unnest(selected) s where not exists(select 1 from jsonb_array_elements(batch.rows) r where (r->>'row')::integer=s)) then raise exception 'A selected row is not in this batch' using errcode='PT422'; end if;
 bad:=array(select s from unnest(selected) s join jsonb_array_elements(batch.rows) r on (r->>'row')::integer=s where r->>'status'='error');
 if cardinality(bad)>0 then raise exception 'Rows with errors cannot be saved: %',array_to_string(bad,', ') using errcode='PT422'; end if;
 bad:=array(select s from unnest(selected) s join jsonb_array_elements(batch.rows) r on (r->>'row')::integer=s where r->>'status'='duplicate' and not (s=any(reviewed)));
 if cardinality(bad)>0 then raise exception 'Possible duplicates need an explicit review: %',array_to_string(bad,', ') using errcode='PT422'; end if;
 select coalesce(max(member_sequence),0) into seq from public.gyms where id=gid;
 for rw in select (x->>'row')::integer rn,x->>'status' st,x->'normalized' nz from jsonb_array_elements(batch.rows) x where (x->>'row')::integer=any(selected) order by (x->>'row')::integer loop
  if rw.st='update' then
   select * into mrow from public.gym_members where id=(rw.nz->>'memberId')::uuid and gym_id=gid for update;
   if not found or mrow.revision<>(rw.nz->'before'->>'revision')::integer then raise exception 'Member changed since the preview (row %); preview the file again',rw.rn using errcode='PT409'; end if;
   update public.gym_members set name=rw.nz->>'name',phone=coalesce(rw.nz->>'phone',phone),email=coalesce(rw.nz->>'email',email),age_status=rw.nz->>'ageStatus',
    tags=case when jsonb_array_length(rw.nz->'tags')>0 then array(select jsonb_array_elements_text(rw.nz->'tags')) else tags end,revision=revision+1 where id=mrow.id;
   updated:=updated+1;outcomes:=outcomes||jsonb_build_array(jsonb_build_object('row',rw.rn,'outcome','updated','memberId',mrow.id));
  else
   seq:=seq+1;member_id:=private.derived_uuid(bid::text||':'||rw.rn);
   extid:=rw.nz->>'externalId';
   -- A duplicate the owner reviewed and chose to save keeps no second copy of an external ID the register already holds.
   if extid is not null and exists(select 1 from public.gym_members where gym_id=gid and external_id=extid) then extid:=null; end if;
   if exists(select 1 from public.gym_members where id=member_id) then raise exception 'Gym record not found' using errcode='PT404'; end if;
   insert into public.gym_members(id,gym_id,number,name,phone,email,age_status,joined_on,tags,notes,notice_version,external_id)
    values(member_id,gid,seq,rw.nz->>'name',rw.nz->>'phone',rw.nz->>'email',rw.nz->>'ageStatus',(rw.nz->>'joinedOn')::date,array(select jsonb_array_elements_text(rw.nz->'tags')),'',notice,extid);
   if rw.nz->>'planCode' is not null then
    select * into plan from public.gym_plans where id=(rw.nz->>'planId')::uuid and gym_id=gid order by version desc limit 1;
    if not found or plan.version<>(rw.nz->>'planVersion')::integer or plan.archived then raise exception 'A plan changed since the preview (row %); preview the file again',rw.rn using errcode='PT409'; end if;
    membership_id:=private.derived_uuid(bid::text||':m:'||rw.rn);
    insert into public.gym_memberships(id,gym_id,member_id,plan_id,plan_version,starts_on,ends_on,original_ends_on,snapshot,actor_id)
     values(membership_id,gid,member_id,plan.id,plan.version,(rw.nz->>'startsOn')::date,(rw.nz->>'endsOn')::date,(rw.nz->>'endsOn')::date,to_jsonb(plan)-'gym_id'-'created_at',uid);
   end if;
   if coalesce((rw.nz->>'openingDuePaise')::bigint,0)>0 then
    insert into public.gym_charges(id,gym_id,member_id,membership_id,amount_paise,due_on,label,actor_id,kind)
     values(private.derived_uuid(bid::text||':c:'||rw.rn),gid,member_id,null,(rw.nz->>'openingDuePaise')::bigint,today,'Opening balance (imported)',uid,'opening_balance');
   end if;
   created:=created+1;outcomes:=outcomes||jsonb_build_array(jsonb_build_object('row',rw.rn,'outcome','saved','memberId',member_id,'number',seq));
  end if;
 end loop;
 if created>0 then update public.gyms set member_sequence=seq where id=gid; end if;
 -- The file's raw cells are dropped once the batch is committed; the normalised rows and outcomes remain as the record.
 select jsonb_agg(case when (x->>'row')::integer=any(selected) then (x-'raw')||jsonb_build_object('outcome',(select o->>'outcome' from jsonb_array_elements(outcomes) o where (o->>'row')::integer=(x->>'row')::integer),'memberId',(select o->>'memberId' from jsonb_array_elements(outcomes) o where (o->>'row')::integer=(x->>'row')::integer))
                  else (x-'raw')||jsonb_build_object('outcome',case when x->>'status'='error' then 'error' else 'skipped' end) end order by (x->>'row')::integer)
  into checked from jsonb_array_elements(batch.rows) x;
 res:=jsonb_build_object('batchId',bid,'status','committed','saved',created,'updated',updated,'skipped',(select count(*) from jsonb_array_elements(checked) x where x->>'outcome'='skipped'),'errors',(select count(*) from jsonb_array_elements(checked) x where x->>'outcome'='error'),
  'rows',(select jsonb_agg(jsonb_build_object('row',x->>'row','outcome',x->>'outcome','memberId',x->>'memberId','errors',x->'errors') order by (x->>'row')::integer) from jsonb_array_elements(checked) x));
 update public.gym_import_batches set status='committed',rows=checked,selection_hash=sel_hash,result=res,committed_by=uid,committed_at=now(),revision=revision+1 where id=bid;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'import.commit',fingerprint,res);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,'import.commit',jsonb_build_object('batchId',bid,'saved',created,'updated',updated));
 return res;
end $function$;

CREATE OR REPLACE FUNCTION private.gym_finance_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);res jsonb;gym public.gyms;
 rid uuid;mid uuid;rtype text;mem public.gym_members;plan public.gym_plans;reqrow public.gym_requests;proj jsonb;inner_res jsonb;note text;pend integer;target_ms public.gym_memberships;
 grp uuid;steps jsonb;links jsonb:='[]'::jsonb;member_ids uuid[]:='{}'::uuid[];mrow record;st jsonb;sk text;sid uuid;sp jsonb;rev integer;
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
    inner_res:=private.gym_command_core(jsonb_build_object('gymId',gid,'id',private.derived_uuid(oid::text||':cancel'),'kind','membership.cancel','payload',jsonb_build_object(
     'memberId',reqrow.member_id,'expectedRevision',mem.revision,'membershipId',reqrow.membership_id,'membershipRevision',(proj->'membership'->>'revision')::integer,'effectiveDate',reqrow.effective_on,'reason',reqrow.reason)));
    res:=jsonb_build_object('requestId',rid,'status','approved','membershipId',reqrow.membership_id);
   else
    inner_res:=private.gym_command_core(jsonb_build_object('gymId',gid,'id',private.derived_uuid(oid::text||':issue'),'kind','membership.issue','payload',jsonb_build_object(
     'memberId',reqrow.member_id,'expectedRevision',mem.revision,'planId',reqrow.plan_id,'planVersion',(proj->'plan'->>'version')::integer,'membershipId',private.derived_uuid(rid::text||':membership'),'startsOn',reqrow.starts_on)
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
end $function$;

CREATE OR REPLACE FUNCTION private.recipe_save(p_uid uuid, p_eid uuid, p_base integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d jsonb := p_payload -> 'recipe'; current public.recipes; nm text; yield_n numeric; cooked jsonb; v_notes text; ing jsonb; snap jsonb; scaled jsonb;
  items jsonb := '[]'::jsonb; ids uuid[] := '{}'::uuid[]; iid uuid; fid uuid; fver integer; k text; vals numeric; per jsonb;
  unk boolean; any_unknown boolean := false; ver_out integer;
begin
  if jsonb_typeof(d) is distinct from 'object' or private.plan_uuid(d -> 'id', 'recipe id') <> p_eid then raise exception 'Invalid recipe' using errcode = '22023'; end if;
  nm := private.plan_text(d -> 'name', 'name', 1, 100);
  yield_n := private.food_num(d -> 'yieldServings', 'yield', 0, 1000, true);
  cooked := case when d -> 'cookedYield' is null or jsonb_typeof(d -> 'cookedYield') = 'null' then null else d -> 'cookedYield' end;
  if cooked is not null then
    if jsonb_typeof(cooked) is distinct from 'object' then raise exception 'Invalid cooked yield' using errcode = '22023'; end if;
    perform private.food_num(cooked -> 'quantity', 'cooked yield', 0, 100000, true);
    if private.plan_text(cooked -> 'unit', 'cooked yield unit', 1, 20) not in ('g', 'ml') then raise exception 'Invalid cooked yield unit' using errcode = '22023'; end if;
    cooked := jsonb_build_object('quantity', cooked -> 'quantity', 'unit', cooked -> 'unit');
  end if;
  if jsonb_typeof(d -> 'notes') is distinct from 'string' or length(d ->> 'notes') > 2000 then raise exception 'Invalid notes' using errcode = '22023'; end if;
  v_notes := d ->> 'notes';
  if jsonb_typeof(d -> 'ingredients') is distinct from 'array' or jsonb_array_length(d -> 'ingredients') not between 1 and 100 then raise exception 'Invalid ingredients' using errcode = '22023'; end if;

  for ing in select e from jsonb_array_elements(d -> 'ingredients') e loop
    if jsonb_typeof(ing) is distinct from 'object' then raise exception 'Invalid ingredient' using errcode = '22023'; end if;
    iid := private.plan_uuid(ing -> 'id', 'ingredient id');
    if iid = any (ids) then raise exception 'Ingredient ids must differ' using errcode = '22023'; end if;
    ids := array_append(ids, iid);
    fid := private.plan_uuid(ing -> 'foodId', 'food id');
    fver := case when ing -> 'foodVersion' is null or jsonb_typeof(ing -> 'foodVersion') = 'null' then null else private.plan_int(ing -> 'foodVersion', 'food version', null) end;
    snap := private.food_snapshot(p_uid, fid, fver);
    if (snap ->> 'archived_now')::boolean then raise exception 'An archived food cannot be an ingredient' using errcode = '22023'; end if;
    scaled := private.food_scaled(snap, ing -> 'amount');
    items := items || jsonb_build_array(jsonb_build_object('id', iid, 'foodId', fid, 'foodVersion', (snap ->> 'version')::integer, 'name', snap ->> 'name',
      'amount', case when ing -> 'amount' ->> 'kind' = 'portion' then jsonb_build_object('kind', 'portion', 'name', ing -> 'amount' -> 'name', 'count', ing -> 'amount' -> 'count') else jsonb_build_object('kind', 'reference', 'quantity', ing -> 'amount' -> 'quantity', 'unit', ing -> 'amount' -> 'unit') end, 'quantity', scaled -> 'quantity', 'unit', scaled -> 'unit', 'portion', scaled -> 'portion', 'nutrients', scaled -> 'nutrients'));
  end loop;

  -- A value any ingredient lacks is unknown for the recipe, never a quiet partial sum (PRD 9.2); per serving = total / yield.
  per := '{}'::jsonb;
  foreach k in array array['kcal', 'protein', 'carbs', 'fat', 'fibre'] loop
    select bool_or(not private.nutrient_known(e -> 'nutrients', k)), sum(private.nutrient_num(e -> 'nutrients', k))
      into unk, vals from jsonb_array_elements(items) e;
    if unk then any_unknown := true; per := per || jsonb_build_object(k, null); else per := per || jsonb_build_object(k, vals / yield_n); end if;
  end loop;

  select * into current from public.recipes where id = p_eid for update;
  if not found then
    if p_base <> 0 then raise exception 'Recipe not found' using errcode = '42501'; end if;
    insert into public.recipes(id, owner_id, version, name, yield_servings, cooked_yield, ingredients, nutrients, incomplete, notes, archived)
    values (p_eid, p_uid, 1, nm, yield_n, cooked, items, per, any_unknown, v_notes, false);
    ver_out := 1;
  else
    if current.owner_id <> p_uid then
      if p_base = 0 then raise exception 'Recipe already exists' using errcode = '40001'; end if;
      raise exception 'Recipe not found' using errcode = '42501';
    end if;
    if p_base = 0 then raise exception 'Recipe already exists' using errcode = '40001'; end if;
    if current.version <> p_base then raise exception 'Recipe changed; review the current version' using errcode = '40001'; end if;
    update public.recipes set version = current.version + 1, name = nm, yield_servings = yield_n, cooked_yield = cooked, ingredients = items,
      nutrients = per, incomplete = any_unknown, notes = v_notes, updated_at = now() where id = p_eid;
    ver_out := current.version + 1;
  end if;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', ver_out), private.food_warnings('{}'::jsonb, any_unknown));
end $function$;

CREATE OR REPLACE FUNCTION private.meal_copy(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sd date; dd date; sc text; dc text; tz text; src public.meal_items; ids uuid[] := '{}'::uuid[]; moment timestamptz; has_dest boolean; new_id uuid;
begin
  if p_base <> 0 then raise exception 'Invalid operation' using errcode = '22023'; end if;
  sd := private.food_date(p_payload -> 'sourceDate', 'source date');
  dd := private.food_date(p_payload -> 'destinationDate', 'destination date');
  sc := case when p_payload -> 'sourceCategory' is null or jsonb_typeof(p_payload -> 'sourceCategory') = 'null' then null else private.plan_text(p_payload -> 'sourceCategory', 'source category', 1, 100) end;
  dc := case when p_payload -> 'destinationCategory' is null or jsonb_typeof(p_payload -> 'destinationCategory') = 'null' then null else private.plan_text(p_payload -> 'destinationCategory', 'destination category', 1, 100) end;
  tz := private.food_zone(p_payload -> 'timezone', 'time zone');
  if not exists (select 1 from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc)) then
    raise exception 'Nothing to copy' using errcode = '22023';
  end if;
  if (select count(*) from public.meal_items where owner_id = p_uid and local_date = dd and deleted_at is null)
     + (select count(*) from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc)) > 500 then
    raise exception 'A day holds at most 500 meal items' using errcode = '22023';
  end if;
  has_dest := exists (select 1 from public.meal_items where owner_id = p_uid and local_date = dd and deleted_at is null and (dc is null or category = dc));
  for src in select * from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc) order by consumed_at, id loop
    new_id := private.copied_item_id(p_oid, src.id);
    moment := (dd + (src.consumed_at at time zone src.timezone)::time)::timestamp at time zone tz;
    insert into public.meal_items(id, owner_id, label, food_id, food_version, recipe_id, recipe_version, quantity, unit, portion, kcal, protein, carbs, fat, fibre,
      category, consumed_at, local_date, timezone, source, confirmed, estimate, revision, copied_from)
    values (new_id, p_uid, src.label, src.food_id, src.food_version, src.recipe_id, src.recipe_version, src.quantity, src.unit, src.portion, src.kcal, src.protein,
      src.carbs, src.fat, src.fibre, coalesce(dc, src.category), moment, (moment at time zone tz)::date, tz, src.source, true, src.estimate, 1, src.id);
    ids := array_append(ids, new_id);
  end loop;
  return private.with_warnings(jsonb_build_object('id', p_eid, 'revision', 1, 'itemIds', to_jsonb(ids)),
    case when has_dest then '["destination_has_entries"]'::jsonb else '[]'::jsonb end);
end $function$;

CREATE OR REPLACE FUNCTION private.gym_request_projection(p_gym uuid, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.gym_requests;g public.gyms;m public.gym_members;today date;latest public.gym_plans;proposed public.gym_plans;ends date;conflicts text[]:='{}'::text[];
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
end $function$;

CREATE OR REPLACE FUNCTION private.erasure_purge_rows(p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o integer;stmt text;counts jsonb:='{}'::jsonb;n integer;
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
end $function$;

-- The retention run removes a closed gym's ledger once its schedule allows, and only that gym's: every delete below is `where gym_id = p_gym`.
create or replace function private.gym_retention_run(p_gym uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.gyms;st private.gym_lifecycle_state;months integer;removed jsonb:='{}'::jsonb;n integer;purged integer;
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
 delete from public.gym_allocations where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_allocations',n);
 delete from public.gym_principal_events where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_principal_events',n);
 delete from public.gym_receipts where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_receipts',n);
 delete from public.gym_charge_adjustments where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_charge_adjustments',n);
 delete from public.gym_payments where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_payments',n);
 delete from public.gym_receipt_counters where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_receipt_counters',n);
 delete from public.gym_charges where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_charges',n);
 delete from public.gym_correction_groups where gym_id=p_gym;
 get diagnostics n=row_count; removed:=removed||jsonb_build_object('gym_correction_groups',n);
 perform private.lifecycle_clear();
 if st.offboarded_by is not null then
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(p_gym,st.offboarded_by,gen_random_uuid(),'retention.run',jsonb_build_object('removed',removed));
 end if;
 return jsonb_build_object('status','removed','removed',removed,'exportBodiesPurged',purged);
end $$;
