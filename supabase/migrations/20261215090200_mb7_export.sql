-- MB-7 part 3: the personal export (PRD 22.3, 21.2 last line; AC30, AC05 export part; architecture 003 3.3, 3.5).
-- A member asks for an export; a durable job (private.jobs, kind account.export) is due within 24 hours. The account
-- worker builds the bundle from the personal-entity registry below: one JSON file per entity, every row the member owns
-- (archived and soft-deleted rows included, so nothing is silently left out), plus a manifest with the schema, units,
-- time zone, row counts and checksums, and the list of private photos, which the member downloads through
-- personal-image-url-v1. The bundle lives 48 hours, every download is audited, and a new export can be asked for at any
-- time. Another member's data and gym staff-only records are never in it.

-- 1. The registry: every relation that refers to an account, and what export and erasure do with it. The completeness
-- check (private.personal_entity_gaps) fails when a table that refers to an account is missing here.
create table private.personal_entities (
 entity text primary key check(entity ~ '^[a-z][a-z_]{1,40}$'),
 relation text not null unique,
 owner_column text,
 disposition text not null check(disposition in ('export','exclude')),
 erase text not null check(erase in ('purge','profile','auth','keep','set_null')),
 purge_order integer check((erase='purge')=(purge_order is not null)),
 columns text[],
 omit_columns text[] not null default '{}',
 reason text not null check(length(reason) between 10 and 300),
 check(disposition='exclude' or owner_column is not null)
);
alter table private.personal_entities enable row level security;
revoke all on private.personal_entities from public,anon,authenticated;

insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('account','auth.users','id','export','auth',null,array['id','email','phone','created_at','email_confirmed_at','phone_confirmed_at','last_sign_in_at'],'{}','Sign-in identity: verified email or phone and dates. Secrets and provider metadata are not exported.'),
 ('identities','auth.identities','user_id','export','auth',null,array['provider','created_at','updated_at','last_sign_in_at'],'{}','Linked sign-in methods. Provider tokens and profile data are not exported.'),
 ('profile','public.profiles','id','export','profile',null,null,'{}','Profile and preferences (PRD 22.3).'),
 ('consent_events','public.consent_events','owner_id','export','profile',null,null,'{}','Consent events (PRD 22.3). They leave with the profile; keeping them after erasure is R-4.'),
 ('exercises','public.exercises','owner_id','export','purge',90,null,'{}','Custom exercises and their versions.'),
 ('programmes','public.programmes','owner_id','export','purge',80,null,'{}','Plans (PRD 22.3).'),
 ('programme_revisions','public.programme_revisions','owner_id','export','purge',70,null,'{}','Plan revision history.'),
 ('programme_schedules','public.programme_schedules','owner_id','export','purge',70,null,'{}','Plan schedules.'),
 ('schedule_occurrences','public.schedule_occurrences','owner_id','export','purge',60,null,'{}','Scheduled workouts and their outcomes.'),
 ('workout_sessions','public.workout_sessions','owner_id','export','purge',60,null,'{}','Workout history (PRD 22.3).'),
 ('performed_sets','public.performed_sets','owner_id','export','purge',50,null,'{}','Sets (PRD 22.3).'),
 ('workout_revisions','public.workout_revisions','owner_id','export','purge',50,null,'{}','Workout correction history.'),
 ('meal_items','public.meal_items','owner_id','export','purge',10,null,'{}','Confirmed meals (PRD 22.3).'),
 ('food_favourites','public.food_favourites','owner_id','export','purge',10,null,'{}','Favourite foods.'),
 ('recipe_revisions','public.recipe_revisions','owner_id','export','purge',20,null,'{}','Recipe versions.'),
 ('recipes','public.recipes','owner_id','export','purge',30,null,'{}','Recipes and their current version.'),
 ('food_revisions','public.food_revisions','owner_id','export','purge',20,null,'{}','Custom food versions.'),
 ('foods','public.foods','owner_id','export','purge',30,null,'{}','Custom foods.'),
 ('nutrition_targets','public.nutrition_targets','owner_id','export','purge',10,null,'{}','Nutrition targets.'),
 ('body_entries','public.body_entries','owner_id','export','purge',20,null,'{}','Body records (PRD 22.3).'),
 ('body_entry_revisions','public.body_entry_revisions','owner_id','export','purge',10,null,'{}','Body record revision history.'),
 ('goals','public.goals','owner_id','export','purge',40,null,'{}','Goals (PRD 22.3).'),
 ('goal_revisions','public.goal_revisions','owner_id','export','purge',10,null,'{}','Goal revision history.'),
 ('progress_photos','public.progress_photos','owner_id','export','purge',10,null,'{}','Progress photo records; the images are listed in the manifest.'),
 ('assets','public.assets','owner_id','export','purge',20,null,array['operation_id','request_hash','checked_object','object_path'],'Private files: type, size and status. Upload plumbing is not exported.'),
 ('notifications','public.notifications','owner_id','export','purge',10,null,array['dedupe_key'],'Inbox notices.'),
 ('mutation_outcomes','public.mutation_outcomes','owner_id','exclude','purge',10,null,'{}','Sync acknowledgements of operations; the records they acknowledge are exported.'),
 ('push_outbox','private.push_outbox','owner_id','exclude','purge',5,null,'{}','Captured generic pushes; the notices they point at are exported.'),
 ('account_exports','private.account_exports','owner_id','exclude','purge',5,null,'{}','The export bundles themselves; erasure purges them first.'),
 ('account_export_downloads','private.account_export_downloads','owner_id','exclude','keep',null,null,'{}','Download audit: actor id, export id, file name and time only; kept as an access log (PRD 22.1).'),
 ('identity_link_intents','private.identity_link_intents','user_id','exclude','auth',null,null,'{}','Ten-minute provider-link intents; they go with the sign-in identity.'),
 ('actors','private.actors','id','exclude','keep',null,null,'{}','The bare actor key that gym and job records point at; no personal field (003 3.3, R-4).'),
 ('jobs','private.jobs','user_id','exclude','keep',null,null,'{}','Job records: kind, status and times; no personal field in payload or result.'),
 ('job_operations','private.job_operations',null,'exclude','keep',null,null,'{}','Gym job operation keys: actor id only.'),
 ('gym_members','public.gym_members','linked_user_id','exclude','set_null',null,null,'{}','The gym''s register row; staff-only notes are never exported, and erasure clears the link.'),
 ('gym_lifecycle_state','private.gym_lifecycle_state',null,'exclude','set_null',null,null,'{}','Gym offboarding marker: actor id only, cleared with the profile.'),
 ('gym_roles','public.gym_roles',null,'exclude','keep',null,null,'{}','Gym staff role history: actor id only; erasure revokes live roles.'),
 ('gym_records','public.gym_audit',null,'exclude','keep',null,null,'{}','Gym-owned operational records keep the actor id only (003 3.3).'),
 ('gym_commands','public.gym_commands',null,'exclude','keep',null,null,'{}','Gym-owned command log: actor id only.'),
 ('gym_memberships','public.gym_memberships',null,'exclude','keep',null,null,'{}','Gym-owned membership records: actor id only.'),
 ('gym_freezes','public.gym_freezes',null,'exclude','keep',null,null,'{}','Gym-owned freeze records: actor id only.'),
 ('gym_charges','public.gym_charges',null,'exclude','keep',null,null,'{}','Gym ledger: actor id only; retained by the gym''s schedule.'),
 ('gym_charge_adjustments','public.gym_charge_adjustments',null,'exclude','keep',null,null,'{}','Gym ledger: actor id only.'),
 ('gym_payments','public.gym_payments',null,'exclude','keep',null,null,'{}','Gym ledger: actor id only.'),
 ('gym_principal_events','public.gym_principal_events',null,'exclude','keep',null,null,'{}','Gym ledger: actor id only.'),
 ('gym_allocations','public.gym_allocations',null,'exclude','keep',null,null,'{}','Gym ledger: actor id only.'),
 ('gym_visits','public.gym_visits',null,'exclude','keep',null,null,'{}','Gym attendance records: actor id only.'),
 ('gym_staff_invites','public.gym_staff_invites',null,'exclude','keep',null,null,'{}','Gym staff invitations: actor id only.'),
 ('gym_requests','public.gym_requests',null,'exclude','keep',null,null,'{}','Gym requests: actor id only.'),
 ('gym_correction_groups','public.gym_correction_groups',null,'exclude','keep',null,null,'{}','Gym ledger corrections: actor id only.'),
 ('gym_import_batches','public.gym_import_batches',null,'exclude','keep',null,null,'{}','Gym import batches: actor id only.'),
 ('gym_exports','private.gym_exports',null,'exclude','keep',null,null,'{}','Gym exports: actor id only.'),
 ('gym_export_downloads','private.gym_export_downloads',null,'exclude','keep',null,null,'{}','Gym export download audit: actor id only.'),
 ('gym_erasure_requests','private.gym_erasure_requests',null,'exclude','keep',null,null,'{}','Gym erasure request log: actor id only.');

-- Relations that refer to an account and are not in the registry: a foreign key to profiles, auth.users or actors; a
-- column named owner_id, user_id, linked_user_id or actor_id or ending in _by; or a foreign key to a registered personal
-- relation. Tables only (views read their tables). Also every registry row whose relation or owner column is gone. Empty
-- when the registry is complete.
create function private.personal_entity_gaps() returns table(relation text,why text) language sql stable security definer set search_path='' as $$
 with tables as (
  select c.oid,n.nspname||'.'||c.relname as rel from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ('public','private')
 ),personal as (
  select to_regclass(e.relation) as oid from private.personal_entities e where e.owner_column is not null and e.erase in ('purge','profile','auth')
 ),found as (
  select t.rel,'references '||k.confrelid::regclass::text as why from tables t join pg_constraint k on k.conrelid=t.oid and k.contype='f'
   where k.confrelid in ('public.profiles'::regclass,'auth.users'::regclass,'private.actors'::regclass)
  union all
  select t.rel,'column '||a.attname from tables t join pg_attribute a on a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
   where a.attname ~ '^(owner_id|user_id|linked_user_id|actor_id)$' or a.attname ~ '_by$'
  union all
  select t.rel,'references personal '||k.confrelid::regclass::text from tables t join pg_constraint k on k.conrelid=t.oid and k.contype='f'
   where k.confrelid in (select oid from personal)
 )
 select x.rel,x.why from (
  select f.rel,string_agg(distinct f.why,'; ') as why from found f
  where f.rel not in (select e.relation from private.personal_entities e) and f.rel<>'public.profiles'
  group by f.rel
  union all
  -- A registered relation or owner column that no longer exists (a rename would otherwise break every export silently).
  select e.relation,case when to_regclass(e.relation) is null then 'registered relation is missing'
   else 'registered owner column '||e.owner_column||' is missing' end
  from private.personal_entities e
  where to_regclass(e.relation) is null
   or (e.owner_column is not null and not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(e.relation)
    and a.attname=e.owner_column and a.attnum>0 and not a.attisdropped))
 ) x order by x.rel
$$;
revoke all on function private.personal_entity_gaps() from public,anon,authenticated;
grant execute on function private.personal_entity_gaps() to service_role;

-- 2. Bundles and their download audit.
create table private.account_exports (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null unique references private.jobs(id),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 schema_version integer not null default 1,
 manifest jsonb not null,
 files jsonb not null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 check(expires_at=created_at+interval '48 hours')
);
create index account_exports_owner on private.account_exports(owner_id,created_at desc);
alter table private.account_exports enable row level security;
revoke all on private.account_exports from public,anon,authenticated;
create table private.account_export_downloads (
 id uuid primary key default gen_random_uuid(),
 export_id uuid not null,
 owner_id uuid not null references private.actors(id) on delete restrict,
 file text not null,
 created_at timestamptz not null default now()
);
alter table private.account_export_downloads enable row level security;
revoke all on private.account_export_downloads from public,anon,authenticated;

-- 3. The build. Rows are read with dynamic SQL from registry names only (never caller input).
create function private.entity_rows(p_entity private.personal_entities,p_owner uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare out jsonb;sel text;
begin
 sel:=case when p_entity.columns is null then format('to_jsonb(x)-%L::text[]',p_entity.omit_columns)
  else format('jsonb_build_object(%s)',(select string_agg(format('%L,x.%I',c,c),',' order by o) from unnest(p_entity.columns) with ordinality u(c,o))) end;
 execute format('select coalesce(jsonb_agg(%s order by to_jsonb(x)::text),''[]''::jsonb) from %s x where x.%I=$1',sel,p_entity.relation::regclass,p_entity.owner_column)
  using p_owner into out;
 return out;
end $$;
revoke all on function private.entity_rows(private.personal_entities,uuid) from public,anon,authenticated;

create function private.account_export_build(p_owner uuid,p_requested_at timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.personal_entities;data jsonb;files jsonb:='{}'::jsonb;listed jsonb:='[]'::jsonb;excluded jsonb:='[]'::jsonb;prof public.profiles;body text;
begin
 select * into prof from public.profiles where id=p_owner;
 for e in select * from private.personal_entities order by entity loop
  if e.disposition='export' then
   data:=private.entity_rows(e,p_owner);
   body:=data::text;
   files:=files||jsonb_build_object(e.entity||'.json',data);
   listed:=listed||jsonb_build_array(jsonb_build_object('entity',e.entity,'file',e.entity||'.json','rows',jsonb_array_length(data),
    'sha256',encode(sha256(convert_to(body,'UTF8')),'hex'),'description',e.reason));
  else
   excluded:=excluded||jsonb_build_array(jsonb_build_object('entity',e.entity,'reason',e.reason));
  end if;
 end loop;
 return jsonb_build_object('files',files,'manifest',jsonb_build_object(
  'schemaVersion',1,'format','json','encoding','UTF-8','accountId',p_owner,'generatedAt',now(),'requestedAt',p_requested_at,
  'dueBy',p_requested_at+interval '24 hours','expiresAt',now()+interval '48 hours',
  'timezone',prof.timezone,'locale',prof.locale,
  'units',jsonb_build_object('stored',jsonb_build_object('mass','kg','length','cm','distance','m','duration','s','energy','kcal'),
   'display',jsonb_build_object('weight',prof.weight_unit,'length',prof.length_unit)),
  'timestamps','ISO 8601 with offset; local_date fields are the member''s calendar date in the time zone stored on the row.',
  'entities',listed,'excluded',excluded,
  'assets',coalesce((select jsonb_agg(jsonb_build_object('assetId',a.id,'purpose',a.purpose,'variant',a.variant,'contentType',a.content_type,'bytes',a.bytes,'createdAt',a.created_at) order by a.created_at,a.id)
    from public.assets a where a.owner_id=p_owner and a.status='active'),'[]'::jsonb),
  'assetDownload','Each listed photo downloads through personal-image-url-v1 with action "download" while you are signed in.',
  'notes',jsonb_build_array('Archived and deleted-but-kept records are included.','Another member''s data and gym staff-only notes are never included.',
   'Gym-owned records (dues, receipts, attendance) belong to the gym and are not part of this export.','This export does not delete anything.')));
end $$;
revoke all on function private.account_export_build(uuid,timestamptz) from public,anon,authenticated;

-- 4. Member side.
-- Operation IDs that a request answered with an export already queued or running (the job keeps the ID that created it),
-- so a replay of either ID returns the same job (003 4.6).
create table private.account_job_operations (
 operation_id uuid primary key,
 job_id uuid not null references private.jobs(id),
 user_id uuid not null references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table private.account_job_operations enable row level security;
revoke all on private.account_job_operations from public,anon,authenticated;
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('account_job_operations','private.account_job_operations','user_id','exclude','purge',5,null,'{}','Operation keys of repeated export requests: ids and time only.');

create function private.account_job_view(j private.jobs) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('jobId',j.id,'kind',j.kind,'status',j.status,'requestedAt',j.created_at,'dueBy',j.deadline,'updatedAt',j.updated_at,
  'exportId',(select x.id from private.account_exports x where x.job_id=j.id),
  'expiresAt',(select x.expires_at from private.account_exports x where x.job_id=j.id))
$$;
revoke all on function private.account_job_view(private.jobs) from public,anon,authenticated;

create function private.account_export_request(p_operation_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();j private.jobs;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 if p_operation_id is null then raise exception 'An operation ID is required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('account.export:'||uid::text,0));
 select * into j from private.jobs where operation_id=p_operation_id;
 if found then
  if j.user_id is distinct from uid or j.kind<>'account.export' then raise exception 'Operation ID already used' using errcode='PT409'; end if;
  return private.account_job_view(j);
 end if;
 select j2.* into j from private.account_job_operations o join private.jobs j2 on j2.id=o.job_id where o.operation_id=p_operation_id;
 if found then
  if j.user_id is distinct from uid or j.kind<>'account.export' then raise exception 'Operation ID already used' using errcode='PT409'; end if;
  return private.account_job_view(j);
 end if;
 -- One active export per account: a second request while one is queued or running returns it, and keeps its ID.
 select * into j from private.jobs where kind='account.export' and user_id=uid and status in ('queued','running');
 if found then
  insert into private.account_job_operations(operation_id,job_id,user_id) values(p_operation_id,j.id,uid);
  return private.account_job_view(j);
 end if;
 insert into private.jobs(kind,scope,user_id,requested_by,operation_id,dedupe_key,deadline,max_attempts)
  values('account.export','user',uid,uid,p_operation_id,'account.export:'||uid::text,now()+interval '24 hours',5) returning * into j;
 return private.account_job_view(j);
end $$;

create function private.account_exports_list() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(private.account_job_view(j) order by j.created_at desc) from (
  select * from private.jobs where kind='account.export' and user_id=uid order by created_at desc limit 20) j),'[]'::jsonb);
end $$;

create function private.account_export_get(p_export uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();x private.account_exports;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select * into x from private.account_exports where id=p_export and owner_id=uid;
 if not found then raise exception 'Export not found' using errcode='PT404'; end if;
 return jsonb_build_object('exportId',x.id,'status',case when x.expires_at<=now() then 'expired' else 'ready' end,'createdAt',x.created_at,
  'expiresAt',x.expires_at,'manifest',x.manifest,'files',(select jsonb_agg(k order by k) from jsonb_object_keys(x.files) k));
end $$;

-- One file of a bundle, for 48 hours after it was built. Every download is audited.
create function private.account_export_file(p_export uuid,p_file text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();x private.account_exports;content jsonb;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select * into x from private.account_exports where id=p_export and owner_id=uid;
 if not found then raise exception 'Export not found' using errcode='PT404'; end if;
 if x.expires_at<=now() then raise exception 'This export has expired; request a new one' using errcode='PT410'; end if;
 if p_file='manifest.json' then content:=x.manifest; else content:=x.files->p_file; end if;
 if content is null then raise exception 'File not found in this export' using errcode='PT404'; end if;
 insert into private.account_export_downloads(export_id,owner_id,file) values(x.id,uid,p_file);
 return jsonb_build_object('name',p_file,'contentType','application/json; charset=utf-8','content',content,
  'sha256',encode(sha256(convert_to(content::text,'UTF8')),'hex'),'expiresAt',x.expires_at);
end $$;
revoke all on function private.account_export_request(uuid),private.account_exports_list(),private.account_export_get(uuid),private.account_export_file(uuid,text) from public,anon;
grant execute on function private.account_export_request(uuid),private.account_exports_list(),private.account_export_get(uuid),private.account_export_file(uuid,text) to authenticated;
create function public.account_export_request_v1(p_operation_id uuid) returns jsonb language sql security invoker set search_path='' as $$select private.account_export_request(p_operation_id)$$;
create function public.account_exports_v1() returns jsonb language sql security invoker set search_path='' as $$select private.account_exports_list()$$;
create function public.account_export_get_v1(p_export uuid) returns jsonb language sql security invoker set search_path='' as $$select private.account_export_get(p_export)$$;
create function public.account_export_file_v1(p_export uuid,p_file text) returns jsonb language sql security invoker set search_path='' as $$select private.account_export_file(p_export,p_file)$$;
revoke all on function public.account_export_request_v1(uuid),public.account_exports_v1(),public.account_export_get_v1(uuid),public.account_export_file_v1(uuid,text) from public,anon;
grant execute on function public.account_export_request_v1(uuid),public.account_exports_v1(),public.account_export_get_v1(uuid),public.account_export_file_v1(uuid,text) to authenticated;

-- 5. Worker side (service role). The account worker claims only account.* kinds, so it never leases a gym job, and the
-- gym claim (private.job_claim, recreated below) never leases, fails or expires an account job.
create function private.account_job_claim(p_worker text,p_kinds text[],p_limit integer,p_lease_seconds integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;claimed jsonb:='[]'::jsonb;
begin
 if p_worker is null or length(p_worker) not between 1 and 100 or p_limit is null or p_limit not between 1 and 50 or p_lease_seconds is null or p_lease_seconds not between 5 and 3600
   or p_kinds is null or cardinality(p_kinds)=0 or exists(select 1 from unnest(p_kinds) k where k not in ('account.export','account.erase')) then
  raise exception 'Invalid claim' using errcode='22023';
 end if;
 -- An expired bundle keeps its manifest (counts, checksums) for the download audit; its files are dropped.
 update private.account_exports set files='{}'::jsonb where expires_at<=now() and files<>'{}'::jsonb;
 for j in select * from private.jobs where status='running' and kind=any(p_kinds) and lease_expires_at<=now() order by lease_expires_at,id for update skip locked loop
  insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code) values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'lease_expired','LEASE_EXPIRED') on conflict do nothing;
  -- An erasure never ends failed: it is retried until it completes (PRD 22.3); each failure alerts.
  update private.jobs set status=case when attempts>=max_attempts and kind<>'account.erase' then 'failed' else 'queued' end,lease_owner=null,lease_expires_at=null,last_error_code='LEASE_EXPIRED',run_after=now(),revision=revision+1,updated_at=now() where id=j.id;
 end loop;
 for j in select * from private.jobs where status='queued' and kind=any(p_kinds) and run_after<=now() order by run_after,created_at,id for update skip locked limit p_limit loop
  update private.jobs set status='running',attempts=attempts+1,attempt_started_at=now(),lease_owner=p_worker,lease_expires_at=now()+make_interval(secs=>p_lease_seconds),last_error_code=null,revision=revision+1,updated_at=now() where id=j.id returning * into j;
  claimed:=claimed||jsonb_build_array(jsonb_build_object('id',j.id,'kind',j.kind,'userId',j.user_id,'attempt',j.attempts,'leaseExpiresAt',j.lease_expires_at));
 end loop;
 return claimed;
end $$;

-- The gym claim from G16 (supabase/migrations/20261210090100_g16_gym_jobs.sql), unchanged except that it never touches an
-- account.* job: account jobs are leased, expired and failed only by account_job_claim and the account definers.
create or replace function private.job_claim(p_worker text,p_limit integer default 1,p_lease_seconds integer default 60) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;claimed jsonb:='[]'::jsonb;role text;
begin
 if p_worker is null or length(p_worker) not between 1 and 100 or p_limit is null or p_limit not between 1 and 50 or p_lease_seconds is null or p_lease_seconds not between 5 and 3600 then raise exception 'Invalid claim' using errcode='22023'; end if;
 for j in select * from private.jobs where status='running' and lease_expires_at<=now() and kind not like 'account.%' order by lease_expires_at,id for update skip locked loop
  insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code) values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'lease_expired','LEASE_EXPIRED') on conflict do nothing;
  update private.jobs set status=case when attempts>=max_attempts or (deadline is not null and deadline<=now()) then 'failed' else 'queued' end,lease_owner=null,lease_expires_at=null,last_error_code='LEASE_EXPIRED',run_after=now(),revision=revision+1,updated_at=now() where id=j.id;
 end loop;
 update private.jobs set status='failed',last_error_code='DEADLINE_PASSED',revision=revision+1,updated_at=now() where status='queued' and deadline is not null and deadline<=now() and kind not like 'account.%';
 for j in select * from private.jobs where status='queued' and run_after<=now() and kind not like 'account.%' order by run_after,created_at,id for update skip locked limit p_limit loop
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

create function private.account_lease(p_job uuid,p_worker text,p_kind text) returns private.jobs language plpgsql security definer set search_path='' as $$
declare j private.jobs;
begin
 select * into j from private.jobs where id=p_job for update;
 if not found or j.kind<>p_kind then raise exception 'Job not found' using errcode='PT404'; end if;
 if j.status<>'running' or j.lease_owner is distinct from p_worker or j.lease_expires_at<=now() then raise exception 'The job lease is not held' using errcode='PT409'; end if;
 return j;
end $$;
revoke all on function private.account_lease(uuid,text,text) from public,anon,authenticated;

-- Builds and stores the bundle, writes the inbox notice and completes the job. A member who has asked for deletion since
-- gets no bundle: the job is cancelled.
create function private.account_export_run(p_job uuid,p_worker text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;built jsonb;xid uuid;
begin
 j:=private.account_lease(p_job,p_worker,'account.export');
 if not exists(select 1 from public.profiles p where p.id=j.user_id and p.status='active') then
  insert into private.job_attempts(job_id,attempt,lease_owner,started_at,outcome,error_code) values(j.id,j.attempts,j.lease_owner,j.attempt_started_at,'failed','ACCOUNT_UNAVAILABLE');
  update private.jobs set status='cancelled',lease_owner=null,lease_expires_at=null,last_error_code='ACCOUNT_UNAVAILABLE',revision=revision+1,updated_at=now() where id=j.id;
  return jsonb_build_object('jobId',j.id,'status','cancelled');
 end if;
 built:=private.account_export_build(j.user_id,j.created_at);
 update private.account_exports set files='{}'::jsonb where owner_id=j.user_id and files<>'{}'::jsonb;
 insert into private.account_exports(job_id,owner_id,manifest,files,created_at,expires_at) values(j.id,j.user_id,built->'manifest',built->'files',now(),now()+interval '48 hours') returning id into xid;
 perform private.notify(j.user_id,'export_ready','account/export/'||xid::text,jsonb_build_object('expiresAt',now()+interval '48 hours'),'export:'||xid::text);
 perform private.job_complete(j.id,p_worker,jsonb_build_object('exportId',xid));
 return jsonb_build_object('jobId',j.id,'status','succeeded','exportId',xid);
end $$;

-- A failed attempt retries (5 attempts by default, never past the 24-hour deadline); the last one tells the member.
create function private.account_job_failed(p_job uuid,p_worker text,p_error_code text,p_retry_seconds integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.jobs;
begin
 select * into j from private.jobs where id=p_job;
 if not found or j.kind not like 'account.%' then raise exception 'Job not found' using errcode='PT404'; end if;
 perform private.job_fail(p_job,p_worker,p_error_code,p_retry_seconds,false);
 select * into j from private.jobs where id=p_job;
 if j.kind='account.export' and j.status='failed' then
  perform private.notify(j.user_id,'export_failed','account/exports','{}'::jsonb,'export-failed:'||j.id::text);
 end if;
 return private.account_job_view(j);
end $$;
revoke all on function private.account_job_claim(text,text[],integer,integer),private.account_export_run(uuid,text),private.account_job_failed(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function private.account_job_claim(text,text[],integer,integer),private.account_export_run(uuid,text),private.account_job_failed(uuid,text,text,integer) to service_role;
create function public.account_job_claim_v1(p_worker text,p_kinds text[],p_limit integer default 1,p_lease_seconds integer default 300) returns jsonb language sql security invoker set search_path='' as $$select private.account_job_claim(p_worker,p_kinds,p_limit,p_lease_seconds)$$;
create function public.account_export_run_v1(p_job uuid,p_worker text) returns jsonb language sql security invoker set search_path='' as $$select private.account_export_run(p_job,p_worker)$$;
create function public.account_job_failed_v1(p_job uuid,p_worker text,p_error_code text,p_retry_seconds integer default 60) returns jsonb language sql security invoker set search_path='' as $$select private.account_job_failed(p_job,p_worker,p_error_code,p_retry_seconds)$$;
create function public.personal_entity_gaps_v1() returns table(relation text,why text) language sql security invoker set search_path='' as $$select * from private.personal_entity_gaps()$$;
revoke all on function public.account_job_claim_v1(text,text[],integer,integer),public.account_export_run_v1(uuid,text),public.account_job_failed_v1(uuid,text,text,integer),public.personal_entity_gaps_v1() from public,anon,authenticated;
grant execute on function public.account_job_claim_v1(text,text[],integer,integer),public.account_export_run_v1(uuid,text),public.account_job_failed_v1(uuid,text,text,integer),public.personal_entity_gaps_v1() to service_role;
