-- G20.api part 1: the state and the pure rules of attendance-based retention (PRD 13.1, 14.2, 15.2, 23.3; AC10, AC11, AC36, AC41).
--   private.gym_coverage_days    which gym-local days an owner or manager has verified as completely captured
--   private.gym_alerts           absence and praise alerts: evidence period, rule and version, confidence, status
--   private.gym_alert_outcomes   append-only contact outcomes, kept apart from the absence verification
--   private.renewal_reminders    the plan of the four renewal reminders of one term (D-7, D-3, D0, D+3)
-- Privacy decisions (H1): none of these tables holds anything a person typed. Every text column is a fixed vocabulary held by a check
-- constraint; an outcome carries no note. The lists are built from operational tables only (visits, memberships, freezes, the register
-- row's age and archive flags): nothing here reads a table that holds a member's training, nutrition, body or goal data. No signed-in
-- role can read these tables; the routes in the next migration are the only way in, and they answer owner and manager only.

-- 1. Coverage: one row per gym and gym-local date. Changing a row is audited by the command that does it (public.gym_audit).
create table private.gym_coverage_days (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 local_date date not null,
 state text not null check(state in ('complete','partial')),
 marked_by uuid not null references private.actors(id) on delete restrict,
 marked_at timestamptz not null default now(),
 primary key(gym_id,local_date)
);
alter table private.gym_coverage_days enable row level security;
revoke all on private.gym_coverage_days from public,anon,authenticated;

-- 2. Alerts. The evidence period, rule version and confidence are fixed when the alert is raised; only the status fields move.
create table private.gym_alerts (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 rule text not null check(rule in ('absence','praise_weekly','praise_streak')),
 rule_version integer not null default 1 check(rule_version>=1),
 period_start date not null,
 period_end date not null,
 confidence text not null check(confidence in ('high','low','not_applicable')),
 confidence_reasons text[] not null default '{}' check(confidence_reasons <@ array['gym_partial_mode','capture_complete','capture_partial','capture_unknown','prior_visits_ok','prior_visits_few']::text[]),
 milestone integer check(milestone is null or milestone>=2),
 status text not null default 'open' check(status in ('open','snoozed','resolved')),
 snoozed_until timestamptz,
 closed_reason text check(closed_reason in ('staff','visited_since')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(period_end>=period_start),
 check((rule='praise_streak')=(milestone is not null)),
 check((rule='absence')=(confidence in ('high','low'))),
 check((status='snoozed')=(snoozed_until is not null)),
 check((status='resolved')=(closed_reason is not null))
);
-- One alert per member, rule and period, and at most one live absence alert per member (a resolved one suppresses the same period).
create unique index gym_alerts_period on private.gym_alerts(gym_id,member_id,rule,period_start);
create unique index gym_alerts_one_live_absence on private.gym_alerts(gym_id,member_id) where rule='absence' and status<>'resolved';
create index gym_alerts_list on private.gym_alerts(gym_id,status,period_end desc);
alter table private.gym_alerts enable row level security;
revoke all on private.gym_alerts from public,anon,authenticated;
create trigger gym_alerts_touch before update on private.gym_alerts for each row execute function private.touch_updated_at();
create function private.guard_gym_alerts() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') or not exists(select 1 from public.gyms g where g.id=old.gym_id) then return old; end if;
  raise exception 'Alerts are not deleted' using errcode='42501';
 end if;
 if (to_jsonb(new)-'status'-'snoozed_until'-'closed_reason'-'updated_at')<>(to_jsonb(old)-'status'-'snoozed_until'-'closed_reason'-'updated_at') then
  raise exception 'An alert keeps its evidence period, rule and confidence' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.guard_gym_alerts() from public,anon,authenticated;
create trigger gym_alerts_guard before update or delete on private.gym_alerts for each row execute function private.guard_gym_alerts();
create trigger gym_alerts_no_truncate before truncate on private.gym_alerts for each statement execute function private.guard_g19_append_only();

-- 3. The pure rules. Each is tested against a fixture file that the TypeScript reference in packages/domain is tested against as well.
-- Which combinations of a contact outcome, an absence verification and its evidence basis are allowed (PRD 15.2). The first rule broken is
-- the answer; an unknown value is refused (fail closed).
create function private.alert_outcome_rule(p_disposition text,p_verification text,p_basis text) returns text language sql immutable set search_path='' as $$
 select case
  when p_disposition is null or p_verification is null or p_basis is null then 'invalid_input'
  when p_verification='unknown' and p_basis<>'none' then 'basis_without_verification'
  when p_verification='verified_absence' and p_basis not in ('member_confirmed_absence','complete_capture') then 'absence_needs_evidence'
  when p_verification='verified_false_alarm' and p_basis not in ('member_confirmed_attendance','verified_visit') then 'false_alarm_needs_evidence'
  when p_basis in ('member_confirmed_absence','member_confirmed_attendance') and p_disposition not in ('contacted','already_attending','plans_to_return') then 'no_member_confirmation'
  when p_disposition='already_attending' and p_verification='verified_absence' then 'contradiction'
  when p_disposition='plans_to_return' and p_verification='verified_false_alarm' then 'contradiction'
  when p_disposition='plans_to_return' and p_verification='verified_absence' and p_basis<>'member_confirmed_absence' then 'plans_to_return_needs_confirmation'
 end
$$;
revoke all on function private.alert_outcome_rule(text,text,text) from public,anon,authenticated;

create table private.gym_alert_outcomes (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 alert_id uuid not null references private.gym_alerts(id) on delete cascade,
 disposition text not null check(disposition in ('not_contacted','contacted','already_attending','plans_to_return','renewed','wrong_number','declined','no_response')),
 verification text not null check(verification in ('verified_absence','verified_false_alarm','unknown')),
 basis text not null check(basis in ('none','member_confirmed_absence','member_confirmed_attendance','complete_capture','verified_visit')),
 operation_id uuid not null,
 created_by uuid not null references private.actors(id) on delete restrict,
 created_at timestamptz not null default now(),
 check(private.alert_outcome_rule(disposition,verification,basis) is null)
);
create index gym_alert_outcomes_alert on private.gym_alert_outcomes(alert_id,created_at desc,id desc);
alter table private.gym_alert_outcomes enable row level security;
revoke all on private.gym_alert_outcomes from public,anon,authenticated;
create trigger gym_alert_outcomes_append_only before update or delete on private.gym_alert_outcomes for each row execute function private.guard_g19_append_only();
create trigger gym_alert_outcomes_no_truncate before truncate on private.gym_alert_outcomes for each statement execute function private.guard_g19_append_only();

-- 4. Renewal reminders. The key of a reminder is gym, member, membership, purpose and offset: it names no date, so a changed end date can
-- move an offset that has not been sent but can never produce a second dispatch for one that has (PRD 14.2). `dispatch_id` is set when the
-- reminder is queued; a reminder with no dispatch is `planned`, `skipped` (its day passed, never sent late) or `void` (no longer applies).
create table private.renewal_reminders (
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 membership_id uuid not null,
 offset_days smallint not null check(offset_days in (-7,-3,0,3)),
 last_included date not null,
 due_date date not null,
 schedule_version integer not null default 1 check(schedule_version>=1),
 state text not null default 'planned' check(state in ('planned','skipped','void')),
 reason text check(reason is null or reason ~ '^[A-Z][A-Z0-9_]{1,63}$'),
 dispatch_id uuid references private.message_dispatches(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(gym_id,member_id,membership_id,offset_days),
 check(due_date=last_included+offset_days),
 check((state='planned')=(reason is null)),
 check(dispatch_id is null or state='planned')
);
create unique index renewal_reminders_dispatch on private.renewal_reminders(dispatch_id) where dispatch_id is not null;
create index renewal_reminders_due on private.renewal_reminders(gym_id,state,due_date);
alter table private.renewal_reminders enable row level security;
revoke all on private.renewal_reminders from public,anon,authenticated;
create trigger renewal_reminders_touch before update on private.renewal_reminders for each row execute function private.touch_updated_at();

-- The reminder date: the LAST INCLUDED date (the stored exclusive end minus one day) plus the offset. It is derived from the stored end
-- that finance computed (private.membership_end), never recomputed from the plan.
create function private.renewal_due(p_ends_on date,p_offset integer) returns date language sql immutable set search_path='' as $$
 select p_ends_on-1+p_offset
$$;
-- The sending window is [09:00, 20:00) gym time (PRD 14.2). Reminders are queued from 10:00.
create function private.renewal_window_open(p_tz text,p_at timestamptz) returns boolean language sql stable set search_path='' as $$
 select (p_at at time zone p_tz)::time>=time '09:00' and (p_at at time zone p_tz)::time<time '20:00'
$$;
create function private.renewal_run_at(p_due date,p_tz text) returns timestamptz language sql stable set search_path='' as $$
 select (p_due+time '10:00') at time zone p_tz
$$;
revoke all on function private.renewal_due(date,integer),private.renewal_window_open(text,timestamptz),private.renewal_run_at(date,text) from public,anon,authenticated;

-- 5. Absence confidence (PRD 15.2). Input: the gym's coverage mode, whether the member is linked, how many of the seven open dates are marked
-- complete, partial or not marked at all, and the counting visits of the 14 days before the window. An app-only gym never considers an
-- unlinked member (no app visits proves nothing) and never gives high confidence.
create function private.absence_confidence(p_mode text,p_linked boolean,p_complete integer,p_partial integer,p_unknown integer,p_prior integer) returns jsonb language plpgsql immutable set search_path='' as $$
declare reasons text[]:=array[]::text[];high boolean;
begin
 if p_mode is null or p_mode not in ('partial','complete') or p_complete is null or p_partial is null or p_unknown is null or p_prior is null
  or p_complete<0 or p_partial<0 or p_unknown<0 or p_prior<0 or p_complete+p_partial+p_unknown<>7 then
  raise exception 'The coverage evidence covers seven open dates' using errcode='22023';
 end if;
 if p_mode='partial' and not coalesce(p_linked,false) then return jsonb_build_object('considered',false,'confidence',null,'reasons','[]'::jsonb); end if;
 if p_mode='partial' then reasons:=array['gym_partial_mode'];
 elsif p_complete=7 then reasons:=array['capture_complete'];
 else
  if p_partial>0 then reasons:=array_append(reasons,'capture_partial'); end if;
  if p_unknown>0 then reasons:=array_append(reasons,'capture_unknown'); end if;
 end if;
 reasons:=array_append(reasons,case when p_prior>=2 then 'prior_visits_ok' else 'prior_visits_few' end);
 high:=p_mode='complete' and p_complete=7 and p_prior>=2;
 return jsonb_build_object('considered',true,'confidence',case when high then 'high' else 'low' end,'reasons',to_jsonb(reasons));
end $$;
revoke all on function private.absence_confidence(text,boolean,integer,integer,integer,integer) from public,anon,authenticated;

-- Evidence-based precision (PRD 15.2, 23.3; AC41): verified absence over verified absence plus verified false alarm. Unknown and unresolved
-- are excluded and counted; with no verified outcome there is no precision (never an invented 0%).
create function private.absence_precision(p_absence integer,p_false_alarm integer,p_unknown integer) returns jsonb language plpgsql immutable set search_path='' as $$
declare resolved integer;verified integer;
begin
 if p_absence is null or p_false_alarm is null or p_unknown is null or p_absence<0 or p_false_alarm<0 or p_unknown<0 then
  raise exception 'Counts are not negative' using errcode='22023';
 end if;
 resolved:=p_absence+p_false_alarm+p_unknown;verified:=p_absence+p_false_alarm;
 return jsonb_build_object('resolved',resolved,
  'precision',case when verified=0 then null else jsonb_build_object('numerator',p_absence,'denominator',verified,'percentTenths',round(1000.0*p_absence/verified)::integer) end,
  'coverage',case when resolved=0 then null else jsonb_build_object('numerator',verified,'denominator',resolved) end);
end $$;
revoke all on function private.absence_precision(integer,integer,integer) from public,anon,authenticated;

-- 6. Registered for export and erasure (MB-7). These are the gym's operational records about a register row: ids, dates, codes and counts.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('gym_coverage_days','private.gym_coverage_days',null,'exclude','keep',null,null,'{}','Days a gym owner verified as fully captured: the gym, a date, a yes-or-partial state and an actor key. No member data.'),
 ('gym_alerts','private.gym_alerts',null,'exclude','keep',null,null,'{}','Operational absence and praise alerts built from visits, membership and freeze dates: a register row key, an evidence period, a rule version, a confidence and status code. No name, number, note or fitness field.'),
 ('gym_alert_outcomes','private.gym_alert_outcomes',null,'exclude','keep',null,null,'{}','Append-only contact outcomes of an alert: fixed codes for the contact result, the absence verification and its evidence basis, and an actor key. No free text.'),
 ('renewal_reminders','private.renewal_reminders',null,'exclude','keep',null,null,'{}','The plan of the four renewal reminders of one term: register row and term keys, dates and a state code. The message itself is a message dispatch.');
