-- G17.api-fix1: every ID the G17.api commands derive from a hash is a valid RFC 4122 UUID.
--
-- The defect. G17.api derived IDs with `md5(seed)::uuid`. That casts 32 hex digits and sets no version or variant bits, so 7 of 8
-- derived IDs had a version nibble outside 1 to 8 or a variant outside 8 to b (131 of 150 imported members on a real replay). zod's
-- `z.uuid()` and the app's deep-link check refuse those: the Members list showed "Couldn't load this" for the whole gym after an import.
--
-- The fix. `private.derived_uuid(seed)` is `md5(seed)` with the version nibble set to 3 and the variant nibble set to 8 + (nibble & 3).
-- That is a UUID with the version 3 and RFC 4122 variant bits set (not a conformant v3, which hashes a namespace as well), built in pure SQL: no extension (uuid-ossp's v5 needs one, and Postgres has no
-- built-in sha1) and no new dependency. It stays a pure function of the seed (IMMUTABLE), so a given batch, operation or request still
-- derives the same IDs every time; 122 of the 128 hash bits are kept, so two different seeds still collide only by chance.
-- The same seeds are used as before (`bid:row`, `bid:m:row`, `bid:c:row`, `oid:cancel`, `oid:issue`, `rid:membership`, `oid:export`).
--
-- The three functions below are the live definitions (the import from 20261212090100, the finance command from 20261212090500 and the
-- lifecycle command from 20261212090400) with only `md5(x)::uuid` replaced by `private.derived_uuid(x)`; nothing else is edited.
-- MB-5's `private.copied_item_id` already sets both bit groups and is left as it is.
--
-- Also here (security finding M4 from G17.api's app review, additive): `private.gym_command` puts a stable `hint` in the 409 error
-- body for the two cases the app has to tell apart, `duplicate_reference` and `stale_revision`. See the last section.
--
-- Existing rows. Nothing is rewritten and the migration cannot fail on a database that has rows: it adds one function and re-creates
-- three. Rows written before it keep the IDs they have. Those IDs sit in `gym_members`, `gym_memberships`, `gym_charges` and, through
-- member IDs and membership IDs, in the append-only ledger tables (`gym_payments`, `gym_receipts`, `gym_allocations`,
-- `gym_charge_adjustments`, correction groups, audit and command rows), whose guards forbid updating or deleting them; a repair would
-- have to touch those tables, so none is attempted. There is no production data (hosted Supabase does not exist, OW-3 is open); test
-- data in disposable replays and on the shared stack is unaffected for new imports, and old test rows keep their IDs.

create function private.derived_uuid(p_seed text) returns uuid language sql immutable parallel safe strict set search_path='' as $$
  select (substr(h,1,12)||'3'||substr(h,14,3)||to_hex((get_byte(decode('0'||substr(h,17,1),'hex'),0)&3)|8)||substr(h,18))::uuid
    from (select md5(p_seed) h) s
$$;
revoke all on function private.derived_uuid(text) from public,anon,authenticated;

-- gym_import_command: 3 derived ID(s)
create or replace function private.gym_import_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);gym public.gyms;today date;mode text;rows_in jsonb;checked jsonb;summary jsonb;batch public.gym_import_batches;
 res jsonb;bid uuid;selected integer[];reviewed integer[];sel_hash text;bad integer[];notice text;created integer:=0;updated integer:=0;seq integer;rw record;member_id uuid;
 extid text;outcomes jsonb:='[]'::jsonb;plan public.gym_plans;mrow public.gym_members;membership_id uuid;opening jsonb;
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

-- gym_finance_command: 3 derived ID(s)
create or replace function private.gym_finance_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

-- gym_lifecycle_command: 1 derived ID(s)
create or replace function private.gym_lifecycle_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  eid:=private.derived_uuid(oid::text||':export');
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
end $function$;

-- private.gym_command: the wrapper every gym command goes through. A 40001 from the core becomes HTTP 409 (PT409) as before; the only
-- change is a stable machine-readable `hint` in the error body, so the app tells a duplicate payment reference (needs an owner or
-- manager review) from a stale member or membership revision (refresh and retry) without reading the message text. The `code`
-- (PT409) and `message` fields are unchanged; every other 409 keeps a null hint. The hint is not part of the persisted contract.
create or replace function private.gym_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 when serialization_failure then
  if sqlerrm like 'Possible duplicate payment reference%' then raise exception '%',sqlerrm using errcode='PT409',hint='duplicate_reference'; end if;
  if sqlerrm in ('Member account changed; review current amounts','Member changed','Membership changed') then raise exception '%',sqlerrm using errcode='PT409',hint='stale_revision'; end if;
  raise exception '%',sqlerrm using errcode='PT409';
end $function$;
