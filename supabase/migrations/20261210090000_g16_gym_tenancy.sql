-- G16.api part 1: gym tenancy, operational roles, permissions and audit (PRD 12.1, 16.1, 21.3, 22.1; architecture 003 3.3, 4.3, 6).
-- Gym staff have operational records only. Nothing here reads or writes a member's sessions, food, body entries, goals,
-- private photos or raw AI results, and no role, flag or consent changes that. Another gym's ID answers 404.

-- 1. A revoked session's unexpired access token no longer reads the member's own gym rows (MB-1's finding): the self branches
-- of the four read policies now require an active account and a live session, like the staff branches already do.
drop policy gym_read on public.gyms;
create policy gym_read on public.gyms for select to authenticated using (
 private.gym_role(id) is not null
 or ((select private.member_active()) and exists(select 1 from public.gym_members gm where gm.gym_id=gyms.id and gm.linked_user_id=(select auth.uid()))));
drop policy role_read on public.gym_roles;
create policy role_read on public.gym_roles for select to authenticated using (
 (user_id=(select auth.uid()) and (select private.member_active())) or private.gym_role(gym_id)='owner');
drop policy register_read on public.gym_members;
create policy register_read on public.gym_members for select to authenticated using (
 private.gym_role(gym_id) is not null or (linked_user_id=(select auth.uid()) and (select private.member_active())));
drop policy plans_read on public.gym_plans;
create policy plans_read on public.gym_plans for select to authenticated using (
 private.gym_role(gym_id) is not null
 or ((select private.member_active()) and exists(select 1 from public.gym_members gm where gm.gym_id=gym_plans.gym_id and gm.linked_user_id=(select auth.uid()))));

-- 2. Roles: a revision, who granted and revoked, and a guard. A role is revoked, never deleted; a gym keeps an owner.
alter table public.gym_roles
 add column revision integer not null default 1,
 add column updated_at timestamptz not null default now(),
 add column granted_by uuid references public.profiles(id),
 add column revoked_by uuid references public.profiles(id);
create function private.guard_gym_roles() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at is not null) then return old; end if;
  raise exception 'Staff roles are revoked, never deleted' using errcode='42501';
 end if;
 if new.gym_id<>old.gym_id or new.user_id<>old.user_id then raise exception 'A staff role cannot move to another gym or person' using errcode='42501'; end if;
 if old.role='owner' and old.revoked_at is null and (new.role<>'owner' or new.revoked_at is not null)
  and not exists(select 1 from public.gym_roles r where r.gym_id=old.gym_id and r.user_id<>old.user_id and r.role='owner' and r.revoked_at is null)
  and not exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at is not null) then
  raise exception 'A gym must keep an owner; transfer ownership first' using errcode='PT409';
 end if;
 if new.role is distinct from old.role or new.revoked_at is distinct from old.revoked_at then new.revision:=old.revision+1; new.updated_at:=now(); end if;
 return new;
end $$;
revoke all on function private.guard_gym_roles() from public,anon,authenticated;
create trigger gym_roles_guard before update or delete on public.gym_roles for each row execute function private.guard_gym_roles();

-- 3. Audit: only the owner reads it, rows are append-only, and rows leave only one year after the gym closed (PRD 22.1).
drop policy gym_admin_read on public.gym_audit;
create policy gym_audit_owner_read on public.gym_audit for select to authenticated using (private.gym_role(gym_id)='owner');
create function private.guard_gym_audit() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') then return old; end if;
 end if;
 raise exception 'Gym audit rows are append-only and kept until one year after the gym closes' using errcode='42501';
end $$;
revoke all on function private.guard_gym_audit() from public,anon,authenticated;
create trigger gym_audit_append_only before update or delete on public.gym_audit for each row execute function private.guard_gym_audit();
-- Managers read the command log, but not the staff-administration commands: staff roles are owner-only (PRD 12.1).
drop policy gym_admin_read on public.gym_commands;
create policy gym_commands_read on public.gym_commands for select to authenticated using (
 private.gym_role(gym_id)='owner' or (private.gym_role(gym_id)='manager' and kind not like 'staff.%' and kind<>'gym.update'));
create trigger gym_audit_no_truncate before truncate on public.gym_audit for each statement execute function private.guard_gym_audit();

-- 4. Staff invitations: an owner invites a verified email address; the invitee claims it with that verified address.
create table public.gym_staff_invites (
 id uuid primary key,gym_id uuid not null references public.gyms(id),
 email text not null check(email=lower(email) and length(email) between 3 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
 role text not null check(role in ('manager','front_desk')),status text not null default 'pending' check(status in ('pending','accepted','revoked')),
 invited_by uuid not null references public.profiles(id),accepted_by uuid references public.profiles(id),expires_at timestamptz not null,accepted_at timestamptz,
 revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create unique index gym_staff_invites_pending on public.gym_staff_invites(gym_id,email) where status='pending';
create index gym_staff_invites_email on public.gym_staff_invites(email) where status='pending';
alter table public.gym_staff_invites enable row level security;
revoke all on public.gym_staff_invites from anon,authenticated;
grant select on public.gym_staff_invites to authenticated;
create policy invite_owner_read on public.gym_staff_invites for select to authenticated using (private.gym_role(gym_id)='owner');

-- 5. Scope and the privacy tripwire. `gym_scope` is the caller's live standing in one gym: a staff role, 'member' for a live
-- link, or null (a foreign or revoked gym: the caller is told it does not exist).
create function private.gym_scope(p_gym uuid) returns text language sql stable security definer set search_path='' as $$
 select coalesce(private.gym_role(p_gym),
  case when private.member_active() and exists(select 1 from public.gyms g join public.gym_members m on m.gym_id=g.id where g.id=p_gym and g.closed_at is null and m.linked_user_id=auth.uid()) then 'member' end)
$$;
revoke all on function private.gym_scope(uuid) from public,anon;
grant execute on function private.gym_scope(uuid) to authenticated;

-- A legacy sharing, assignment or measurement flag in a gym request is refused. Gym commands have no route to personal data
-- either way; refusing the flag keeps a retired switch from looking as if it did something (PRD 16.1).
create function private.assert_no_health_scope(p_body jsonb,p_depth integer default 0) returns void language plpgsql immutable set search_path='' as $$
declare k text;v jsonb;
begin
 if p_body is null then return; end if;
 if p_depth>8 then raise exception 'Gym requests are not nested this deeply' using errcode='PT422'; end if;
 if jsonb_typeof(p_body)='object' then
  for k,v in select * from jsonb_each(p_body) loop
   if k ~* '(trainer|health|sharing|measure|bodyentr|photo|assign)' then raise exception 'Gym staff have no access to personal health data' using errcode='42501'; end if;
   perform private.assert_no_health_scope(v,p_depth+1);
  end loop;
 elsif jsonb_typeof(p_body)='array' then
  for v in select * from jsonb_array_elements(p_body) loop perform private.assert_no_health_scope(v,p_depth+1); end loop;
 end if;
end $$;
revoke all on function private.assert_no_health_scope(jsonb,integer) from public,anon;
grant execute on function private.assert_no_health_scope(jsonb,integer) to authenticated;

-- An ID that belongs to another gym answers 404, never 409 (a primary-key collision would say it exists).
create function private.assert_gym_ids_not_foreign(p_gym uuid,p_kind text,p_body jsonb) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if (p_body->>'memberId') is not null and exists(select 1 from public.gym_members where id=(p_body->>'memberId')::uuid and gym_id<>p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if p_kind='plan.save' and (p_body->>'planId') is not null and exists(select 1 from public.gym_plans where id=(p_body->>'planId')::uuid and gym_id<>p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if p_kind='membership.issue' and (p_body->>'membershipId') is not null and exists(select 1 from public.gym_memberships where id=(p_body->>'membershipId')::uuid and gym_id<>p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if p_kind='payment.record' and (p_body->>'paymentId') is not null and exists(select 1 from public.gym_payments where id=(p_body->>'paymentId')::uuid and gym_id<>p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if p_kind='visit.record' and (p_body->>'visitId') is not null and exists(select 1 from public.gym_visits where id=(p_body->>'visitId')::uuid and gym_id<>p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if p_kind in ('request','freeze.request') and (p_body->>'freezeId') is not null and exists(select 1 from public.gym_freezes where id=(p_body->>'freezeId')::uuid and gym_id<>p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
end $$;
revoke all on function private.assert_gym_ids_not_foreign(uuid,text,jsonb) from public,anon;
grant execute on function private.assert_gym_ids_not_foreign(uuid,text,jsonb) to authenticated;

-- 6. gym_command: scope first (foreign 404, linked member 403), then the privacy tripwire and foreign-ID check, then the core.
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
 end if;
 return private.gym_command_core(p_command);
exception when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
end $$;

-- 7. Freeze commands and previews: the same scope and foreign-ID checks in front of freeze_action (a linked member may request).
create function private.freeze_gate(p_command jsonb) returns void language plpgsql security definer set search_path='' as $$
declare gid uuid;kind text;body jsonb;
begin
 gid:=(p_command->>'gymId')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if private.member_active() and gid is not null and jsonb_typeof(body)='object' then
  if private.gym_scope(gid) is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
  perform private.assert_no_health_scope(body);
  perform private.assert_gym_ids_not_foreign(gid,'freeze.'||kind,body);
 end if;
end $$;
revoke all on function private.freeze_gate(jsonb) from public,anon;
grant execute on function private.freeze_gate(jsonb) to authenticated;
create or replace function public.freeze_command_v1(p_command jsonb) returns jsonb language plpgsql set search_path='' as $$
begin perform private.freeze_gate(p_command);return private.freeze_action(p_command,false);
exception when serialization_failure then raise exception '%',SQLERRM using errcode='PT409';end $$;
create or replace function public.freeze_preview_v1(p_command jsonb) returns jsonb language plpgsql set search_path='' as $$
begin perform private.freeze_gate(p_command);return private.freeze_action(p_command,true);
exception when serialization_failure then raise exception '%',SQLERRM using errcode='PT409';end $$;

-- 8. The dashboard: money totals are a report, which front desk may not read (PRD 12.1). Front desk gets the operational counts.
create or replace function public.gym_dashboard_v1(p_gym uuid) returns jsonb language plpgsql set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);whole jsonb;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 whole:=private.gym_dashboard(p_gym);
 if scope='front_desk' then return jsonb_build_object('date',whole->'date','visitsToday',whole->'visitsToday','activeMembers',whole->'activeMembers'); end if;
 return whole;
end $$;

-- 9. Staff administration. Owner only; the role is read on every request. A retired or unknown role value is refused (422).
create function private.assert_staff_role(p_role text) returns void language plpgsql immutable set search_path='' as $$
begin
 if p_role is null or p_role not in ('manager','front_desk') then
  raise exception '%',case p_role when 'trainer' then 'The trainer role is retired and cannot be assigned' when 'owner' then 'Ownership is transferred, not assigned' else 'Unsupported staff role' end using errcode='PT422';
 end if;
end $$;
revoke all on function private.assert_staff_role(text) from public,anon,authenticated;

create function private.gym_admin_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);result jsonb;gym public.gyms;target public.gym_roles;
 new_role text;old_role text;mail text;invite_id uuid;age interval;detail jsonb:='{}'::jsonb;tz text;days integer[];
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;return previous.result;end if;
 if kind not in ('staff.invite','staff.invite_revoke','staff.change_role','staff.revoke','staff.transfer_owner','gym.update') then raise exception 'Unsupported gym administration operation' using errcode='22023'; end if;
 if scope<>'owner' then raise exception 'Only the gym owner can do this' using errcode='42501'; end if;
 select * into gym from public.gyms where id=gid and closed_at is null for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if kind='staff.invite' then
  new_role:=body->>'role';perform private.assert_staff_role(new_role);
  mail:=lower(btrim(coalesce(body->>'email','')));invite_id:=(body->>'inviteId')::uuid;
  if invite_id is null or mail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(mail)>254 then raise exception 'An invitation ID and a valid email address are required' using errcode='PT422'; end if;
  if exists(select 1 from public.gym_roles r join auth.users u on u.id=r.user_id where r.gym_id=gid and r.revoked_at is null and lower(u.email)=mail) then raise exception 'This person is already staff at this gym' using errcode='PT409'; end if;
  if exists(select 1 from public.gym_staff_invites where id=invite_id and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from public.gym_staff_invites where id=invite_id) then raise exception 'This invitation ID is already used' using errcode='PT409'; end if;
  update public.gym_staff_invites set status='revoked',updated_at=now(),revision=revision+1 where gym_id=gid and email=mail and status='pending' and expires_at<=now();
  begin
   insert into public.gym_staff_invites(id,gym_id,email,role,invited_by,expires_at) values(invite_id,gid,mail,new_role,uid,now()+interval '7 days');
  exception when unique_violation then raise exception 'A pending invitation already exists' using errcode='PT409';
  end;
  result:=jsonb_build_object('id',invite_id,'role',new_role,'status','pending');detail:=jsonb_build_object('inviteId',invite_id,'role',new_role);
 elsif kind='staff.invite_revoke' then
  update public.gym_staff_invites set status='revoked',updated_at=now(),revision=revision+1 where id=(body->>'inviteId')::uuid and gym_id=gid and status='pending' returning id into invite_id;
  if invite_id is null then raise exception 'Invitation not found' using errcode='PT404'; end if;
  result:=jsonb_build_object('id',invite_id,'status','revoked');detail:=result;
 elsif kind in ('staff.change_role','staff.revoke','staff.transfer_owner') then
  select * into target from public.gym_roles where gym_id=gid and user_id=(body->>case kind when 'staff.transfer_owner' then 'toUserId' else 'userId' end)::uuid and revoked_at is null for update;
  if not found then raise exception 'Staff member not found' using errcode='PT404'; end if;
  if target.user_id=uid then raise exception 'Use an ownership transfer to change your own role' using errcode='42501'; end if;
  if kind='staff.transfer_owner' and private.gym_role_of(gid,target.user_id) is null then raise exception 'That person cannot take ownership now' using errcode='PT409'; end if;
  if kind<>'staff.transfer_owner' then
   if target.role='owner' then raise exception 'The owner role changes only by an ownership transfer' using errcode='PT409'; end if;
   if body->>'expectedRevision' is null or (body->>'expectedRevision')::integer<>target.revision then raise exception 'Staff role changed; refresh and review' using errcode='PT409'; end if;
  end if;
  if kind='staff.change_role' then
   new_role:=body->>'role';perform private.assert_staff_role(new_role);
   old_role:=target.role;
   update public.gym_roles set role=new_role,granted_by=uid where gym_id=gid and user_id=target.user_id returning * into target;
   result:=jsonb_build_object('userId',target.user_id,'role',target.role,'revision',target.revision);detail:=result||jsonb_build_object('from',old_role);
  elsif kind='staff.revoke' then
   update public.gym_roles set revoked_at=now(),revoked_by=uid where gym_id=gid and user_id=target.user_id returning * into target;
   result:=jsonb_build_object('userId',target.user_id,'status','revoked','revision',target.revision);detail:=result;
  else
   select now()-s.created_at into age from auth.sessions s where s.id::text=(select auth.jwt()->>'session_id') and s.user_id=uid;
   if age is null or age>interval '10 minutes' then raise exception 'Reauthentication required: sign in again to transfer ownership' using errcode='42501'; end if;
   update public.gym_roles set role='owner',granted_by=uid where gym_id=gid and user_id=target.user_id;
   update public.gym_roles set role='manager',granted_by=uid where gym_id=gid and user_id=uid;
   result:=jsonb_build_object('ownerId',target.user_id,'previousOwnerId',uid,'previousOwnerRole','manager');detail:=result;
  end if;
 else
  if body->>'expectedRevision' is null or (body->>'expectedRevision')::integer<>gym.revision then raise exception 'Gym settings changed; refresh and review' using errcode='PT409'; end if;
  tz:=coalesce(body->>'timezone',gym.timezone);
  if not exists(select 1 from pg_timezone_names where name=tz) then raise exception 'Invalid timezone' using errcode='PT422'; end if;
  if body ? 'name' and length(btrim(coalesce(body->>'name','')))not between 1 and 100 then raise exception 'A gym name of 1 to 100 characters is required' using errcode='PT422'; end if;
  if length(coalesce(body->>'address',''))>500 or length(coalesce(body->>'contact',''))>200 then raise exception 'Address is at most 500 characters and contact at most 200' using errcode='PT422'; end if;
  if body ? 'coverageMode' and coalesce(body->>'coverageMode','') not in ('partial','complete') then raise exception 'Unsupported coverage mode' using errcode='PT422'; end if;
  days:=gym.opening_days;
  if body ? 'openingDays' then
   if jsonb_typeof(body->'openingDays')<>'array' or exists(select 1 from jsonb_array_elements(body->'openingDays') e where jsonb_typeof(e)<>'number' or (e#>>'{}') !~ '^[0-6]$') then raise exception 'Opening days are the numbers 0 to 6' using errcode='PT422'; end if;
   days:=array(select distinct (e#>>'{}')::integer from jsonb_array_elements(body->'openingDays') e order by 1);
  end if;
  update public.gyms set name=coalesce(nullif(btrim(body->>'name'),''),name),address=coalesce(body->>'address',address),contact=coalesce(body->>'contact',contact),timezone=tz,opening_days=days,coverage_mode=coalesce(body->>'coverageMode',coverage_mode),revision=revision+1 where id=gid returning * into gym;
  result:=jsonb_build_object('id',gid,'revision',gym.revision);detail:=result;
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,detail);
 return result;
end $$;
revoke all on function private.gym_admin_command(jsonb) from public,anon;
grant execute on function private.gym_admin_command(jsonb) to authenticated;
create function public.gym_admin_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_admin_command(p_command)$$;
revoke all on function public.gym_admin_command_v1(jsonb) from public,anon;
grant execute on function public.gym_admin_command_v1(jsonb) to authenticated;

-- A person's live role in a gym without a session: for the worker, which has none.
create function private.gym_role_of(p_gym uuid,p_user uuid) returns text language sql stable security definer set search_path='' as $$
 select r.role from public.gym_roles r join public.gyms g on g.id=r.gym_id join public.profiles p on p.id=r.user_id join auth.users u on u.id=r.user_id
 where r.gym_id=p_gym and r.user_id=p_user and r.revoked_at is null and g.closed_at is null and p.status='active' and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
$$;
revoke all on function private.gym_role_of(uuid,uuid) from public,anon,authenticated;

-- 10. Claiming an invitation: the invitee's own verified email must match, so a guessed invitation ID teaches nothing.
create function private.gym_staff_claim(p_invite uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();inv public.gym_staff_invites;mail text;granted integer;
begin
 if not private.member_active() or p_invite is null then raise exception 'Active account required' using errcode='42501'; end if;
 select lower(u.email) into mail from auth.users u where u.id=uid and u.email_confirmed_at is not null;
 if mail is null then raise exception 'A verified email address is required' using errcode='42501'; end if;
 select * into inv from public.gym_staff_invites where id=p_invite;
 if not found or inv.email<>mail then raise exception 'Invitation not found' using errcode='PT404'; end if;
 perform pg_advisory_xact_lock(hashtextextended(inv.gym_id::text,1));
 select * into inv from public.gym_staff_invites where id=p_invite for update;
 if inv.status='accepted' and inv.accepted_by=uid then return jsonb_build_object('gymId',inv.gym_id,'status','accepted'); end if;
 if inv.status<>'pending' or inv.expires_at<=now() or not exists(select 1 from public.gyms where id=inv.gym_id and closed_at is null) or private.gym_role_of(inv.gym_id,inv.invited_by) is distinct from 'owner' then raise exception 'Invitation not found' using errcode='PT404'; end if;
 insert into public.gym_roles(gym_id,user_id,role,granted_by) values(inv.gym_id,uid,inv.role,inv.invited_by)
  on conflict(gym_id,user_id) do update set role=excluded.role,granted_by=excluded.granted_by,revoked_at=null,revoked_by=null where public.gym_roles.revoked_at is not null;
 get diagnostics granted=row_count;
 if granted=0 then raise exception 'You already have a role at this gym' using errcode='PT409'; end if;
 update public.gym_staff_invites set status='accepted',accepted_by=uid,accepted_at=now(),updated_at=now(),revision=revision+1 where id=inv.id;
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(inv.gym_id,uid,inv.id,'staff.claim',jsonb_build_object('inviteId',inv.id,'role',inv.role));
 return jsonb_build_object('gymId',inv.gym_id,'role',inv.role,'status','accepted');
end $$;
revoke all on function private.gym_staff_claim(uuid) from public,anon;
grant execute on function private.gym_staff_claim(uuid) to authenticated;
create function public.gym_staff_claim_v1(p_invite uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_staff_claim(p_invite)$$;
revoke all on function public.gym_staff_claim_v1(uuid) from public,anon;
grant execute on function public.gym_staff_claim_v1(uuid) to authenticated;

create function private.gym_my_invites() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare mail text;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select lower(u.email) into mail from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
 return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'gymId',i.gym_id,'gymName',g.name,'role',i.role,'expiresAt',i.expires_at) order by i.created_at,i.id)
  from public.gym_staff_invites i join public.gyms g on g.id=i.gym_id where mail is not null and i.email=mail and i.status='pending' and i.expires_at>now() and g.closed_at is null and private.gym_role_of(i.gym_id,i.invited_by)='owner'),'[]');
end $$;
revoke all on function private.gym_my_invites() from public,anon;
grant execute on function private.gym_my_invites() to authenticated;
create function public.gym_my_invites_v1() returns jsonb language sql security invoker set search_path='' as $$select private.gym_my_invites()$$;
revoke all on function public.gym_my_invites_v1() from public,anon;
grant execute on function public.gym_my_invites_v1() to authenticated;

-- 11. The caller's gyms: where they hold a live staff role, and where they are a linked member (PRD 12.1: one tenant per request).
create function private.gym_workspaces() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('gymId',g.id,'name',g.name,'code',g.code,'timezone',g.timezone,'role',w.role,'linkedMemberId',w.member_id) order by g.name,g.id)
  from (select coalesce(r.gym_id,m.gym_id) gym_id,r.role,m.member_id
   from (select gym_id,role from public.gym_roles where user_id=uid and revoked_at is null) r
   full join (select gym_id,id member_id from public.gym_members where linked_user_id=uid and not archived) m on m.gym_id=r.gym_id) w
  join public.gyms g on g.id=w.gym_id and g.closed_at is null),'[]');
end $$;
revoke all on function private.gym_workspaces() from public,anon;
grant execute on function private.gym_workspaces() to authenticated;
create function public.gym_workspaces_v1() returns jsonb language sql security invoker set search_path='' as $$select private.gym_workspaces()$$;
revoke all on function public.gym_workspaces_v1() from public,anon;
grant execute on function public.gym_workspaces_v1() to authenticated;

-- 12. The owner's staff list: roles with their revisions, and open invitations.
create function private.gym_staff_list(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope<>'owner' then raise exception 'Only the gym owner can do this' using errcode='42501'; end if;
 return jsonb_build_object(
  'staff',coalesce((select jsonb_agg(jsonb_build_object('userId',r.user_id,'displayName',p.display_name,'role',r.role,'status',case when r.revoked_at is null then 'active' else 'revoked' end,'revision',r.revision,'since',r.created_at) order by r.created_at,r.user_id)
   from public.gym_roles r join public.profiles p on p.id=r.user_id where r.gym_id=p_gym),'[]'),
  'invites',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'role',i.role,'expiresAt',i.expires_at) order by i.created_at,i.id)
   from public.gym_staff_invites i where i.gym_id=p_gym and i.status='pending' and i.expires_at>now()),'[]'));
end $$;
revoke all on function private.gym_staff_list(uuid) from public,anon;
grant execute on function private.gym_staff_list(uuid) to authenticated;
create function public.gym_staff_list_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_staff_list(p_gym)$$;
revoke all on function public.gym_staff_list_v1(uuid) from public,anon;
grant execute on function public.gym_staff_list_v1(uuid) to authenticated;
