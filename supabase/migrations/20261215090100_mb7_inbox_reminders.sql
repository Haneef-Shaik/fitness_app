-- MB-7 part 2: the notification inbox and reminder preferences (PRD 5.3, 19.3, 22.1; AC31 notification part).
-- The inbox keeps transactional notices with read and unread state and a direct destination. A notice row carries a
-- kind, a destination and small non-private parameters; the app renders its copy from the kind through t(). A push for a
-- notice carries only generic copy and the destination (PRD 22.1 lock screen). No real push provider exists yet
-- (003 3.10: G18.api, PL-6), so pushes are captured in private.push_outbox, the capturing test provider, and nothing is
-- sent. Workout reminders are local to the device: the server only keeps the member's chosen days, time and opt-out.
-- There is no "missed workout" notice kind, so no such push can exist.

create table public.notifications (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 kind text not null check(kind in ('export_ready','export_failed','deletion_scheduled')),
 destination text not null check(destination ~ '^(account/export|account/deletion)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
 params jsonb not null default '{}'::jsonb check(jsonb_typeof(params)='object' and pg_column_size(params)<=512),
 dedupe_key text not null check(length(dedupe_key) between 1 and 200),
 read_at timestamptz,
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(owner_id,dedupe_key)
);
create index notifications_owner on public.notifications(owner_id,created_at desc,id desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from public,anon,authenticated;
grant select on public.notifications to authenticated;
create policy notifications_read on public.notifications for select to authenticated
 using (owner_id=(select auth.uid()) and (select private.member_active()));

-- The capturing push provider: what a push would carry. Generic copy key and destination only; no private content.
create table private.push_outbox (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null references public.notifications(id) on delete cascade,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 copy_key text not null check(copy_key='push.generic'),
 destination text not null,
 provider text not null default 'capture' check(provider='capture'),
 created_at timestamptz not null default now()
);
alter table private.push_outbox enable row level security;
revoke all on private.push_outbox from public,anon,authenticated;

-- Writes one notice (idempotent on its dedupe key) and captures its generic push. Called only by definer code.
create function private.notify(p_owner uuid,p_kind text,p_destination text,p_params jsonb,p_dedupe text) returns uuid language plpgsql security definer set search_path='' as $$
declare nid uuid;
begin
 insert into public.notifications(owner_id,kind,destination,params,dedupe_key) values(p_owner,p_kind,p_destination,coalesce(p_params,'{}'::jsonb),p_dedupe)
  on conflict(owner_id,dedupe_key) do nothing returning id into nid;
 if nid is not null then
  insert into private.push_outbox(notification_id,owner_id,copy_key,destination) values(nid,p_owner,'push.generic',p_destination);
 end if;
 return nid;
end $$;
revoke all on function private.notify(uuid,text,text,jsonb,text) from public,anon,authenticated;

create function private.notification_view(n public.notifications) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',n.id,'kind',n.kind,'destination',n.destination,'params',n.params,'createdAt',n.created_at,
  'read',n.read_at is not null,'readAt',n.read_at,'revision',n.revision)
$$;
revoke all on function private.notification_view(public.notifications) from public,anon,authenticated;

-- The member's inbox, newest first, with the unread count. `p_before` pages by creation time.
create function private.notifications_list(p_limit integer,p_before timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'The limit is 1 to 100' using errcode='22023'; end if;
 return jsonb_build_object(
  'unread',(select count(*) from public.notifications where owner_id=uid and read_at is null),
  'items',coalesce((select jsonb_agg(private.notification_view(x) order by x.created_at desc,x.id desc) from (
    select * from public.notifications where owner_id=uid and (p_before is null or created_at<p_before)
    order by created_at desc,id desc limit p_limit) x),'[]'::jsonb));
end $$;

-- Marks one notice read or unread. Another member's notice is not found.
create function private.notification_mark(p_id uuid,p_read boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();n public.notifications;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 if p_read is null then raise exception 'Say read or unread' using errcode='22023'; end if;
 update public.notifications set read_at=case when p_read then coalesce(read_at,now()) else null end,
  revision=revision+case when (read_at is not null)<>p_read then 1 else 0 end,updated_at=now()
  where id=p_id and owner_id=uid returning * into n;
 if n.id is null then raise exception 'Notice not found' using errcode='PT404'; end if;
 return private.notification_view(n);
end $$;

create function private.notifications_mark_all_read() returns integer language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();changed integer;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 update public.notifications set read_at=now(),revision=revision+1,updated_at=now() where owner_id=uid and read_at is null;
 get diagnostics changed=row_count;
 return changed;
end $$;
revoke all on function private.notifications_list(integer,timestamptz),private.notification_mark(uuid,boolean),private.notifications_mark_all_read() from public,anon;
grant execute on function private.notifications_list(integer,timestamptz),private.notification_mark(uuid,boolean),private.notifications_mark_all_read() to authenticated;
create function public.notifications_v1(p_limit integer default 50,p_before timestamptz default null) returns jsonb language sql security invoker set search_path='' as $$select private.notifications_list(p_limit,p_before)$$;
create function public.notification_mark_v1(p_id uuid,p_read boolean) returns jsonb language sql security invoker set search_path='' as $$select private.notification_mark(p_id,p_read)$$;
create function public.notifications_mark_all_read_v1() returns integer language sql security invoker set search_path='' as $$select private.notifications_mark_all_read()$$;
revoke all on function public.notifications_v1(integer,timestamptz),public.notification_mark_v1(uuid,boolean),public.notifications_mark_all_read_v1() from public,anon;
grant execute on function public.notifications_v1(integer,timestamptz),public.notification_mark_v1(uuid,boolean),public.notifications_mark_all_read_v1() to authenticated;

-- Reminder preferences: `reminderDays` (ISO weekdays 1 = Monday to 7 = Sunday, unique) and `reminderTime` (local 24-hour
-- HH:MM). The opt-out stays notifications.workoutReminders. Otherwise unchanged from 20261203090000_mb1_identity_hardening.sql.
create or replace function private.update_preferences(p jsonb) returns public.profiles language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); extra jsonb; valid boolean; result public.profiles;
begin
 if uid is null or not private.member_active() then raise exception 'Active account required' using errcode = '42501'; end if;
 valid := p is not null and jsonb_typeof(p) = 'object'
  and (select count(*) = 0 from jsonb_each(p) e where e.key not in
    ('locale', 'weightUnit', 'lengthUnit', 'timezone', 'theme', 'restSeconds', 'sound', 'haptics', 'dashboardOrder', 'loggerFields', 'notifications', 'reminderDays', 'reminderTime') or jsonb_typeof(e.value) = 'null')
  and (not p ? 'locale' or p->>'locale' in ('en', 'hi')) and (not p ? 'weightUnit' or p->>'weightUnit' in ('kg', 'lb'))
  and (not p ? 'lengthUnit' or p->>'lengthUnit' in ('cm', 'in'))
  and (not p ? 'timezone' or (jsonb_typeof(p->'timezone') = 'string' and exists (select 1 from pg_timezone_names where name = p->>'timezone')))
  and (not p ? 'theme' or p->>'theme' in ('system', 'dark', 'light'))
  and (not p ? 'restSeconds' or (jsonb_typeof(p->'restSeconds') = 'number' and (p->>'restSeconds')::numeric between 0 and 900 and (p->>'restSeconds')::numeric % 1 = 0))
  and (not p ? 'sound' or jsonb_typeof(p->'sound') = 'boolean') and (not p ? 'haptics' or jsonb_typeof(p->'haptics') = 'boolean')
  and (not p ? 'dashboardOrder' or (jsonb_typeof(p->'dashboardOrder') = 'array' and jsonb_array_length(p->'dashboardOrder') <= 20
    and (select coalesce(bool_and(jsonb_typeof(e) = 'string' and e #>> '{}' ~ '^[a-z][a-z_]{0,39}$'), true) and count(distinct e) = count(*) from jsonb_array_elements(p->'dashboardOrder') e)))
  and (not p ? 'loggerFields' or (jsonb_typeof(p->'loggerFields') = 'array' and jsonb_array_length(p->'loggerFields') <= 4
    and (select coalesce(bool_and(jsonb_typeof(e) = 'string' and e #>> '{}' in ('rpe', 'rir', 'notes', 'tempo')), true) and count(distinct e) = count(*) from jsonb_array_elements(p->'loggerFields') e)))
  and (not p ? 'notifications' or (jsonb_typeof(p->'notifications') = 'object'
    and (select count(*) = 0 from jsonb_each(p->'notifications') n where n.key not in ('workoutReminders', 'restTimer', 'gymUpdates') or jsonb_typeof(n.value) <> 'boolean')))
  and (not p ? 'reminderDays' or (jsonb_typeof(p->'reminderDays') = 'array' and jsonb_array_length(p->'reminderDays') <= 7
    and (select coalesce(bool_and(jsonb_typeof(e) = 'number' and e #>> '{}' in ('1', '2', '3', '4', '5', '6', '7')), true) and count(distinct e) = count(*) from jsonb_array_elements(p->'reminderDays') e)))
  and (not p ? 'reminderTime' or (jsonb_typeof(p->'reminderTime') = 'string' and p->>'reminderTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));
 if not coalesce(valid, false) then raise exception 'Invalid preferences' using errcode = '22023'; end if;
 extra := p - 'locale' - 'weightUnit' - 'lengthUnit' - 'timezone' - 'notifications';
 update public.profiles set locale = coalesce(p->>'locale', locale), weight_unit = coalesce(p->>'weightUnit', weight_unit),
   length_unit = coalesce(p->>'lengthUnit', length_unit), timezone = coalesce(p->>'timezone', timezone),
   preferences = (preferences || extra) || case when p ? 'notifications'
     then jsonb_build_object('notifications', coalesce(preferences->'notifications', '{}'::jsonb) || (p->'notifications')) else '{}'::jsonb end,
   updated_at = now()
  where id = uid returning * into result;
 return result;
end $$;
