-- MB-2 (PRD 4.1, 6.1-6.3; AC15 training part, AC38): the write guards under the training plans, before any command uses them.
--  * programme_revisions: one append-only snapshot of a programme per version, so a removed day or prescription stays findable.
--  * exercises: one owner per exercise id, consecutive versions, immutable versions, and no direct archive write.
--  * schedule_occurrences: a cancelled occurrence stays cancelled, and a completed one has its session.
--  * workout_sessions: a session cannot start in the future.
-- Every function here is revoked from PUBLIC, anon and authenticated: new functions are executable by PUBLIC by default.

-- ---------------------------------------------------------------- programme revisions
create table public.programme_revisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  programme_id uuid not null,
  version integer not null check (version > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  unique (programme_id, version),
  foreign key (owner_id, programme_id) references public.programmes(owner_id, id) on delete cascade
);
create index programme_revisions_owner_idx on public.programme_revisions(owner_id, programme_id);
alter table public.programme_revisions enable row level security;
revoke all on public.programme_revisions from public, anon, authenticated;
grant select on public.programme_revisions to authenticated;
create policy own_programme_revisions on public.programme_revisions for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

create function private.snapshot_programme_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- One snapshot per version, kept as first written: a later write at the same version (the current flag moving) adds none.
  insert into public.programme_revisions(owner_id, programme_id, version, snapshot)
  values (new.owner_id, new.id, new.version, to_jsonb(new))
  on conflict (programme_id, version) do nothing;
  return new;
end $$;
revoke all on function private.snapshot_programme_revision() from public, anon, authenticated;
create trigger snapshot_programme_revision after insert or update on public.programmes
  for each row execute function private.snapshot_programme_revision();
insert into public.programme_revisions(owner_id, programme_id, version, snapshot)
  select owner_id, id, version, to_jsonb(p) from public.programmes p on conflict (programme_id, version) do nothing;

create function private.guard_programme_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Programme revisions are append-only' using errcode = '42501';
end $$;
revoke all on function private.guard_programme_revision() from public, anon, authenticated;
create trigger guard_programme_revision before update on public.programme_revisions
  for each row execute function private.guard_programme_revision();

-- ---------------------------------------------------------------- exercise versions
-- The primary key is (id, version) and the insert policy only checks the caller owns the row, so without this guard member B
-- could add version 2 to member A's exercise id, or to a catalogue id. One id belongs to one owner for good, versions
-- count up from 1 without gaps, and a stored version never changes (only its archived flag, which commands set).
create function private.guard_exercise_version() returns trigger language plpgsql security definer set search_path = '' as $$
declare latest integer;
begin
  if tg_op = 'UPDATE' then
    -- Member exercises only: the catalogue (owner null) is maintained by migrations and the seed, which may refresh a row.
    if old.owner_id is not null and (to_jsonb(new) - 'archived') is distinct from (to_jsonb(old) - 'archived') then
      raise exception 'Exercise versions are immutable; save a new version' using errcode = '42501';
    end if;
    return new;
  end if;
  -- A row that is already there is left to the primary key: `insert ... on conflict do nothing` (the idempotent seed) skips it,
  -- and a plain insert gets its unique violation.
  if exists (select 1 from public.exercises where id = new.id and version = new.version) then return new; end if;
  select max(version) into latest from public.exercises where id = new.id;
  if latest is null then
    if new.version <> 1 then raise exception 'A new exercise starts at version 1' using errcode = '40001'; end if;
  else
    if exists (select 1 from public.exercises where id = new.id and owner_id is distinct from new.owner_id) then
      raise exception 'Exercise already exists' using errcode = '40001';
    end if;
    if new.version <> latest + 1 then raise exception 'Exercise versions must be consecutive' using errcode = '40001'; end if;
  end if;
  if new.owner_id is not null then
    perform private.assert_contract('exercise', jsonb_build_object(
      'id', new.id, 'version', new.version, 'name', new.name, 'type', new.logging_type, 'loadBasis', new.load_basis,
      'multiplier', new.multiplier, 'equipment', new.equipment, 'primaryMuscles', to_jsonb(new.primary_muscles),
      'secondaryMuscles', to_jsonb(new.secondary_muscles), 'instructions', new.instructions, 'aliases', to_jsonb(new.aliases),
      'ownerId', new.owner_id, 'archived', new.archived));
  end if;
  return new;
end $$;
revoke all on function private.guard_exercise_version() from public, anon, authenticated;
create trigger guard_exercise_version before insert or update on public.exercises
  for each row execute function private.guard_exercise_version();
-- Archiving is a command with a base revision, never a direct write.
revoke update on public.exercises from authenticated;
revoke update (archived) on public.exercises from authenticated;
drop policy if exists exercises_update on public.exercises;

-- ---------------------------------------------------------------- occurrence transitions
create function private.guard_occurrence_transition() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'cancelled' and (new.status <> 'cancelled' or new.session_id is not null) then
    raise exception 'Cancelled occurrences stay cancelled' using errcode = '40001';
  end if;
  if new.status = 'cancelled' and new.session_id is not null then
    raise exception 'An occurrence held by a workout cannot be cancelled' using errcode = '40001';
  end if;
  if new.status = 'completed' and new.session_id is null then
    raise exception 'A completed occurrence needs its session' using errcode = '40001';
  end if;
  return new;
end $$;
revoke all on function private.guard_occurrence_transition() from public, anon, authenticated;
create trigger guard_occurrence_transition before insert or update on public.schedule_occurrences
  for each row execute function private.guard_occurrence_transition();

-- ---------------------------------------------------------------- session start
-- Eligibility for an occurrence uses the start date in the occurrence's zone (PRD 6.3), so a start dated in the future would
-- let a clock edit pick any occurrence. Five minutes allow for clock skew.
create function private.guard_session_start() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.started_at > now() + interval '5 minutes' then
    raise exception 'The start time is in the future; check the date and time' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.guard_session_start() from public, anon, authenticated;
create trigger guard_session_start before insert on public.workout_sessions
  for each row execute function private.guard_session_start();
