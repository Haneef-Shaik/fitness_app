-- G19.api part 1: visit evidence, the one counting visit per day, eligibility kept as numbered versions, signed posters (PRD 15.1, 17,
-- 20.1.1; AC08, AC24, AC37, AC39). gym_visits keeps exactly its columns, so the member card (which lists those columns) is unchanged:
-- everything new lives in private tables that no signed-in role can read. The commands and the read routes are the next migration.
--
-- Privacy decisions (H1): no new table holds staff-typed free text. The only text a person supplies is `device_id` and
-- `external_event_id` (from a staff-uploaded device file, pattern-checked) in gym_visit_meta, which is staff-only (no member route reads
-- it). Eligibility reasons are a fixed vocabulary of codes. Raw coordinates are never accepted: only a band (inside, outside, unknown).

-- 1. The two enums grow: a poster scan with the right band is `self_verified`, a device file is `device`.
alter table public.gym_visits drop constraint gym_visits_source_check,
 add constraint gym_visits_source_check check(source in ('staff','self','device'));
alter table public.gym_visits drop constraint gym_visits_verification_check,
 add constraint gym_visits_verification_check check(verification in ('staff_verified','self_verified','unverified','needs_review'));

-- 2. Append-only guards. A row leaves only with its gym a year after the gym closed (the same rule as the link events).
create function private.guard_g19_append_only() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- By the time the gym's own delete cascades here the gym row is already gone, so "no gym row" is the cascade of a purge that was allowed.
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') or not exists(select 1 from public.gyms g where g.id=old.gym_id) then return old; end if;
 end if;
 raise exception '% rows are append-only',tg_table_name using errcode='42501';
end $$;
revoke all on function private.guard_g19_append_only() from public,anon,authenticated;

-- 3. Archive history, so "archived at occurrence" is a fact and not today's flag.
create table private.gym_member_state_events (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 kind text not null check(kind in ('archived','unarchived')),
 created_at timestamptz not null default now()
);
create index gym_member_state_events_member on private.gym_member_state_events(member_id,created_at desc);
alter table private.gym_member_state_events enable row level security;
revoke all on private.gym_member_state_events from public,anon,authenticated;
create trigger gym_member_state_events_append_only before update or delete on private.gym_member_state_events for each row execute function private.guard_g19_append_only();
create trigger gym_member_state_events_no_truncate before truncate on private.gym_member_state_events for each statement execute function private.guard_g19_append_only();
create function private.gym_member_state_log() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.gym_member_state_events(gym_id,member_id,kind) values(new.gym_id,new.id,case when new.archived then 'archived' else 'unarchived' end);
 return new;
end $$;
revoke all on function private.gym_member_state_log() from public,anon,authenticated;
create trigger gym_members_state_log after update of archived on public.gym_members for each row when (old.archived is distinct from new.archived) execute function private.gym_member_state_log();

-- 4. Posters. The secret is created inside the database and never leaves it; the poster text is `FLP1.<gym>.<version>.<MAC>` with a 128-bit
-- HMAC over the gym and version, so it names no member and tampering with either part fails the check. Rotation adds a version; a revoked
-- version is refused at sync even if it was valid when it was scanned.
create table private.gym_poster_keys (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 version integer not null check(version>=1),
 secret bytea not null check(octet_length(secret)=32),
 issued_by uuid not null references private.actors(id) on delete restrict,
 issued_at timestamptz not null default now(),
 revoked_by uuid references private.actors(id) on delete restrict,
 revoked_at timestamptz,
 primary key(gym_id,version),
 check((revoked_at is null)=(revoked_by is null))
);
alter table private.gym_poster_keys enable row level security;
revoke all on private.gym_poster_keys from public,anon,authenticated;
create function private.guard_gym_poster_keys() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') or not exists(select 1 from public.gyms g where g.id=old.gym_id) then return old; end if;
  raise exception 'Poster keys are not deleted' using errcode='42501';
 end if;
 if old.revoked_at is not null or new.revoked_at is null or new.secret<>old.secret or new.version<>old.version or new.gym_id<>old.gym_id or new.issued_at<>old.issued_at or new.issued_by<>old.issued_by then
  raise exception 'A poster key only changes by being revoked, once' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.guard_gym_poster_keys() from public,anon,authenticated;
create trigger gym_poster_keys_guard before update or delete on private.gym_poster_keys for each row execute function private.guard_gym_poster_keys();
create trigger gym_poster_keys_no_truncate before truncate on private.gym_poster_keys for each statement execute function private.guard_g19_append_only();
create function private.poster_mac(p_secret bytea,p_gym uuid,p_version integer) returns text language sql immutable set search_path='' as $$
 select substr(encode(extensions.hmac(convert_to('FLP1.'||p_gym::text||'.'||p_version::text,'UTF8'),p_secret,'sha256'),'hex'),1,32)
$$;
revoke all on function private.poster_mac(bytea,uuid,integer) from public,anon,authenticated;
create function private.poster_text(p_gym uuid,p_version integer) returns text language sql stable security definer set search_path='' as $$
 select 'FLP1.'||k.gym_id::text||'.'||k.version::text||'.'||private.poster_mac(k.secret,k.gym_id,k.version) from private.gym_poster_keys k where k.gym_id=p_gym and k.version=p_version
$$;
revoke all on function private.poster_text(uuid,integer) from public,anon,authenticated;
-- 'ok' (with the version), 'invalid' (not ours, tampered, another gym) or 'revoked'. Checked in this order, so a revoked version with a
-- wrong MAC is 'invalid'.
create function private.poster_check(p_gym uuid,p_text text,out status text,out version integer) language plpgsql stable security definer set search_path='' as $$
declare m text[];k private.gym_poster_keys;
begin
 status:='invalid';version:=null;
 m:=regexp_match(coalesce(p_text,''),'^FLP1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([1-9][0-9]{0,5})\.([0-9a-f]{32})$');
 if m is null or m[1]::uuid<>p_gym then return; end if;
 select * into k from private.gym_poster_keys x where x.gym_id=p_gym and x.version=m[2]::integer;
 if not found or private.poster_mac(k.secret,k.gym_id,k.version)<>m[3] then return; end if;
 version:=k.version;
 status:=case when k.revoked_at is null then 'ok' else 'revoked' end;
end $$;
revoke all on function private.poster_check(uuid,text) from public,anon,authenticated;

-- 5. Raw coordinates never enter: a key that looks like a position, or a text that holds a coordinate pair, is refused before anything else.
create function private.assert_no_raw_location(p jsonb,p_depth integer default 0) returns void language plpgsql immutable set search_path='' as $$
declare k text;v jsonb;
begin
 if p_depth>12 then raise exception 'Request is too deeply nested' using errcode='PT422',hint='too_deep'; end if;
 if jsonb_typeof(p)='object' then
  for k,v in select * from jsonb_each(p) loop
   if k ~* '^(lat|lng|lon|long|latitude|longitude|coords?|coordinates?|location|geo|geolocation|geopoint|position|gps|altitude)$' or k ~* '(latitude|longitude|geoloc)' then
    raise exception 'Raw location is not accepted' using errcode='PT422',hint='raw_location_refused';
   end if;
   perform private.assert_no_raw_location(v,p_depth+1);
  end loop;
 elsif jsonb_typeof(p)='array' then
  for v in select * from jsonb_array_elements(p) loop perform private.assert_no_raw_location(v,p_depth+1); end loop;
 elsif jsonb_typeof(p)='string' and (p#>>'{}') ~ '(^|[^0-9.])-?[0-9]{1,3}\.[0-9]{4,}\s*[,;/ ]\s*-?[0-9]{1,3}\.[0-9]{4,}' then
  raise exception 'Raw location is not accepted' using errcode='PT422',hint='raw_location_refused';
 end if;
end $$;
revoke all on function private.assert_no_raw_location(jsonb,integer) from public,anon,authenticated;

-- 6. Visit evidence, one row per event beside gym_visits, and the one counting visit per member and local date.
create table private.gym_visit_meta (
 visit_id uuid primary key references public.gym_visits(id) on delete cascade,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 local_date date not null,
 mutation_key uuid not null,
 base_class text not null check(base_class in ('staff_verified','self_verified','unverified')),
 location_band text check(location_band in ('inside','outside','unknown')),
 poster_version integer check(poster_version>=1),
 device_id text check(device_id ~ '^[A-Za-z0-9._-]{1,60}$'),
 external_event_id text check(external_event_id ~ '^[A-Za-z0-9._:-]{1,100}$'),
 skew_review text check(skew_review in ('late_sync','clock_skew')),
 review text check(review in ('accepted','rejected')),
 reviewed_by uuid references private.actors(id) on delete restrict,
 reviewed_at timestamptz,
 reconciled_original_op uuid,
 reconciled_original_actor uuid references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 check((device_id is null)=(external_event_id is null)),
 check(review is null or (reviewed_by is not null and reviewed_at is not null)),
 check(review is distinct from 'accepted' or skew_review is not null)
);
create unique index gym_visit_meta_device_event on private.gym_visit_meta(gym_id,device_id,external_event_id) where device_id is not null;
create index gym_visit_meta_member_day on private.gym_visit_meta(gym_id,member_id,local_date);
create index gym_visit_meta_mutation on private.gym_visit_meta(gym_id,mutation_key);
alter table private.gym_visit_meta enable row level security;
revoke all on private.gym_visit_meta from public,anon,authenticated;

create table private.gym_visit_days (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 local_date date not null,
 visit_id uuid not null unique references public.gym_visits(id) on delete cascade,
 primary key(gym_id,member_id,local_date)
);
alter table private.gym_visit_days enable row level security;
revoke all on private.gym_visit_days from public,anon,authenticated;

create table private.gym_visit_eligibility (
 visit_id uuid not null references public.gym_visits(id) on delete cascade,
 version integer not null check(version>=1),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 eligible boolean not null,
 reasons text[] not null,
 evidence jsonb not null check(jsonb_typeof(evidence)='object'),
 cause text not null check(cause in ('occurrence','backdated_freeze','backdated_cancellation','age_correction','membership_correction','link_correction','review_accepted','review_rejected')),
 operation_id uuid,
 created_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 primary key(visit_id,version),
 check(eligible=(cardinality(reasons)=0)),
 check(reasons <@ array['not_adult','not_linked','archived','no_active_membership','frozen','unverified','time_review','rejected']::text[])
);
alter table private.gym_visit_eligibility enable row level security;
revoke all on private.gym_visit_eligibility from public,anon,authenticated;
create trigger gym_visit_eligibility_append_only before update or delete on private.gym_visit_eligibility for each row execute function private.guard_g19_append_only();
create trigger gym_visit_eligibility_no_truncate before truncate on private.gym_visit_eligibility for each statement execute function private.guard_g19_append_only();

create table private.gym_visit_reconciliations (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 original_operation_id uuid not null,
 decision text not null check(decision in ('accept','reject')),
 visit_id uuid,
 original_actor_id uuid not null references private.actors(id) on delete restrict,
 occurred_at timestamptz not null,
 reconciled_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 primary key(gym_id,original_operation_id),
 check((decision='accept')=(visit_id is not null))
);
alter table private.gym_visit_reconciliations enable row level security;
revoke all on private.gym_visit_reconciliations from public,anon,authenticated;
create trigger gym_visit_reconciliations_append_only before update or delete on private.gym_visit_reconciliations for each row execute function private.guard_g19_append_only();
create trigger gym_visit_reconciliations_no_truncate before truncate on private.gym_visit_reconciliations for each statement execute function private.guard_g19_append_only();

-- Registered for export and erasure (MB-7): gym operational records held by actor key; no name, number, birth date or health field.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('gym_poster_keys','private.gym_poster_keys',null,'exclude','keep',null,null,'{}','Gym poster signing keys: the gym, a version and a random secret; no member data. Kept with the gym record.'),
 ('gym_visit_meta','private.gym_visit_meta',null,'exclude','keep',null,null,'{}','Gym visit evidence: source, location band (never coordinates), poster version, device and event ids from a staff-uploaded file, review state and actor keys. Kept with the gym record.'),
 ('gym_visit_days','private.gym_visit_days',null,'exclude','keep',null,null,'{}','The counting visit of each member and gym-local date: ids only.'),
 ('gym_visit_eligibility','private.gym_visit_eligibility',null,'exclude','keep',null,null,'{}','Numbered participation-eligibility versions of a visit: fixed reason codes and yes-or-no evidence flags, actor keys; no name, number or birth date.'),
 ('gym_visit_reconciliations','private.gym_visit_reconciliations',null,'exclude','keep',null,null,'{}','Owner reconciliations of queued staff visits: the original operation id, original actor key, original time and the decision.'),
 ('gym_member_state_events','private.gym_member_state_events',null,'exclude','keep',null,null,'{}','Archive and unarchive times of a register row: ids and times only.');

-- 7. The decision. Pure: the same file (packages/domain/fixtures/visit-eligibility.v1.json) runs through this and the TypeScript reference.
create function private.visit_eligibility_decision(p_adult boolean,p_linked boolean,p_archived boolean,p_membership boolean,p_frozen boolean,p_class text,p_time_review boolean,p_rejected boolean) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('eligible',cardinality(r)=0,'reasons',to_jsonb(r)) from (select array_remove(array[
  case when not coalesce(p_adult,false) then 'not_adult' end,
  case when not coalesce(p_linked,false) then 'not_linked' end,
  case when coalesce(p_archived,false) then 'archived' end,
  case when not coalesce(p_membership,false) then 'no_active_membership' end,
  case when coalesce(p_frozen,false) then 'frozen' end,
  case when p_class is distinct from 'staff_verified' and p_class is distinct from 'self_verified' then 'unverified' end,
  case when coalesce(p_time_review,false) then 'time_review' end,
  case when coalesce(p_rejected,false) then 'rejected' end],null) r) x
$$;
revoke all on function private.visit_eligibility_decision(boolean,boolean,boolean,boolean,boolean,text,boolean,boolean) from public,anon,authenticated;

-- Evidence at one occurrence: adult, linked and archived then (from the link and archive histories; a row with no history falls back to
-- its current flag), the term and freeze covering that gym-local date. It stores flags and ids only, never a date of birth.
create function private.visit_evidence(p_gym uuid,p_member uuid,p_date date,p_occurred timestamptz,p_class text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m public.gym_members;linked boolean;archived boolean;last_link text;last_state text;mem public.gym_memberships;frozen boolean;
begin
 select * into m from public.gym_members where id=p_member and gym_id=p_gym;
 select e.kind into last_link from private.gym_link_events e where e.gym_id=p_gym and e.member_id=p_member and e.kind in ('invite_claimed','unlinked') and e.created_at<=p_occurred order by e.created_at desc,e.id desc limit 1;
 if last_link is null and not exists(select 1 from private.gym_link_events e where e.gym_id=p_gym and e.member_id=p_member and e.kind in ('invite_claimed','unlinked')) then linked:=m.linked_user_id is not null;
 else linked:=coalesce(last_link='invite_claimed',false); end if;
 select e.kind into last_state from private.gym_member_state_events e where e.gym_id=p_gym and e.member_id=p_member and e.created_at<=p_occurred order by e.created_at desc,e.id desc limit 1;
 if last_state is null and not exists(select 1 from private.gym_member_state_events e where e.gym_id=p_gym and e.member_id=p_member) then archived:=m.archived;
 else archived:=coalesce(last_state='archived',false); end if;
 select * into mem from public.gym_memberships x where x.gym_id=p_gym and x.member_id=p_member and p_date>=x.starts_on and p_date<x.ends_on and (x.cancelled_on is null or p_date<x.cancelled_on) order by x.starts_on desc limit 1;
 frozen:=exists(select 1 from public.gym_freezes f where f.gym_id=p_gym and f.member_id=p_member and f.status='approved' and p_date>=f.starts_on and p_date<least(f.ends_on,coalesce(f.ended_early_on,f.ends_on)));
 return jsonb_build_object('adult',m.age_status='adult','linked',linked,'archived',archived,'membership',mem.id is not null,'membershipId',mem.id,'membershipRevision',mem.revision,'frozen',frozen,'verificationClass',p_class);
end $$;
revoke all on function private.visit_evidence(uuid,uuid,date,timestamptz,text) from public,anon,authenticated;

-- The rank of an event for its day: rejected evidence is out (-1), an unresolved time review is the lowest (0), then unverified, self and staff.
create function private.gym_visit_rank(p_verification text,p_class text,p_review text) returns integer language sql immutable set search_path='' as $$
 select case when p_review='rejected' then -1 when p_verification='needs_review' and p_review is null then 0
  when p_class='staff_verified' then 3 when p_class='self_verified' then 2 else 1 end
$$;
revoke all on function private.gym_visit_rank(text,text,text) from public,anon,authenticated;

-- Points the day at its best event: highest evidence first, then the earliest occurrence, then the first received, then the id. No event left means no counting visit.
create function private.gym_visit_day_settle(p_gym uuid,p_member uuid,p_date date) returns uuid language plpgsql security definer set search_path='' as $$
declare best uuid;
begin
 select v.id into best from public.gym_visits v join private.gym_visit_meta m on m.visit_id=v.id
  where v.gym_id=p_gym and v.member_id=p_member and v.local_date=p_date and private.gym_visit_rank(v.verification,m.base_class,m.review)>=0
  order by private.gym_visit_rank(v.verification,m.base_class,m.review) desc,v.occurred_at,v.received_at,v.id limit 1;
 if best is null then delete from private.gym_visit_days where gym_id=p_gym and member_id=p_member and local_date=p_date;
 else insert into private.gym_visit_days(gym_id,member_id,local_date,visit_id) values(p_gym,p_member,p_date,best)
  on conflict(gym_id,member_id,local_date) do update set visit_id=excluded.visit_id;
 end if;
 return best;
end $$;
revoke all on function private.gym_visit_day_settle(uuid,uuid,date) from public,anon,authenticated;

-- A new eligibility version when the decision changed. Modes:
--   occurrence  first version, from the evidence at occurrence
--   explicit    a staff correction: everything is read again (it may raise or lower)
--   auto        a backdated freeze, cancellation or age correction: adult, term and freeze can only get worse, never better
--   review      the review state changed; the stored evidence is kept
-- Returns whether a version was appended.
create function private.visit_eligibility_append(p_visit uuid,p_mode text,p_cause text,p_op uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare v public.gym_visits;m private.gym_visit_meta;last_v private.gym_visit_eligibility;ev jsonb;fresh jsonb;dec jsonb;reasons text[];nextv integer;
 actor uuid:=coalesce(auth.uid(),'00000000-0000-4000-8000-00000000a001'::uuid);
begin
 select * into v from public.gym_visits where id=p_visit;
 select * into m from private.gym_visit_meta where visit_id=p_visit;
 select * into last_v from private.gym_visit_eligibility e where e.visit_id=p_visit order by e.version desc limit 1;
 if p_mode in ('occurrence','explicit') then ev:=private.visit_evidence(v.gym_id,v.member_id,v.local_date,v.occurred_at,m.base_class);
 elsif p_mode='review' then ev:=last_v.evidence;
 else
  fresh:=private.visit_evidence(v.gym_id,v.member_id,v.local_date,v.occurred_at,m.base_class);
  ev:=last_v.evidence||jsonb_build_object(
   'adult',(last_v.evidence->>'adult')::boolean and (fresh->>'adult')::boolean,
   'membership',(last_v.evidence->>'membership')::boolean and (fresh->>'membership')::boolean,
   'frozen',(last_v.evidence->>'frozen')::boolean or (fresh->>'frozen')::boolean);
 end if;
 dec:=private.visit_eligibility_decision((ev->>'adult')::boolean,(ev->>'linked')::boolean,(ev->>'archived')::boolean,(ev->>'membership')::boolean,(ev->>'frozen')::boolean,m.base_class,m.skew_review is not null and m.review is null,m.review='rejected');
 reasons:=array(select jsonb_array_elements_text(dec->'reasons'));
 if last_v.visit_id is not null and last_v.reasons=reasons then return false; end if;
 nextv:=coalesce(last_v.version,0)+1;
 insert into private.gym_visit_eligibility(visit_id,version,gym_id,eligible,reasons,evidence,cause,operation_id,created_by) values(p_visit,nextv,v.gym_id,cardinality(reasons)=0,reasons,ev,p_cause,p_op,actor);
 update public.gym_visits set eligible=cardinality(reasons)=0,reason=case when cardinality(reasons)=0 then 'Active adult membership' else 'Not eligible to rank: '||array_to_string(reasons,', ') end where id=p_visit;
 if p_mode in ('auto','explicit') then
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(v.gym_id,actor,coalesce(p_op,gen_random_uuid()),'visit.rebuilt',jsonb_build_object('visitId',p_visit,'memberId',v.member_id,'version',nextv,'cause',p_cause,'reasons',to_jsonb(reasons)));
 end if;
 return true;
end $$;
revoke all on function private.visit_eligibility_append(uuid,text,text,uuid) from public,anon,authenticated;

-- Re-reads the eligibility of one member's visits whose local date lies in [p_from, p_to].
create function private.visit_rebuild(p_gym uuid,p_member uuid,p_mode text,p_cause text,p_from date,p_to date,p_op uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r record;examined integer:=0;changed integer:=0;
begin
 for r in select v.id from public.gym_visits v where v.gym_id=p_gym and v.member_id=p_member and (p_from is null or v.local_date>=p_from) and (p_to is null or v.local_date<=p_to) order by v.occurred_at,v.id loop
  examined:=examined+1;
  if private.visit_eligibility_append(r.id,p_mode,p_cause,p_op) then changed:=changed+1; end if;
 end loop;
 return jsonb_build_object('memberId',p_member,'examined',examined,'changed',changed);
end $$;
revoke all on function private.visit_rebuild(uuid,uuid,text,text,date,date,uuid) from public,anon,authenticated;

-- 8. Backdated corrections rebuild only the history they cover, and only downwards. They never raise a visit (that is an explicit correction).
create function private.visit_trg_freeze() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.visit_rebuild(new.gym_id,new.member_id,'auto','backdated_freeze',new.starts_on,new.ends_on-1,null);
 return new;
end $$;
create function private.visit_trg_cancel() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.visit_rebuild(new.gym_id,new.member_id,'auto','backdated_cancellation',new.cancelled_on,new.ends_on,null);
 return new;
end $$;
create function private.visit_trg_age() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.visit_rebuild(new.gym_id,new.id,'auto','age_correction',null,null,null);
 return new;
end $$;
revoke all on function private.visit_trg_freeze(),private.visit_trg_cancel(),private.visit_trg_age() from public,anon,authenticated;
create trigger gym_freezes_visit_rebuild after insert or update on public.gym_freezes for each row when (new.status='approved') execute function private.visit_trg_freeze();
create trigger gym_memberships_visit_rebuild after update of cancelled_on on public.gym_memberships for each row when (new.cancelled_on is not null and new.cancelled_on is distinct from old.cancelled_on) execute function private.visit_trg_cancel();
create trigger gym_members_visit_rebuild after update of age_status on public.gym_members for each row when (new.age_status is distinct from old.age_status) execute function private.visit_trg_age();

-- 9. Visits recorded before this migration get evidence rows and a first version. The decision the old rules made at the time is kept as it
-- was (an eligible visit stays eligible, and gym_visits is not rewritten); only the evidence flags are filled in so a later correction has
-- something to compare with. An ineligible one gets the reasons the evidence now gives, or no_active_membership when nothing else explains it.
do $$declare r record;cls text;ev jsonb;dec jsonb;reasons text[];actor uuid:='00000000-0000-4000-8000-00000000a001';
begin
 for r in select v.* from public.gym_visits v order by v.occurred_at,v.id loop
  perform set_config('fitlog.gym_lifecycle',r.gym_id::text,true);
  cls:=case when r.verification='unverified' then 'unverified' when r.source='self' then 'self_verified' else 'staff_verified' end;
  insert into private.gym_visit_meta(visit_id,gym_id,member_id,local_date,mutation_key,base_class,skew_review) values(r.id,r.gym_id,r.member_id,r.local_date,r.id,cls,case when r.verification='needs_review' then 'late_sync' end);
  ev:=private.visit_evidence(r.gym_id,r.member_id,r.local_date,r.occurred_at,cls);
  if r.eligible then
   ev:=ev||jsonb_build_object('adult',true,'linked',true,'archived',false,'membership',true,'frozen',false);
   reasons:=array[]::text[];
  else
   dec:=private.visit_eligibility_decision((ev->>'adult')::boolean,(ev->>'linked')::boolean,(ev->>'archived')::boolean,(ev->>'membership')::boolean,(ev->>'frozen')::boolean,cls,r.verification='needs_review',false);
   reasons:=array(select jsonb_array_elements_text(dec->'reasons'));
   if cardinality(reasons)=0 then reasons:=array['no_active_membership'];ev:=ev||jsonb_build_object('membership',false); end if;
  end if;
  insert into private.gym_visit_eligibility(visit_id,version,gym_id,eligible,reasons,evidence,cause,created_by) values(r.id,1,r.gym_id,cardinality(reasons)=0,reasons,ev,'occurrence',actor);
  perform private.gym_visit_day_settle(r.gym_id,r.member_id,r.local_date);
 end loop;
 perform set_config('fitlog.gym_lifecycle','',true);
end $$;
