-- MB-7 part 1: the deletion graph (architecture 003 3.3, decision). Erasure removes a member's personal rows and profile
-- without touching append-only gym records, so every actor reference on a gym or job record now points at an actor key
-- that no erasure deletes. The personal revision guards are UPDATE-only and consent events already leave only with their
-- profile (20261202090100), so no personal guard changes here.

-- 1. The actor key. One row per account, plus the system principal. No name, contact or health field; never deleted.
-- `id` has no foreign key to auth.users or profiles, so deleting either neither cascades into it nor is blocked by it.
create table private.actors (
 id uuid primary key,
 kind text not null check(kind in ('member','support','system')),
 created_at timestamptz not null default now(),
 erased_at timestamptz,
 check(kind='member' or erased_at is null)
);
alter table private.actors enable row level security;
revoke all on private.actors from public,anon,authenticated;
insert into private.actors(id,kind) select id,'member' from public.profiles on conflict do nothing;
-- System jobs act as one fixed principal that is not an auth user ID.
insert into private.actors(id,kind) values('00000000-0000-4000-8000-00000000a001','system') on conflict do nothing;

-- Every profile insert (onboarding, or a retry of it) creates the actor first. An erased actor stays erased: its id can
-- never become a profile again, with the error onboarding gives an account that is not active.
create function private.profile_actor() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.actors(id,kind) values(new.id,'member') on conflict(id) do nothing;
 if exists(select 1 from private.actors a where a.id=new.id and (a.erased_at is not null or a.kind<>'member')) then
  raise exception 'Account unavailable' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.profile_actor() from public,anon,authenticated;
create trigger profile_actor before insert on public.profiles for each row execute function private.profile_actor();

-- An erased account is never active, whatever a restored or stale profile row says (003 3.3, revision 3). Otherwise
-- unchanged from 20261017161031_member_core.sql.
create or replace function private.member_active() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join public.profiles p on p.id=u.id
   where u.id=(select auth.uid()) and p.status='active'
   and u.deleted_at is null and (u.banned_until is null or u.banned_until < now())
   and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
   and exists(select 1 from auth.sessions s where s.id::text=(select auth.jwt()->>'session_id') and s.user_id=u.id)
   and not exists(select 1 from private.actors a where a.id=u.id and a.erased_at is not null))
$$;

-- 2. Actor references point at the actor key with RESTRICT. Erasure never updates these rows, so no foreign-key action
-- fires on them. The gym link (gym_members.linked_user_id) keeps SET NULL on profiles (PRD 21.2), and
-- gym_lifecycle_state.offboarded_by keeps the SET NULL G17.api chose.
alter table public.gym_roles
 drop constraint gym_roles_user_id_fkey, add constraint gym_roles_user_id_fkey foreign key(user_id) references private.actors(id) on delete restrict,
 drop constraint gym_roles_granted_by_fkey, add constraint gym_roles_granted_by_fkey foreign key(granted_by) references private.actors(id) on delete restrict,
 drop constraint gym_roles_revoked_by_fkey, add constraint gym_roles_revoked_by_fkey foreign key(revoked_by) references private.actors(id) on delete restrict;
alter table public.gym_memberships drop constraint gym_memberships_actor_id_fkey,
 add constraint gym_memberships_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_freezes
 drop constraint gym_freezes_actor_id_fkey, add constraint gym_freezes_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict,
 drop constraint gym_freezes_decided_by_fkey, add constraint gym_freezes_decided_by_fkey foreign key(decided_by) references private.actors(id) on delete restrict;
alter table public.gym_charges drop constraint gym_charges_actor_id_fkey,
 add constraint gym_charges_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_charge_adjustments drop constraint gym_charge_adjustments_actor_id_fkey,
 add constraint gym_charge_adjustments_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_payments drop constraint gym_payments_actor_id_fkey,
 add constraint gym_payments_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_principal_events drop constraint gym_principal_events_actor_id_fkey,
 add constraint gym_principal_events_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_allocations drop constraint gym_allocations_actor_id_fkey,
 add constraint gym_allocations_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_visits drop constraint gym_visits_actor_id_fkey,
 add constraint gym_visits_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_commands drop constraint gym_commands_actor_id_fkey,
 add constraint gym_commands_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_audit drop constraint gym_audit_actor_id_fkey,
 add constraint gym_audit_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_staff_invites
 drop constraint gym_staff_invites_invited_by_fkey, add constraint gym_staff_invites_invited_by_fkey foreign key(invited_by) references private.actors(id) on delete restrict,
 drop constraint gym_staff_invites_accepted_by_fkey, add constraint gym_staff_invites_accepted_by_fkey foreign key(accepted_by) references private.actors(id) on delete restrict;
alter table public.gym_requests
 drop constraint gym_requests_requested_by_fkey, add constraint gym_requests_requested_by_fkey foreign key(requested_by) references private.actors(id) on delete restrict,
 drop constraint gym_requests_decided_by_fkey, add constraint gym_requests_decided_by_fkey foreign key(decided_by) references private.actors(id) on delete restrict;
alter table public.gym_correction_groups drop constraint gym_correction_groups_actor_id_fkey,
 add constraint gym_correction_groups_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table public.gym_import_batches
 drop constraint gym_import_batches_created_by_fkey, add constraint gym_import_batches_created_by_fkey foreign key(created_by) references private.actors(id) on delete restrict,
 drop constraint gym_import_batches_committed_by_fkey, add constraint gym_import_batches_committed_by_fkey foreign key(committed_by) references private.actors(id) on delete restrict;
alter table private.jobs drop constraint jobs_requested_by_fkey,
 add constraint jobs_requested_by_fkey foreign key(requested_by) references private.actors(id) on delete restrict;
alter table private.gym_exports drop constraint gym_exports_requested_by_fkey,
 add constraint gym_exports_requested_by_fkey foreign key(requested_by) references private.actors(id) on delete restrict;
alter table private.gym_export_downloads drop constraint gym_export_downloads_actor_id_fkey,
 add constraint gym_export_downloads_actor_id_fkey foreign key(actor_id) references private.actors(id) on delete restrict;
alter table private.gym_erasure_requests drop constraint gym_erasure_requests_requested_by_fkey,
 add constraint gym_erasure_requests_requested_by_fkey foreign key(requested_by) references private.actors(id) on delete restrict;
