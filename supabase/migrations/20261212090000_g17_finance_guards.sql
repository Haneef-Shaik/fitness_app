-- G17.api part 1: database-level guards for the gym register and ledger (PRD 12.2, 13.3 to 13.5, 22.3; architecture 003 3.3 and 4.9;
-- QA-1 F-3). Settled finance rows are append-only whoever writes them, their removal follows a retention schedule that is data
-- (DEC-04 is still open), and an offboarded gym is read-only for every writer, not only for the commands that check.

-- 1. Retention schedule. PRD 22.3: no hardcoded statutory financial period; DEC-04 sets the real one. The 12 months is a provisional
-- engineering hold after the gym is closed (it equals the audit rule of G16.api); counsel replaces it with an update of this row.
create table private.retention_schedule (
 kind text primary key check(kind ~ '^[a-z_]+$'),
 retain_months integer check(retain_months is null or retain_months>=0),
 note text not null,
 reviewed_at timestamptz,
 updated_at timestamptz not null default now()
);
alter table private.retention_schedule enable row level security;
revoke all on private.retention_schedule from public,anon,authenticated;
insert into private.retention_schedule(kind,retain_months,note) values
 ('gym_ledger',12,'Provisional engineering hold: gym ledger and receipt rows stay until 12 months after the gym closes. Not a statutory period; DEC-04 and counsel set the real one. A null period keeps every row.');

alter table public.gyms
 add column offboarded_at timestamptz,
 add column updated_at timestamptz not null default now();
-- Who offboarded the gym and any legal hold are internal: they live in a private table so that no gym role and no member can read
-- them through the gym row (the gyms table is readable by front desk and linked members).
create table private.gym_lifecycle_state (
 gym_id uuid primary key references public.gyms(id) on delete cascade,
 offboarded_by uuid references public.profiles(id) on delete set null,
 legal_hold_at timestamptz,
 legal_hold_note text check(legal_hold_note is null or length(legal_hold_note)<=500)
);
alter table private.gym_lifecycle_state enable row level security;
revoke all on private.gym_lifecycle_state from public,anon,authenticated;
alter table public.gym_members add column updated_at timestamptz not null default now();
alter table public.gym_memberships add column updated_at timestamptz not null default now();
alter table public.gym_freezes add column updated_at timestamptz not null default now();

create function private.touch_updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at:=now(); return new; end $$;
revoke all on function private.touch_updated_at() from public,anon,authenticated;
create trigger gyms_touch before update on public.gyms for each row execute function private.touch_updated_at();
create trigger gym_members_touch before update on public.gym_members for each row execute function private.touch_updated_at();
create trigger gym_memberships_touch before update on public.gym_memberships for each row execute function private.touch_updated_at();
create trigger gym_freezes_touch before update on public.gym_freezes for each row execute function private.touch_updated_at();

-- 2. Settled finance rows are append-only: no UPDATE and no TRUNCATE from anyone, and a DELETE only when the gym is closed, is not
-- on legal hold and its retention period has run. A null period keeps every row.
create function private.guard_gym_ledger() returns trigger language plpgsql security definer set search_path='' as $$
declare g public.gyms; months integer; held timestamptz;
begin
 if tg_op<>'DELETE' then raise exception 'Settled finance rows are append-only' using errcode='42501'; end if;
 select * into g from public.gyms where id=old.gym_id;
 select s.retain_months into months from private.retention_schedule s where s.kind='gym_ledger';
 select l.legal_hold_at into held from private.gym_lifecycle_state l where l.gym_id=old.gym_id;
 if g.id is not null and g.closed_at is not null and held is null and months is not null and g.closed_at<=now()-make_interval(months=>months) then return old; end if;
 raise exception 'Settled finance rows are kept until the retention schedule allows their removal' using errcode='42501';
end $$;
revoke all on function private.guard_gym_ledger() from public,anon,authenticated;
do $$declare t text;begin
 foreach t in array array['gym_charges','gym_charge_adjustments','gym_payments','gym_principal_events','gym_allocations','gym_receipts'] loop
  execute format('create trigger gym_ledger_append_only before update or delete on public.%I for each row execute function private.guard_gym_ledger()',t);
  execute format('create trigger gym_ledger_no_truncate before truncate on public.%I for each statement execute function private.guard_gym_ledger()',t);
 end loop;
end $$;

-- 3. A gym that has been offboarded is read-only for every writer. Only the lifecycle functions (marked in their own transaction)
-- and an account's own unlink (ON DELETE SET NULL) pass. Removal of rows after closure still follows the retention rules.
create function private.guard_gym_writable() returns trigger language plpgsql security definer set search_path='' as $$
declare gid uuid; g public.gyms;
begin
 gid:=case when tg_op='DELETE' then old.gym_id else new.gym_id end;
 if current_setting('fitlog.gym_lifecycle',true)=gid::text then return case when tg_op='DELETE' then old else new end; end if;
 if tg_op='UPDATE' and tg_table_name='gym_members' then
  if (to_jsonb(new)->>'linked_user_id') is null and (to_jsonb(old)->>'linked_user_id') is not null
   and (to_jsonb(new)-'linked_user_id'-'updated_at')=(to_jsonb(old)-'linked_user_id'-'updated_at') then return new; end if;
 end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null and not (tg_op='DELETE' and g.closed_at is not null) then
  raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423';
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.guard_gym_writable() from public,anon,authenticated;
do $$declare t text;begin
 foreach t in array array['gym_members','gym_plans','gym_memberships','gym_freezes','gym_charges','gym_charge_adjustments','gym_payments','gym_principal_events','gym_allocations','gym_receipts','gym_receipt_counters','gym_visits','gym_staff_invites'] loop
  execute format('create trigger gym_read_only_when_offboarded before insert or update or delete on public.%I for each row execute function private.guard_gym_writable()',t);
 end loop;
end $$;
create function private.guard_gym_row_writable() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('fitlog.gym_lifecycle',true)=old.id::text then return new; end if;
 if old.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 return new;
end $$;
revoke all on function private.guard_gym_row_writable() from public,anon,authenticated;
create trigger gym_read_only_when_offboarded before update on public.gyms for each row execute function private.guard_gym_row_writable();

-- An offboarded gym queues no new work except its export and the retention job that outlives it.
create function private.guard_job_gym_writable() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.gym_id is not null and new.kind not in ('gym.export','gym.retention') and exists(select 1 from public.gyms g where g.id=new.gym_id and g.offboarded_at is not null) then
  raise exception 'This gym is offboarded; only its export and retention can be queued' using errcode='PT423';
 end if;
 return new;
end $$;
revoke all on function private.guard_job_gym_writable() from public,anon,authenticated;
create trigger jobs_gym_writable before insert on private.jobs for each row execute function private.guard_job_gym_writable();

-- 4. Money bounds on the delta columns (architecture 003 4.9), and the register link follows the account (PRD 21.2).
alter table public.gym_charge_adjustments add constraint gym_charge_adjustments_delta_bound check(abs(delta_paise)<=100000000000);
alter table public.gym_allocations add constraint gym_allocations_delta_bound check(abs(delta_paise)<=100000000000);
alter table public.gym_members drop constraint gym_members_linked_user_id_fkey;
alter table public.gym_members add constraint gym_members_linked_user_id_fkey foreign key(linked_user_id) references public.profiles(id) on delete set null;

-- 5. Indexes for the register and due reads (PRD 12.2; architecture 003 21.2).
create index gym_charges_due on public.gym_charges(gym_id,due_on);
create index gym_allocations_charge on public.gym_allocations(charge_id);
create index gym_allocations_payment on public.gym_allocations(payment_id);
create index gym_charge_adjustments_charge on public.gym_charge_adjustments(charge_id);
create index gym_principal_events_payment on public.gym_principal_events(payment_id);
create index gym_payments_received on public.gym_payments(gym_id,received_at desc,id);
create index gym_receipts_issued on public.gym_receipts(gym_id,issued_at desc,id);
create index gym_memberships_member_dates on public.gym_memberships(gym_id,member_id,starts_on);
create index gym_freezes_membership on public.gym_freezes(membership_id,status);
create index gym_members_phone on public.gym_members(gym_id,phone) where phone is not null;
