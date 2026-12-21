-- G21.api part 1: owner and manager programme offers and member-owned copies (PRD 6, 16.1, 16.2; AC09, AC26). The tables, their guards and the
-- MB-7 registry rows. A gym template has numbered, immutable versions (staff-typed text, so every table here is private and closed to every
-- role: no grant, no policy; the functions of the next migration are the only way in). An offer names one version and moves pending to
-- accepted, declined or withdrawn, once. Accepting deep-copies that version into the member's own programme and records the provenance in a
-- private table keyed by the offer. No foreign key runs from the copy to the offer, the template or the gym, and the copy's programme row has
-- none to them either, so unlinking, offboarding, a template archive or a gym purge can never remove a member's copy.

-- 1. Templates and their immutable versions.
create table private.gym_programme_templates (
 id uuid primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 sort_order integer not null check(sort_order>=0),
 latest_version integer not null default 1 check(latest_version>0),
 archived boolean not null default false,
 -- Staff-only note: never in a version, never in an offer, never copied to a member.
 staff_note text not null default '' check(length(staff_note)<=500),
 created_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(gym_id,id)
);
create index gym_programme_templates_gym on private.gym_programme_templates(gym_id,sort_order,id);
alter table private.gym_programme_templates enable row level security;
revoke all on private.gym_programme_templates from public,anon,authenticated;
create trigger gym_programme_templates_touch before update on private.gym_programme_templates for each row execute function private.touch_updated_at();

create table private.gym_programme_template_versions (
 template_id uuid not null references private.gym_programme_templates(id) on delete cascade,
 version integer not null check(version>0),
 gym_id uuid not null,
 name text not null check(length(btrim(name)) between 1 and 100),
 description text not null default '' check(length(description)<=2000),
 days jsonb not null check(jsonb_typeof(days)='array' and jsonb_array_length(days) between 1 and 14),
 saved_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 primary key(template_id,version),
 unique(gym_id,template_id,version),
 foreign key(gym_id,template_id) references private.gym_programme_templates(gym_id,id) on delete cascade
);
alter table private.gym_programme_template_versions enable row level security;
revoke all on private.gym_programme_template_versions from public,anon,authenticated;

-- 2. Offers. The recipient is the account that was linked to the register row when the offer was sent.
create table private.gym_programme_offers (
 id uuid primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 recipient uuid not null references private.actors(id) on delete restrict,
 template_id uuid not null,
 template_version integer not null,
 status text not null default 'pending' check(status in ('pending','accepted','declined','withdrawn')),
 -- Why a withdrawal happened; staff see the status only (an unlink is not told to the gym beyond what the register already shows).
 reason text check(reason is null or reason in ('staff','unlinked','gym_offboarded')),
 offered_by uuid not null references private.actors(id) on delete restrict,
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.gym_members(gym_id,id) on delete cascade,
 -- The offer's gym must be the gym that owns the offered version, so no offer can name another gym's template.
 foreign key(gym_id,template_id,template_version) references private.gym_programme_template_versions(gym_id,template_id,version) on delete cascade,
 check((status='pending')=(decided_at is null)),
 check((status='withdrawn')=(reason is not null))
);
-- One live offer per register row and template.
create unique index gym_programme_offers_one_pending on private.gym_programme_offers(member_id,template_id) where status='pending';
create index gym_programme_offers_gym on private.gym_programme_offers(gym_id,created_at desc);
create index gym_programme_offers_recipient on private.gym_programme_offers(recipient,created_at desc);
alter table private.gym_programme_offers enable row level security;
revoke all on private.gym_programme_offers from public,anon,authenticated;
create trigger gym_programme_offers_touch before update on private.gym_programme_offers for each row execute function private.touch_updated_at();

-- 3. The member's own record of where a copy came from. Keyed by the offer (no foreign key to it); one copy per offer, by the primary key.
create table private.gym_programme_copies (
 offer_id uuid primary key,
 owner_id uuid not null references public.profiles(id) on delete cascade,
 programme_id uuid not null,
 gym_id uuid not null,
 gym_name text not null,
 template_id uuid not null,
 template_name text not null,
 template_version integer not null check(template_version>0),
 accepted_at timestamptz not null default now(),
 unique(programme_id),
 foreign key(owner_id,programme_id) references public.programmes(owner_id,id) on delete cascade
);
create index gym_programme_copies_owner on private.gym_programme_copies(owner_id,accepted_at desc);
alter table private.gym_programme_copies enable row level security;
revoke all on private.gym_programme_copies from public,anon,authenticated;

-- 4. Append-only offer events (sent, withdrawn, accepted, declined): who did what, never what the member does with a copy.
create table private.gym_programme_events (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 offer_id uuid not null,
 actor_id uuid not null references private.actors(id) on delete restrict,
 kind text not null check(kind in ('sent','withdrawn','accepted','declined')),
 reason text check(reason is null or reason in ('staff','unlinked','gym_offboarded')),
 created_at timestamptz not null default now()
);
create index gym_programme_events_offer on private.gym_programme_events(offer_id,created_at);
alter table private.gym_programme_events enable row level security;
revoke all on private.gym_programme_events from public,anon,authenticated;

-- 5. Guards. Versions and events are append-only; a row leaves only with its gym (the gym is gone, or closed for a year: the G18 pattern).
create function private.guard_gym_programme_append_only() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  if not exists(select 1 from public.gyms g where g.id=old.gym_id) then return old; end if;
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') then return old; end if;
 end if;
 raise exception 'Programme versions and offer events are append-only' using errcode='42501';
end $$;
revoke all on function private.guard_gym_programme_append_only() from public,anon,authenticated;
create trigger gym_programme_versions_append_only before update or delete on private.gym_programme_template_versions for each row execute function private.guard_gym_programme_append_only();
create trigger gym_programme_versions_no_truncate before truncate on private.gym_programme_template_versions for each statement execute function private.guard_gym_programme_append_only();
create trigger gym_programme_events_append_only before update or delete on private.gym_programme_events for each row execute function private.guard_gym_programme_append_only();
create trigger gym_programme_events_no_truncate before truncate on private.gym_programme_events for each statement execute function private.guard_gym_programme_append_only();

-- An offer's identity never changes, and a decided offer never changes at all (a decision is final).
create function private.guard_gym_programme_offer() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.id,new.gym_id,new.member_id,new.recipient,new.template_id,new.template_version,new.offered_by,new.created_at)
    is distinct from (old.id,old.gym_id,old.member_id,old.recipient,old.template_id,old.template_version,old.offered_by,old.created_at) then
  raise exception 'An offer keeps its identity' using errcode='42501';
 end if;
 if old.status<>'pending' and (new.status,new.reason,new.decided_at) is distinct from (old.status,old.reason,old.decided_at) then
  raise exception 'A decided offer is final' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.guard_gym_programme_offer() from public,anon,authenticated;
create trigger gym_programme_offers_guard before update on private.gym_programme_offers for each row execute function private.guard_gym_programme_offer();

-- A copy's provenance never changes once written (it leaves only with its programme or its owner).
create function private.guard_gym_programme_copy() returns trigger language plpgsql set search_path='' as $$
begin
 raise exception 'A copy''s provenance does not change' using errcode='42501';
end $$;
revoke all on function private.guard_gym_programme_copy() from public,anon,authenticated;
create trigger gym_programme_copies_guard before update on private.gym_programme_copies for each row execute function private.guard_gym_programme_copy();

-- 6. MB-7 registry. The copy is the member's own record (exported, erased with the account, before its programme at order 80). The rest are
-- the gym's records: they hold actor keys, staff-typed template text and offer states, and no personal fitness data.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('gym_programme_copies','private.gym_programme_copies','owner_id','export','purge',75,null,'{}','Where each gym programme the member accepted came from: gym, template, version and date. The copy itself is in programmes.'),
 ('gym_programme_events','private.gym_programme_events',null,'exclude','keep',null,null,'{}','Offer events (sent, withdrawn, accepted, declined): actor key and time only. Kept with the gym record.'),
 ('gym_programme_offers','private.gym_programme_offers',null,'exclude','keep',null,null,'{}','Gym programme offers: state, template version and the actor keys of the gym member and the offering staff. Kept with the gym record.'),
 ('gym_programme_template_versions','private.gym_programme_template_versions',null,'exclude','keep',null,null,'{}','Gym programme template versions: staff-typed programme text and the saving staff actor key. Never personal fitness data.'),
 ('gym_programme_templates','private.gym_programme_templates',null,'exclude','keep',null,null,'{}','Gym programme templates: order, archive flag, a staff-only note and the creating staff actor key. Never personal fitness data.');
