-- G17.api part 4: gym export, offboarding, closure, erasure requests and ledger retention (PRD 13.5, 22.3; AC30 gym part, AC33;
-- architecture 003 3.3, 4.9). The export reads gym tables only. It never reads a member's sessions, food, body entries, goals,
-- photos or AI results, and it carries no account IDs of linked members. Offboarding and closure never touch member tables, so a
-- member's personal account and history continue. Ledger removal follows private.retention_schedule (guards in part 1).

-- 1. Exports. A bundle is built when it is requested (a gym's CSV set is small) and kept for 48 hours; every download is audited.
create table private.gym_exports (
 id uuid primary key,gym_id uuid not null references public.gyms(id),requested_by uuid not null references public.profiles(id),
 schema_version integer not null default 1,fingerprint text not null,manifest jsonb not null,files jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),expires_at timestamptz not null,purged_at timestamptz,
 check(expires_at>created_at)
);
create index gym_exports_gym on private.gym_exports(gym_id,created_at desc);
alter table private.gym_exports enable row level security;
revoke all on private.gym_exports from public,anon,authenticated;
create table private.gym_export_downloads (
 id uuid primary key default gen_random_uuid(),export_id uuid not null references private.gym_exports(id),gym_id uuid not null references public.gyms(id),
 actor_id uuid not null references public.profiles(id),file text not null,created_at timestamptz not null default now()
);
alter table private.gym_export_downloads enable row level security;
revoke all on private.gym_export_downloads from public,anon,authenticated;

-- A gym erasure request is logged for review; it is not an erasure (PRD 22.3: lawful-hold records are explained, not silently promised).
create table private.gym_erasure_requests (
 id uuid primary key,gym_id uuid not null references public.gyms(id),member_id uuid not null,requested_by uuid not null references public.profiles(id),
 reason text not null check(length(btrim(reason)) between 1 and 2000),status text not null default 'logged' check(status in ('logged','reviewed','completed','declined')),
 ledger_rows boolean not null,created_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.gym_members(gym_id,id)
);
alter table private.gym_erasure_requests enable row level security;
revoke all on private.gym_erasure_requests from public,anon,authenticated;

-- 2. CSV with formula neutralisation (OWASP): a text cell that begins with = + - @ tab or carriage return gets a leading apostrophe.
-- Numbers (paise) and booleans keep their plain form; nested JSON is written as text.
create function private.gym_csv_cell(v jsonb) returns text language plpgsql immutable set search_path='' as $$
declare t text;
begin
 if v is null or jsonb_typeof(v)='null' then return ''; end if;
 if jsonb_typeof(v) in ('number','boolean') then return v#>>'{}'; end if;
 t:=case when jsonb_typeof(v)='string' then v#>>'{}' else v::text end;
 -- A phone number in the register's validated form (+91 and ten digits) cannot carry a formula, so it stays as stored.
 if t ~ E'^[=+\\-@\\t\\r]' and t !~ '^\+91[6-9][0-9]{9}$' then t:=''''||t; end if;
 if t ~ E'[",\\r\\n]' then t:='"'||replace(t,'"','""')||'"'; end if;
 return t;
end $$;
revoke all on function private.gym_csv_cell(jsonb) from public,anon,authenticated;

create function private.gym_rows_csv(p_cols text[],p_rows jsonb) returns text language sql immutable set search_path='' as $$
 select array_to_string(p_cols,',')||E'\r\n'||coalesce((
  select string_agg((select string_agg(private.gym_csv_cell(e.r->u.c),',' order by u.o) from unnest(p_cols) with ordinality u(c,o)),E'\r\n' order by e.rn)||E'\r\n'
  from jsonb_array_elements(p_rows) with ordinality e(r,rn)),'')
$$;
revoke all on function private.gym_rows_csv(text[],jsonb) from public,anon,authenticated;

create function private.gym_table_csv(p_table text,p_gym uuid,p_exclude text[]) returns jsonb language plpgsql security definer set search_path='' as $$
declare cols text[];rows jsonb;
begin
 select array_agg(a.attname::text order by a.attnum) into cols from pg_attribute a
  where a.attrelid=format('public.%I',p_table)::regclass and a.attnum>0 and not a.attisdropped and a.attname<>all(p_exclude);
 execute format('select coalesce(jsonb_agg(to_jsonb(x) order by coalesce(to_jsonb(x)->>''id'',''''),to_jsonb(x)::text),''[]''::jsonb) from public.%I x where x.%I=$1',p_table,case when p_table='gyms' then 'id' else 'gym_id' end)
  using p_gym into rows;
 return jsonb_build_object('csv',private.gym_rows_csv(cols,rows),'rows',jsonb_array_length(rows),'columns',to_jsonb(cols));
end $$;
revoke all on function private.gym_table_csv(text,uuid,text[]) from public,anon,authenticated;

-- What the data looks like right now: an export is current only while this is unchanged. Lifecycle commands do not count.
create function private.gym_data_fingerprint(p_gym uuid) returns text language sql stable security definer set search_path='' as $$
 select md5(concat_ws('|',
  (select count(*)||'/'||coalesce(max(created_at)::text,'') from public.gym_commands where gym_id=p_gym and kind not in ('export.request','offboard.confirm','close.confirm','erasure.request')),
  (select count(*) from public.gym_members where gym_id=p_gym),(select count(*) from public.gym_charges where gym_id=p_gym),
  (select count(*) from public.gym_payments where gym_id=p_gym),(select count(*) from public.gym_receipts where gym_id=p_gym),
  (select coalesce(max(updated_at)::text,'') from public.gym_members where gym_id=p_gym),(select coalesce(max(updated_at)::text,'') from public.gym_memberships where gym_id=p_gym)))
$$;
revoke all on function private.gym_data_fingerprint(uuid) from public,anon,authenticated;

create function private.gym_export_build(p_gym uuid,p_fingerprint text) returns jsonb language plpgsql security definer set search_path='' as $$
declare spec jsonb:=jsonb_build_object(
  'gyms','{}'::text[],'gym_roles','{}'::text[],'gym_members',array['linked_user_id'],'gym_plans','{}'::text[],'gym_memberships','{}'::text[],'gym_freezes','{}'::text[],
  'gym_charges','{}'::text[],'gym_charge_adjustments','{}'::text[],'gym_payments','{}'::text[],'gym_principal_events','{}'::text[],'gym_allocations','{}'::text[],'gym_receipts','{}'::text[],
  'gym_receipt_counters','{}'::text[],'gym_visits','{}'::text[],'gym_commands','{}'::text[],'gym_audit','{}'::text[],'gym_staff_invites','{}'::text[],'gym_import_batches','{}'::text[],
  'gym_correction_groups','{}'::text[],'gym_requests','{}'::text[]);
 t text;part jsonb;files jsonb:='{}'::jsonb;listed jsonb:='[]'::jsonb;fname text;cols text[];rows jsonb;gym public.gyms;
begin
 select * into gym from public.gyms where id=p_gym;
 for t in select k from jsonb_object_keys(spec) k order by k loop
  part:=private.gym_table_csv(t,p_gym,array(select jsonb_array_elements_text(spec->t)));
  fname:=t||'.csv';
  files:=files||jsonb_build_object(fname,part->>'csv');
  listed:=listed||jsonb_build_array(jsonb_build_object('name',fname,'table',t,'rows',(part->>'rows')::integer,'columns',part->'columns'));
 end loop;
 -- Receipt index: one line per receipt, with what was later reversed or refunded from that payment.
 cols:=array['receipt_number','receipt_kind','issued_at','member_number','member_name','payment_id','payment_amount_paise','payment_method','received_at','reversed_paise','refunded_paise'];
 select coalesce(jsonb_agg(jsonb_build_object('receipt_number',r.number,'receipt_kind',r.kind,'issued_at',r.issued_at,'member_number',m.number,'member_name',m.name,'payment_id',p.id,
   'payment_amount_paise',p.amount_paise,'payment_method',p.method,'received_at',p.received_at,
   'reversed_paise',coalesce((select sum(e.amount_paise) from public.gym_principal_events e where e.payment_id=p.id and e.event_type='reversal'),0),
   'refunded_paise',coalesce((select sum(e.amount_paise) from public.gym_principal_events e where e.payment_id=p.id and e.event_type='refund'),0)) order by r.number),'[]'::jsonb)
  into rows from public.gym_receipts r join public.gym_payments p on p.id=r.payment_id and p.gym_id=r.gym_id join public.gym_members m on m.id=r.member_id and m.gym_id=r.gym_id where r.gym_id=p_gym;
 files:=files||jsonb_build_object('receipts_index.csv',private.gym_rows_csv(cols,rows));
 listed:=listed||jsonb_build_array(jsonb_build_object('name','receipts_index.csv','table',null::text,'rows',jsonb_array_length(rows),'columns',to_jsonb(cols)));
 select jsonb_agg(f||jsonb_build_object('bytes',octet_length(convert_to(files->>(f->>'name'),'UTF8')),'sha256',encode(sha256(convert_to(files->>(f->>'name'),'UTF8')),'hex')) order by f->>'name')
  into listed from jsonb_array_elements(listed) f;
 return jsonb_build_object('files',files,'manifest',jsonb_build_object(
  'schemaVersion',1,'format','csv','encoding','UTF-8','newline','CRLF','generatedAt',now(),'gymId',p_gym,'gymCode',gym.code,'timezone',gym.timezone,'currency',gym.currency,'moneyUnit','paise',
  'dataFingerprint',p_fingerprint,'files',listed,
  'notes',jsonb_build_array(
   'Text cells that begin with = + - @ tab or carriage return carry a leading apostrophe so a spreadsheet does not run them as formulas.',
   'This export holds this gym''s operational records only. A member''s personal fitness records belong to the member and are not part of it.',
   'Account identifiers of linked members are left out of the register file.',
   'Ledger rows are retained under the retention schedule after a gym closes; this file is not a deletion.')));
end $$;
revoke all on function private.gym_export_build(uuid,text) from public,anon,authenticated;

-- 3. Owner access to an export, which stays while the gym is read-only and for the export's 48 hours after closure.
create function private.gym_export_owner(p_gym uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 if exists(select 1 from public.gym_roles r where r.gym_id=p_gym and r.user_id=auth.uid() and r.role='owner' and r.revoked_at is null) then return; end if;
 if private.gym_scope(p_gym) is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 raise exception 'The owner role is required' using errcode='42501';
end $$;
revoke all on function private.gym_export_owner(uuid) from public,anon,authenticated;

create function private.gym_export_view(e private.gym_exports) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('exportId',e.id,'status',case when e.purged_at is not null or e.expires_at<=now() then 'expired' else 'ready' end,'createdAt',e.created_at,'expiresAt',e.expires_at,
  'schemaVersion',e.schema_version,'manifest',e.manifest)
$$;
revoke all on function private.gym_export_view(private.gym_exports) from public,anon,authenticated;

create function private.gym_export_get(p_gym uuid,p_export uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e private.gym_exports;
begin
 perform private.gym_export_owner(p_gym);
 select * into e from private.gym_exports where id=p_export and gym_id=p_gym;
 if not found then raise exception 'Export not found' using errcode='PT404'; end if;
 return private.gym_export_view(e);
end $$;
create function private.gym_export_list(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.gym_export_owner(p_gym);
 return coalesce((select jsonb_agg(z.v order by z.c desc) from (select private.gym_export_view(x)-'manifest' v,x.created_at c from private.gym_exports x where x.gym_id=p_gym order by x.created_at desc limit 20) z),'[]'::jsonb);
end $$;
-- A download is time-limited (48 hours from the request), audited, and gives one file of the bundle.
create function private.gym_export_file(p_gym uuid,p_export uuid,p_file text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.gym_exports;body text;uid uuid:=auth.uid();
begin
 perform private.gym_export_owner(p_gym);
 select * into e from private.gym_exports where id=p_export and gym_id=p_gym;
 if not found then raise exception 'Export not found' using errcode='PT404'; end if;
 if e.purged_at is not null or e.expires_at<=now() then raise exception 'This export has expired; request a new one' using errcode='PT410'; end if;
 body:=e.files->>p_file;
 if body is null then raise exception 'File not found in this export' using errcode='PT404'; end if;
 insert into private.gym_export_downloads(export_id,gym_id,actor_id,file) values(e.id,p_gym,uid,p_file);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(p_gym,uid,gen_random_uuid(),'export.download',jsonb_build_object('exportId',e.id,'file',p_file));
 return jsonb_build_object('name',p_file,'contentType','text/csv; charset=utf-8','content',body,'sha256',encode(sha256(convert_to(body,'UTF8')),'hex'),'expiresAt',e.expires_at);
end $$;
revoke all on function private.gym_export_get(uuid,uuid),private.gym_export_list(uuid),private.gym_export_file(uuid,uuid,text) from public,anon;
grant execute on function private.gym_export_get(uuid,uuid),private.gym_export_list(uuid),private.gym_export_file(uuid,uuid,text) to authenticated;
create function public.gym_export_get_v1(p_gym uuid,p_export uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_export_get(p_gym,p_export)$$;
create function public.gym_export_list_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_export_list(p_gym)$$;
create function public.gym_export_file_v1(p_gym uuid,p_export uuid,p_file text) returns jsonb language sql security invoker set search_path='' as $$select private.gym_export_file(p_gym,p_export,p_file)$$;
revoke all on function public.gym_export_get_v1(uuid,uuid),public.gym_export_list_v1(uuid),public.gym_export_file_v1(uuid,uuid,text) from public,anon;
grant execute on function public.gym_export_get_v1(uuid,uuid),public.gym_export_list_v1(uuid),public.gym_export_file_v1(uuid,uuid,text) to authenticated;

-- 4. Offboarding preview: the impact, the retention rule and the hash that the confirmation must carry.
create function private.gym_offboard_impact(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare fp text:=private.gym_data_fingerprint(p_gym);gym public.gyms;e private.gym_exports;months integer;impact jsonb;
begin
 select * into gym from public.gyms where id=p_gym;
 select * into e from private.gym_exports x where x.gym_id=p_gym and x.purged_at is null and x.expires_at>now() and x.fingerprint=fp order by x.created_at desc limit 1;
 select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
 impact:=jsonb_build_object(
  'gymId',p_gym,'name',gym.name,'state',case when gym.closed_at is not null then 'closed' when gym.offboarded_at is not null then 'read_only' else 'open' end,
  'members',(select count(*) from public.gym_members where gym_id=p_gym),
  'linkedMembers',(select count(*) from public.gym_members where gym_id=p_gym and linked_user_id is not null),
  'activeMemberships',(select count(*) from public.gym_memberships m where m.gym_id=p_gym and m.cancelled_on is null and m.ends_on>(now() at time zone gym.timezone)::date),
  'receipts',(select count(*) from public.gym_receipts where gym_id=p_gym),
  'totalDuePaise',coalesce((select sum(c.amount_paise+coalesce((select sum(a.delta_paise) from public.gym_charge_adjustments a where a.charge_id=c.id),0)-coalesce((select sum(l.delta_paise) from public.gym_allocations l where l.charge_id=c.id),0)) from public.gym_charges c where c.gym_id=p_gym),0),
  'queuedJobs',(select count(*) from private.jobs j where j.gym_id=p_gym and j.status in ('queued','running') and j.kind not in ('gym.export','gym.retention')),
  'pendingStaffInvites',(select count(*) from public.gym_staff_invites i where i.gym_id=p_gym and i.status='pending'),
  'pendingRequests',(select count(*) from public.gym_requests r where r.gym_id=p_gym and r.status='pending'),
  'exportCurrent',e.id is not null,'exportId',e.id,
  'ledgerRetention',jsonb_build_object('provisional',true,'months',months,'rule','Ledger and receipt rows stay until the retention period after closure has run; DEC-04 sets the real period.'),
  'personalHistory','kept',
  'willHappen',jsonb_build_array('The gym becomes read-only and its export stays available for 48 hours.','Queued reminders, messages and imports are cancelled; no new ones can be queued.','Pending staff invitations and front-desk requests are closed.','Closing then unlinks members from the register. Their own FitLog accounts and history are not touched.'));
 return impact||jsonb_build_object('previewHash',md5(impact::text));
end $$;
revoke all on function private.gym_offboard_impact(uuid) from public,anon,authenticated;
create function private.gym_offboard_preview(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.gym_export_owner(p_gym);
 return private.gym_offboard_impact(p_gym);
end $$;
revoke all on function private.gym_offboard_preview(uuid) from public,anon;
grant execute on function private.gym_offboard_preview(uuid) to authenticated;
create function public.gym_offboard_preview_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_offboard_preview(p_gym)$$;
revoke all on function public.gym_offboard_preview_v1(uuid) from public,anon;
grant execute on function public.gym_offboard_preview_v1(uuid) to authenticated;

-- 5. Lifecycle commands (owner only; scope, then the gym lock, then replay, as in 003 4.3).
create function private.gym_lifecycle_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
 perform set_config('fitlog.gym_lifecycle',gid::text,true);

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
  if not found then raise exception 'Member not found in this gym' using errcode='PT422'; end if;
  if length(why) not between 1 and 2000 then raise exception 'A reason of up to 2,000 characters is required' using errcode='PT422'; end if;
  insert into private.gym_erasure_requests(id,gym_id,member_id,requested_by,reason,ledger_rows) values(oid,gid,mem.id,uid,why,
   exists(select 1 from public.gym_charges c where c.gym_id=gid and c.member_id=mem.id) or exists(select 1 from public.gym_payments p where p.gym_id=gid and p.member_id=mem.id));
  select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
  res:=jsonb_build_object('requestId',oid,'status','logged','reviewRequired',true,'erased',false,
   'ledgerRetained',(select ledger_rows from private.gym_erasure_requests where id=oid),
   'explanation','Request logged for review. Ledger and receipt rows are kept under the retention schedule and are not erased by this request. Identifying fields are handled by the reviewed schedule, not promised here.',
   'ledgerRetention',jsonb_build_object('provisional',true,'months',months));
 end if;

 perform set_config('fitlog.gym_lifecycle','',true);
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,res);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,jsonb_build_object('result',res));
 return res;
exception
 when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
 when serialization_failure then raise exception '%',sqlerrm using errcode='PT409';
 when invalid_text_representation then raise exception 'A valid ID is required' using errcode='PT422';
end $$;
revoke all on function private.gym_lifecycle_command(jsonb) from public,anon;
grant execute on function private.gym_lifecycle_command(jsonb) to authenticated;
create function public.gym_lifecycle_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_lifecycle_command(p_command)$$;
revoke all on function public.gym_lifecycle_command_v1(jsonb) from public,anon;
grant execute on function public.gym_lifecycle_command_v1(jsonb) to authenticated;

-- Staff changes are writes too: an offboarded gym's role rows are read-only.
create trigger gym_read_only_when_offboarded before insert or update or delete on public.gym_roles for each row execute function private.guard_gym_writable();

-- 6. Retention (service role only; the gym.retention job calls it). Removes the ledger of a gym that is closed, not on legal hold and
-- past the scheduled period. The database guards enforce the same rule, so this function cannot remove more than policy allows.
create function private.gym_retention_run(p_gym uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.gyms;st private.gym_lifecycle_state;months integer;removed jsonb:='{}'::jsonb;n integer;t text;purged integer;
begin
 select * into g from public.gyms where id=p_gym for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select * into st from private.gym_lifecycle_state l where l.gym_id=p_gym;
 select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
 if g.closed_at is null or st.legal_hold_at is not null or months is null or g.closed_at>now()-make_interval(months=>months) then
  return jsonb_build_object('status','retained','reason',case when g.closed_at is null then 'gym_open' when st.legal_hold_at is not null then 'legal_hold' when months is null then 'kept_by_schedule' else 'period_not_elapsed' end,'removed',removed);
 end if;
 purged:=private.gym_exports_purge();
 perform set_config('fitlog.gym_lifecycle',p_gym::text,true);
 foreach t in array array['gym_allocations','gym_principal_events','gym_receipts','gym_charge_adjustments','gym_payments','gym_receipt_counters','gym_charges'] loop
  execute format('delete from public.%I where gym_id=$1',t) using p_gym;
  get diagnostics n=row_count;
  removed:=removed||jsonb_build_object(t,n);
 end loop;
 perform set_config('fitlog.gym_lifecycle','',true);
 if st.offboarded_by is not null then
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(p_gym,st.offboarded_by,gen_random_uuid(),'retention.run',jsonb_build_object('removed',removed));
 end if;
 return jsonb_build_object('status','removed','removed',removed,'exportBodiesPurged',purged);
end $$;
revoke all on function private.gym_retention_run(uuid) from public,anon,authenticated;
grant execute on function private.gym_retention_run(uuid) to service_role;
create function public.gym_retention_run_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_retention_run(p_gym)$$;
revoke all on function public.gym_retention_run_v1(uuid) from public,anon,authenticated;
grant execute on function public.gym_retention_run_v1(uuid) to service_role;

-- Export bodies hold personal data and are time-limited (48 hours): the body is emptied once the link has expired, whoever reads it
-- or not. Service role only; the gym.retention job calls it with the run above. The manifest (names, counts, hashes) stays as the record.
create function private.gym_exports_purge() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 update private.gym_exports set files='{}'::jsonb,purged_at=now() where purged_at is null and expires_at<=now();
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function private.gym_exports_purge() from public,anon,authenticated;
grant execute on function private.gym_exports_purge() to service_role;
create function public.gym_exports_purge_v1() returns integer language sql security invoker set search_path='' as $$select private.gym_exports_purge()$$;
revoke all on function public.gym_exports_purge_v1() from public,anon,authenticated;
grant execute on function public.gym_exports_purge_v1() to service_role;
