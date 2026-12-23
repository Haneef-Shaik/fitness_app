-- AP-5: move one planned workout to another date without changing the recurrence (PRD 6.2 left this to P2; PRD 24).
-- An occurrence keeps the date its recurrence produced it for in original_date (null while it has not moved). That "slot",
-- coalesce(original_date, local_date), is what identifies it: the generator sees the slot as filled, so a moved workout is
-- never generated a second time, and it stays for as long as the recurrence still produces its slot.

alter table public.schedule_occurrences add column original_date date;

drop index public.occurrence_identity;
create unique index occurrence_identity on public.schedule_occurrences(programme_id, day_id, (coalesce(original_date, local_date)))
  where status <> 'cancelled';

-- As AP-1, with the existence check on the slot.
create or replace function private.refresh_schedule(p_programme uuid) returns void language plpgsql security definer set search_path='' as $$
declare s public.programme_schedules; p public.programmes; d jsonb; dt date; until_date date;
begin
 select * into s from public.programme_schedules where programme_id=p_programme and owner_id=auth.uid();
 if not found then return; end if;
 select * into p from public.programmes where id=p_programme and owner_id=auth.uid() and not archived;
 if not found then return; end if;
 until_date:=(now() at time zone s.timezone)::date+366;
 for d in select jsonb_array_elements(p.days) loop
  if jsonb_array_length(d->'exercises')=0 or coalesce(d->>'archived','false')='true' then continue; end if;
  for dt in select generate_series(greatest(s.effective_date,(now() at time zone s.timezone)::date),until_date,interval '1 day')::date loop
   if (d->'weekdays') @> jsonb_build_array(extract(dow from dt)::integer) and not exists(select 1 from public.schedule_occurrences where programme_id=p.id and day_id=(d->>'id')::uuid and coalesce(original_date,local_date)=dt and status<>'cancelled') then
    insert into public.schedule_occurrences(id,owner_id,programme_id,day_id,local_date,timezone) values(gen_random_uuid(),s.owner_id,p.id,(d->>'id')::uuid,dt,s.timezone);
   end if;
  end loop;
 end loop;
 update public.schedule_occurrences set status='missed',revision=revision+1 where owner_id=s.owner_id and programme_id=p.id and status='pending' and session_id is null and local_date<(now() at time zone timezone)::date;
end $$;

-- Whether a programme's days still recur on the slot an occurrence was generated for.
create function private.slot_recurs(p_days jsonb, p_day uuid, p_slot date) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(p_days) d
    where d ->> 'id' = p_day::text and jsonb_array_length(d -> 'exercises') > 0 and coalesce(d ->> 'archived', 'false') <> 'true'
      and (d -> 'weekdays') @> jsonb_build_array(extract(dow from p_slot)::integer))
$$;
revoke all on function private.slot_recurs(jsonb, uuid, date) from public, anon, authenticated;

-- As AP-1: a future pending occurrence goes when its slot no longer recurs. A moved one is judged by its slot, not by the
-- weekday it was moved to.
create or replace function private.reconcile_schedule(p_programme uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.programmes;
begin
  select * into p from public.programmes where id = p_programme and owner_id = uid;
  if not found then return; end if;
  update public.schedule_occurrences o set status = 'cancelled', revision = o.revision + 1
   where o.owner_id = uid and o.programme_id = p.id and o.status = 'pending' and o.session_id is null
     and o.local_date >= (now() at time zone o.timezone)::date
     and not private.slot_recurs(p.days, o.day_id, coalesce(o.original_date, o.local_date));
  perform private.refresh_schedule(p.id);
end $$;

-- As the scheduling migration, except that saving the schedule again keeps a moved workout whose slot still recurs.
create or replace function private.schedule_programme(p_id uuid, p_version integer, p_effective date, p_timezone text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.programmes; today date;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 if not exists(select 1 from pg_timezone_names where name=p_timezone) then raise exception 'Invalid timezone' using errcode='22023'; end if;
 today:=(now() at time zone p_timezone)::date;
 if p_effective<today or p_effective>today+366 then raise exception 'Choose an effective date within the next year' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 select * into p from public.programmes where id=p_id and owner_id=auth.uid() for update;
 if not found then raise exception 'Programme not found' using errcode='42501'; end if;
 if p.version<>p_version or p.archived then raise exception 'Programme changed; refresh before scheduling' using errcode='40001'; end if;
 if not exists(select 1 from jsonb_array_elements(p.days) d where jsonb_array_length(d->'exercises')>0 and jsonb_array_length(d->'weekdays')>0) then raise exception 'Add exercises and select weekdays first' using errcode='22023'; end if;
 update public.schedule_occurrences o set status='cancelled',revision=o.revision+1
  where o.programme_id=p_id and o.owner_id=auth.uid() and o.status='pending' and o.session_id is null
    and ((o.original_date is null and o.local_date>=p_effective)
      or (o.original_date is not null and o.local_date>=today and not private.slot_recurs(p.days,o.day_id,o.original_date)));
 insert into public.programme_schedules(programme_id,owner_id,effective_date,timezone,programme_version) values(p_id,auth.uid(),p_effective,p_timezone,p_version)
 on conflict(programme_id) do update set effective_date=excluded.effective_date,timezone=excluded.timezone,programme_version=excluded.programme_version,revision=programme_schedules.revision+1;
 perform private.refresh_schedule(p_id);
end $$;

-- ---------------------------------------------------------------- the move
create function private.reschedule_occurrence(p_id uuid, p_revision integer, p_date date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); o public.schedule_occurrences; today date;
begin
  if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
  -- The lock every schedule command takes, so a move cannot interleave with a refresh or a programme edit.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select * into o from public.schedule_occurrences where id = p_id and owner_id = uid for update;
  if not found then raise exception 'Planned workout not found' using errcode = '42501'; end if;
  if o.session_id is not null or o.status not in ('pending', 'missed') then
    raise exception 'Only a planned workout that has not been started can move' using errcode = '22023';
  end if;
  -- A retried request: the workout is already there.
  if p_date = o.local_date and o.status = 'pending' then return private.occurrence_json(o); end if;
  if o.revision is distinct from p_revision then
    raise exception 'This planned workout changed; refresh and try again' using errcode = '40001';
  end if;
  today := (now() at time zone o.timezone)::date;
  if p_date is null or p_date < today or p_date > today + 366 then
    raise exception 'Choose a date from today to a year ahead' using errcode = '22023';
  end if;
  if not exists (select 1 from public.programmes p where p.id = o.programme_id and p.owner_id = uid and not p.archived) then
    raise exception 'Restore the programme before moving its workouts' using errcode = '22023';
  end if;
  update public.schedule_occurrences set local_date = p_date,
      original_date = nullif(coalesce(o.original_date, o.local_date), p_date), status = 'pending', revision = o.revision + 1
    where id = o.id returning * into o;
  return private.occurrence_json(o);
end $$;
revoke all on function private.reschedule_occurrence(uuid, integer, date) from public, anon;
grant execute on function private.reschedule_occurrence(uuid, integer, date) to authenticated;

create function public.reschedule_occurrence_v1(p_id uuid, p_revision integer, p_date date) returns jsonb
language sql security invoker set search_path = '' as $$ select private.reschedule_occurrence(p_id, p_revision, p_date) $$;
revoke all on function public.reschedule_occurrence_v1(uuid, integer, date) from public, anon;
grant execute on function public.reschedule_occurrence_v1(uuid, integer, date) to authenticated;
