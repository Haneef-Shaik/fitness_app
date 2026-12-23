-- PL-10: product analytics events (PRD 23.3, 22.1; catalog in docs/operations/EVENTS.md).
-- First-party only: the events stay in this database. No third party receives anything.
--
-- What an event can hold is the privacy guard: a catalog name, a version, a random pseudonym for the account and the gym, the
-- operation ID and two times. There is no property bag and no other text column, so no name, phone, email, meal text, weight,
-- picture, health value or free text has anywhere to go.
--
-- Events are recorded by the server, inside the transaction of the command that did the thing, from the command logs. A
-- failure to record never fails that command (a logged set outlives any analytics fault). Only the two screen openings the
-- server cannot see are sent by the phone, one call each, never queued.

create table private.analytics_catalog(
 event text primary key check(event ~ '^[a-z][a-z_]{2,40}$'),
 version smallint not null check(version>=1),
 client_sent boolean not null
);
insert into private.analytics_catalog(event,version,client_sent) values
 ('signup_started',1,false),('signup_completed',1,false),('onboarding_completed',1,false),
 ('workout_started',1,false),('set_committed',1,false),('workout_finished',1,false),
 ('history_previous_opened',1,true),('meal_confirmed',1,false),
 ('analysis_started',1,false),('analysis_ready',1,false),('analysis_confirmed',1,false),('analysis_failed',1,false),
 ('paywall_opened',1,true),('purchase_verified',1,false),
 ('gym_import_completed',1,false),('invite_sent',1,false),('gym_linked',1,false),('visit_saved',1,false),
 ('payment_recorded',1,false),('freeze_decided',1,false),('programme_offer_accepted',1,false);

-- The only link between an event and an account. Deleting this row deletes the account's events.
create table private.analytics_subjects(
 user_id uuid primary key references auth.users(id) on delete cascade,
 subject_id uuid not null unique default gen_random_uuid()
);
create table private.analytics_gyms(
 gym_id uuid primary key references public.gyms(id) on delete cascade,
 subject_id uuid not null unique default gen_random_uuid()
);
create table private.analytics_events(
 id bigint generated always as identity primary key,
 event text not null references private.analytics_catalog(event),
 version smallint not null check(version>=1),
 subject_id uuid not null references private.analytics_subjects(subject_id) on delete cascade,
 gym_subject_id uuid,
 operation_id uuid not null,
 occurred_at timestamptz not null,
 recorded_at timestamptz not null default now()
);
create unique index analytics_events_once on private.analytics_events(subject_id,event,operation_id);
create index analytics_events_by_event on private.analytics_events(event,occurred_at);
create index analytics_events_recent on private.analytics_events(subject_id,recorded_at);
alter table private.analytics_catalog enable row level security;
alter table private.analytics_subjects enable row level security;
alter table private.analytics_gyms enable row level security;
alter table private.analytics_events enable row level security;
revoke all on private.analytics_catalog,private.analytics_subjects,private.analytics_gyms,private.analytics_events
 from public,anon,authenticated,service_role;

-- The one writer. False, and nothing written, for an unknown event, an account that is not an active member (being deleted or
-- erased: nothing may recreate its pseudonym), or an operation already recorded. Without an operation ID (sign-up and
-- onboarding have none) one is derived from the pseudonym (a well-formed UUID), so each is recorded once per account.
create function private.analytics_emit(p_event text,p_user uuid,p_operation uuid,p_at timestamptz default null,p_gym uuid default null)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare v smallint;subject uuid;gym uuid;
begin
 select version into v from private.analytics_catalog where event=p_event;
 if v is null or p_user is null then return false; end if;
 if not exists(select 1 from auth.users u where u.id=p_user)
   or exists(select 1 from private.actors a where a.id=p_user and (a.kind<>'member' or a.erased_at is not null))
   or exists(select 1 from public.profiles p where p.id=p_user and p.status<>'active') then
  return false;
 end if;
 insert into private.analytics_subjects(user_id) values(p_user) on conflict(user_id) do nothing;
 select subject_id into subject from private.analytics_subjects where user_id=p_user;
 if p_gym is not null then
  insert into private.analytics_gyms(gym_id) values(p_gym) on conflict(gym_id) do nothing;
  select subject_id into gym from private.analytics_gyms where gym_id=p_gym;
 end if;
 insert into private.analytics_events(event,version,subject_id,gym_subject_id,operation_id,occurred_at)
  values(p_event,v,subject,gym,coalesce(p_operation,private.derived_uuid(subject::text||':'||p_event)),least(coalesce(p_at,now()),now()))
  on conflict(subject_id,event,operation_id) do nothing;
 return found;
end $$;

-- What the triggers call. A fault here is a warning in the log (the event name and the SQLSTATE, nothing about the account)
-- and never the caller's error.
create function private.analytics_try(p_event text,p_user uuid,p_operation uuid,p_at timestamptz default null,p_gym uuid default null)
returns void language plpgsql volatile security definer set search_path='' as $$
begin
 perform private.analytics_emit(p_event,p_user,p_operation,p_at,p_gym);
exception when others then
 raise warning 'analytics: % was not recorded (%)',p_event,sqlstate;
end $$;

-- Every trigger function here catches whatever it raises while reading its row (and analytics_try what recording raises),
-- so no fault in analytics can fail the write it watches.

-- Sign-up: an account row is a sign-up started; its first confirmed address is a sign-up completed.
create function private.analytics_on_account() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.analytics_try('signup_started',new.id,null);
  if coalesce(new.email_confirmed_at,new.phone_confirmed_at) is not null then
   perform private.analytics_try('signup_completed',new.id,null);
  end if;
 elsif coalesce(old.email_confirmed_at,old.phone_confirmed_at) is null and coalesce(new.email_confirmed_at,new.phone_confirmed_at) is not null then
  perform private.analytics_try('signup_completed',new.id,null);
 end if;
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_account_created after insert on auth.users for each row execute function private.analytics_on_account();
create trigger analytics_account_confirmed after update of email_confirmed_at,phone_confirmed_at on auth.users
 for each row execute function private.analytics_on_account();

create function private.analytics_on_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.onboarding_complete and (tg_op='INSERT' or not old.onboarding_complete) then
  perform private.analytics_try('onboarding_completed',new.id,null);
 end if;
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_profile after insert or update of onboarding_complete on public.profiles
 for each row execute function private.analytics_on_profile();

-- Member commands. Only an applied command has an outcome row, and a replay adds none. The time is when the member did it
-- (a phone may sync days later), never later than now.
create function private.analytics_on_member_command() returns trigger language plpgsql security definer set search_path='' as $$
declare kind_event text;at_time timestamptz;w public.workout_sessions;
begin
 if new.kind='session.create' then
  kind_event:='workout_started';
  select started_at into at_time from public.workout_sessions where id=new.entity_id and owner_id=new.owner_id;
 elsif new.kind='set.commit' then
  kind_event:='set_committed';
  select performed_at into at_time from public.performed_sets where mutation_id=new.id and owner_id=new.owner_id;
 elsif new.kind='meal.log' then
  kind_event:='meal_confirmed';
  -- The meal's own time: a meal logged offline counts in the week it was eaten, not the week it synced.
  select consumed_at into at_time from public.meal_items where id=new.entity_id and owner_id=new.owner_id;
 elsif new.kind='session.finish' then
  select * into w from public.workout_sessions where id=new.entity_id and owner_id=new.owner_id;
  -- A discarded workout was not finished.
  if w.status='completed' then kind_event:='workout_finished'; at_time:=w.ended_at; end if;
 else
  kind_event:='meal_confirmed';
 end if;
 if kind_event is not null then perform private.analytics_try(kind_event,new.owner_id,new.id,at_time); end if;
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_member_command after insert on public.mutation_outcomes for each row
 when (new.kind in ('session.create','set.commit','session.finish','meal.log','meal.copy'))
 execute function private.analytics_on_member_command();

-- Gym commands, by staff or the member. finance.group writes one payment.record command per step, so those are counted too.
create function private.analytics_on_gym_command() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Committing a batch that is already committed writes a second command: one import is one event.
 if new.kind='import.commit' and exists(select 1 from public.gym_commands c where c.gym_id=new.gym_id and c.kind='import.commit'
     and c.id<>new.id and c.result->>'batchId'=new.result->>'batchId') then
  return null;
 end if;
 -- A visit command counts when it saved a visit (one event per command, however many): not a rejected reconciliation, a
 -- file already imported or a visit ID sent again. The visit rows carry the command ID and are written before the command.
 if new.kind like 'visit.%' and not exists(select 1 from private.gym_visit_meta m where m.gym_id=new.gym_id and m.mutation_key=new.id) then
  return null;
 end if;
 perform private.analytics_try(case new.kind
   when 'import.commit' then 'gym_import_completed' when 'invite.send' then 'invite_sent'
   when 'payment.record' then 'payment_recorded' when 'freeze.approve' then 'freeze_decided'
   when 'freeze.reject' then 'freeze_decided' else 'visit_saved' end,
  new.actor_id,new.id,null,new.gym_id);
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_gym_command after insert on public.gym_commands for each row
 when (new.kind in ('import.commit','invite.send','visit.record','visit.checkin','visit.reconcile','visit.import',
  'payment.record','freeze.approve','freeze.reject'))
 execute function private.analytics_on_gym_command();

create function private.analytics_on_gym_link() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.analytics_try('gym_linked',new.actor_id,coalesce(new.invite_id,new.id),null,new.gym_id);
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_gym_link after insert on private.gym_link_events for each row when (new.kind='invite_claimed')
 execute function private.analytics_on_gym_link();

create function private.analytics_on_programme() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.analytics_try('programme_offer_accepted',new.actor_id,new.offer_id,null,new.gym_id);
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_programme after insert on private.gym_programme_events for each row when (new.kind='accepted')
 execute function private.analytics_on_programme();

-- Food AI (AI-3): an analysis is an ai.food_analysis job that ends succeeded (a proposal is ready) or failed.
create function private.analytics_on_analysis_job() returns trigger language plpgsql security definer set search_path='' as $$
declare kind_event text;
begin
 kind_event:=case when tg_op='INSERT' then 'analysis_started' when new.status='succeeded' then 'analysis_ready'
  when new.status in ('failed','needs_attention') then 'analysis_failed' end;
 if kind_event is not null then
  perform private.analytics_try(kind_event,new.user_id,coalesce(new.operation_id,new.id));
 end if;
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
create trigger analytics_analysis_queued after insert on private.jobs for each row when (new.kind='ai.food_analysis')
 execute function private.analytics_on_analysis_job();
create trigger analytics_analysis_ended after update of status on private.jobs for each row
 when (new.kind='ai.food_analysis' and old.status is distinct from new.status)
 execute function private.analytics_on_analysis_job();

-- AI-3 saves confirmed rows without a member command, so its confirmations count here: once per operation.
create function private.analytics_ai_confirmed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.analytics_try('analysis_confirmed',new.owner_id,new.operation_id);
 perform private.analytics_try('meal_confirmed',new.owner_id,new.operation_id);
 return null;
exception when others then
 raise warning 'analytics: a % row was not read (%)',tg_table_name,sqlstate;
 return null;
end $$;
-- The confirmations table arrives with AI-3, whose migration sorts before this one. Without it there is nothing to attach to.
create function private.analytics_attach_ai() returns boolean language plpgsql security definer set search_path='' as $$
begin
 if to_regclass('private.ai_confirmations') is null then return false; end if;
 execute 'drop trigger if exists analytics_ai_confirmed on private.ai_confirmations';
 execute 'create trigger analytics_ai_confirmed after insert on private.ai_confirmations for each row execute function private.analytics_ai_confirmed()';
 return true;
end $$;
do $$ begin perform private.analytics_attach_ai(); end $$;

-- The phone's own two events. p_user is the account that opened the screen: a send that outlived a sign-out records nothing.
-- The account is always the signed-in one, the time is the server's, and one account is limited to 200 a day.
create function private.analytics_client(p_event text,p_operation uuid,p_user uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not private.member_active() then raise exception 'Active member required' using errcode='42501'; end if;
 if p_operation is null or not exists(select 1 from private.analytics_catalog where event=p_event and client_sent) then
  raise exception 'Unsupported event' using errcode='22023';
 end if;
 if p_user is distinct from uid then return false; end if;
 -- Counted and written under one per-account lock, so parallel calls cannot pass the limit together.
 perform pg_advisory_xact_lock(hashtextextended('analytics:'||uid::text,0));
 if (select count(*) from private.analytics_events e join private.analytics_subjects s on s.subject_id=e.subject_id
     join private.analytics_catalog c on c.event=e.event
     where s.user_id=uid and c.client_sent and e.recorded_at>now()-interval '1 day')>=200 then
  return false;
 end if;
 return private.analytics_emit(p_event,uid,p_operation);
end $$;

revoke all on function private.analytics_emit(text,uuid,uuid,timestamptz,uuid),private.analytics_try(text,uuid,uuid,timestamptz,uuid),
 private.analytics_on_account(),private.analytics_on_profile(),private.analytics_on_member_command(),private.analytics_on_gym_command(),
 private.analytics_on_gym_link(),private.analytics_on_programme(),private.analytics_on_analysis_job(),private.analytics_ai_confirmed(),
 private.analytics_attach_ai(),private.analytics_client(text,uuid,uuid)
 from public,anon,authenticated,service_role;
grant execute on function private.analytics_client(text,uuid,uuid) to authenticated;
create function public.analytics_record_v1(p_event text,p_operation_id uuid,p_user uuid) returns boolean
language sql volatile security invoker set search_path='' as $$select private.analytics_client(p_event,p_operation_id,p_user)$$;
revoke all on function public.analytics_record_v1(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.analytics_record_v1(text,uuid,uuid) to authenticated;

-- Erasure (MB-7): the pseudonym is purged with the account's other rows and its events go with it. Neither is in the export
-- (PRD 22.3 lists no analytics). owner_column of the events is the pseudonym they leave with.
alter table private.personal_entities drop constraint personal_entities_erase_check;
alter table private.personal_entities add constraint personal_entities_erase_check
 check(erase in ('purge','profile','auth','keep','set_null','cascade'));
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('analytics_subjects','private.analytics_subjects','user_id','exclude','purge',2,null,'{}','Random pseudonym for product measurement; purging it removes the account''s events.'),
 ('analytics_events','private.analytics_events','subject_id','exclude','cascade',null,null,'{}','Pseudonymous events with no personal field; deleted with their pseudonym.');
