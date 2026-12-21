-- G20.api part 2: the sweeps, the claim-time reminder gate, the read routes and the alert commands (PRD 13.1, 14.2, 15.2, 23.3; AC10, AC11,
-- AC36, AC41).
--   gym_renewal_sweep_v1     plans and queues the renewal reminders       service role only (a scheduler; the clock is a parameter)
--   gym_alert_sweep_v1       raises absence and praise alerts             service role only
--   gym_renewal_reminders_v1 the reminders of a term and their state      owner, manager
--   gym_calls_v1             Today's calls: renewals, absence, praise     owner, manager
--   gym_coverage_v1          coverage days                                owner, manager
--   gym_alert_precision_v1   evidence-based absence precision             owner, manager
--   gym_alert_command_v1     coverage.mark, alert.outcome, alert.snooze, alert.resolve   owner, manager
-- The messaging adapter (G18.api) does the sending: a reminder is one dispatch with a key that names gym, member, membership, purpose and
-- offset. message_claim gains one gate for scheduled reminders (never outside 09:00 to 20:00 gym time, never on a later day, never when the
-- term was renewed, cancelled, archived or frozen); every other line of message_claim is unchanged.

-- 1. Helpers.
-- The last p_count open dates before a day, oldest first. p_days are day-of-week numbers, 0 Sunday (gyms.opening_days).
create function private.gym_open_dates(p_today date,p_days integer[],p_count integer) returns date[] language sql immutable set search_path='' as $$
 select coalesce(array_agg(x.d order by x.d),array[]::date[]) from (select p_today-n as d from generate_series(1,90) n where extract(dow from p_today-n)::integer=any(p_days) order by n limit p_count) x
$$;
-- Why a reminder no longer applies to a term, in the order they are checked. CANCELLED and RENEWED are final; ARCHIVED and FROZEN are judged
-- on the day the reminder is due.
create function private.renewal_invalid(p_ms public.gym_memberships,p_mem public.gym_members,p_on date) returns text language sql stable security definer set search_path='' as $$
 select case
  when p_ms.cancelled_on is not null then 'CANCELLED'
  when exists(select 1 from public.gym_memberships o where o.gym_id=p_ms.gym_id and o.member_id=p_ms.member_id and o.id<>p_ms.id and o.cancelled_on is null and o.ends_on>p_ms.ends_on) then 'RENEWED'
  when p_mem.archived then 'ARCHIVED'
  when exists(select 1 from public.gym_freezes f where f.gym_id=p_ms.gym_id and f.member_id=p_ms.member_id and f.status='approved' and p_on>=f.starts_on and p_on<least(f.ends_on,coalesce(f.ended_early_on,f.ends_on))) then 'FROZEN'
 end
$$;
-- Participation-eligible counting days (the latest eligibility version decides) in a date range.
create function private.gym_eligible_days(p_gym uuid,p_member uuid,p_from date,p_to date) returns integer language sql stable security definer set search_path='' as $$
 select count(*)::integer from private.gym_visit_days d join private.gym_visit_eligibility e on e.visit_id=d.visit_id and e.version=(select max(z.version) from private.gym_visit_eligibility z where z.visit_id=d.visit_id)
  where d.gym_id=p_gym and d.member_id=p_member and d.local_date between p_from and p_to and e.eligible
$$;
-- Consecutive closed weeks (Monday to Sunday) of at least three eligible days, counted back from p_last_week (a Monday).
create function private.gym_streak_weeks(p_gym uuid,p_member uuid,p_last_week date) returns integer language plpgsql stable security definer set search_path='' as $$
declare n integer:=0;w date:=p_last_week;
begin
 while n<60 and private.gym_eligible_days(p_gym,p_member,w,w+6)>=3 loop n:=n+1;w:=w-7; end loop;
 return n;
end $$;

-- 2. The renewal sweep for one gym. At the injected instant, in the gym's zone: plan the four reminders of every term whose last included date is
-- within the horizon (3 days ago to 7 days ahead); move unsent reminders when the end date moved; void or suppress the ones that no longer
-- apply; skip the ones whose day has passed (never sent late); and on the due day, from 10:00 to just before 20:00, queue each once.
create function private.renewal_sweep_gym(p_gym uuid,p_now timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.gyms;today date;lt time;m record;o integer;rem private.renewal_reminders;ms public.gym_memberships;mem public.gym_members;d private.message_dispatches;
 tpl private.message_templates;term text;inv text;res jsonb;did uuid;new_due date;
 planned integer:=0;queued integer:=0;rescheduled integer:=0;skipped integer:=0;suppressed integer:=0;voided integer:=0;refused integer:=0;
begin
 select * into g from public.gyms where id=p_gym and closed_at is null and offboarded_at is null;
 if not found then return jsonb_build_object('planned',0,'queued',0,'rescheduled',0,'skipped',0,'suppressed',0,'voided',0,'refused',0); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_gym::text,1));
 today:=(p_now at time zone g.timezone)::date;lt:=(p_now at time zone g.timezone)::time;
 for m in select x.id,x.member_id,x.ends_on from public.gym_memberships x join public.gym_members b on b.gym_id=x.gym_id and b.id=x.member_id
   where x.gym_id=p_gym and x.cancelled_on is null and not b.archived and x.ends_on-1 between today-3 and today+7
    and not exists(select 1 from public.gym_memberships o2 where o2.gym_id=x.gym_id and o2.member_id=x.member_id and o2.id<>x.id and o2.cancelled_on is null and o2.ends_on>x.ends_on) loop
  foreach o in array array[-7,-3,0,3] loop
   insert into private.renewal_reminders(gym_id,member_id,membership_id,offset_days,last_included,due_date) values(p_gym,m.member_id,m.id,o,m.ends_on-1,private.renewal_due(m.ends_on,o)) on conflict do nothing;
   if found then planned:=planned+1; end if;
  end loop;
 end loop;
 -- An offset that was skipped or voided for a reason that can pass (its day had passed, the member was archived or frozen, the message was
 -- refused) is planned again when the end date moved: it was never sent, so it follows the new date like any unsent offset.
 update private.renewal_reminders r set state='planned',reason=null from public.gym_memberships x
  where r.gym_id=p_gym and r.state in ('skipped','void') and r.dispatch_id is null and r.reason in ('PAST_DUE','ARCHIVED','FROZEN','MESSAGE_REFUSED')
   and x.id=r.membership_id and x.cancelled_on is null and r.last_included<>x.ends_on-1;
 for rem in select * from private.renewal_reminders where gym_id=p_gym and state='planned' order by due_date,membership_id,offset_days for update loop
  select * into ms from public.gym_memberships where id=rem.membership_id;
  select * into mem from public.gym_members where id=rem.member_id and gym_id=p_gym;
  d:=null;
  if rem.dispatch_id is not null then select * into d from private.message_dispatches where id=rem.dispatch_id for update; end if;
  if d.id is not null and d.status<>'queued' then continue; end if;
  inv:=private.renewal_invalid(ms,mem,today);
  term:=case when inv in ('CANCELLED','RENEWED') then inv end;
  if term is not null then
   if d.id is not null then update private.message_dispatches set status='suppressed',reason=term where id=d.id;suppressed:=suppressed+1;
   else update private.renewal_reminders set state='void',reason=term where gym_id=rem.gym_id and member_id=rem.member_id and membership_id=rem.membership_id and offset_days=rem.offset_days;voided:=voided+1; end if;
   continue;
  end if;
  if rem.last_included<>ms.ends_on-1 then
   new_due:=private.renewal_due(ms.ends_on,rem.offset_days);
   update private.renewal_reminders set last_included=ms.ends_on-1,due_date=new_due,schedule_version=schedule_version+1
    where gym_id=rem.gym_id and member_id=rem.member_id and membership_id=rem.membership_id and offset_days=rem.offset_days returning * into rem;
   rescheduled:=rescheduled+1;
   if d.id is not null then
    select * into tpl from private.message_templates t where t.purpose=d.purpose and t.language=d.template_language and t.version=d.template_version;
    update private.message_dispatches set run_after=private.renewal_run_at(new_due,g.timezone),
     body=private.message_render(tpl.body,tpl.variables,jsonb_build_object('gym_name',g.name,'end_date',to_char(ms.ends_on-1,'FMDD FMMonth YYYY'))) where id=d.id;
   end if;
  end if;
  if rem.due_date<today then
   if d.id is not null then update private.message_dispatches set status='suppressed',reason='PAST_DUE' where id=d.id;suppressed:=suppressed+1;
   else update private.renewal_reminders set state='skipped',reason='PAST_DUE' where gym_id=rem.gym_id and member_id=rem.member_id and membership_id=rem.membership_id and offset_days=rem.offset_days;skipped:=skipped+1; end if;
  elsif d.id is null and rem.due_date=today and lt>=time '10:00' and lt<time '20:00' then
   if inv is not null then
    update private.renewal_reminders set state='void',reason=inv where gym_id=rem.gym_id and member_id=rem.member_id and membership_id=rem.membership_id and offset_days=rem.offset_days;voided:=voided+1;
   else
    begin
     res:=private.message_enqueue(p_gym,rem.member_id,'renewal','en',jsonb_build_object('gym_name',g.name,'end_date',to_char(rem.last_included,'FMDD FMMonth YYYY')),
      p_gym::text||'/'||rem.member_id::text||'/'||rem.membership_id::text||'/renewal/'||rem.offset_days::text);
     did:=(res->>'id')::uuid;
     update private.message_dispatches set run_after=private.renewal_run_at(rem.due_date,g.timezone) where id=did and status='queued';
     update private.renewal_reminders set dispatch_id=did where gym_id=rem.gym_id and member_id=rem.member_id and membership_id=rem.membership_id and offset_days=rem.offset_days;
     if exists(select 1 from private.message_dispatches x where x.id=did and x.status='queued') and not (res->>'duplicate')::boolean then queued:=queued+1; end if;
    exception when sqlstate '42501' or sqlstate 'PT422' or sqlstate 'PT404' or sqlstate 'PT423' or sqlstate 'PT409' or sqlstate '22023' then
     -- A message the adapter refuses (purpose guard, no template, unusable text) is recorded on the reminder, never skipped silently and never a reason
     -- to stop the sweep. Any other error (a deadlock, a lock timeout) is not caught here: it rolls this gym back and the next sweep retries.
     update private.renewal_reminders set state='void',reason='MESSAGE_REFUSED' where gym_id=rem.gym_id and member_id=rem.member_id and membership_id=rem.membership_id and offset_days=rem.offset_days;refused:=refused+1;
    end;
   end if;
  end if;
 end loop;
 return jsonb_build_object('planned',planned,'queued',queued,'rescheduled',rescheduled,'skipped',skipped,'suppressed',suppressed,'voided',voided,'refused',refused);
end $$;

create function private.renewal_sweep(p_now timestamptz,p_gym uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;one jsonb;total jsonb:=jsonb_build_object('gyms',0,'planned',0,'queued',0,'rescheduled',0,'skipped',0,'suppressed',0,'voided',0,'refused',0,'failedGyms',0);k text;
begin
 if p_now is null then raise exception 'A sweep needs a clock' using errcode='22023'; end if;
 for gid in select id from public.gyms where (p_gym is null or id=p_gym) and closed_at is null and offboarded_at is null order by id loop
  begin
   one:=private.renewal_sweep_gym(gid,p_now);
  exception when others then
   -- One gym's failure rolls back that gym only (and releases its lock); the others are still swept and the failure is counted.
   raise warning 'renewal sweep failed for one gym (SQLSTATE %)',sqlstate;
   total:=jsonb_set(total,'{failedGyms}',to_jsonb((total->>'failedGyms')::integer+1));
   continue;
  end;
  for k in select jsonb_object_keys(one) loop total:=jsonb_set(total,array[k],to_jsonb((total->>k)::integer+(one->>k)::integer)); end loop;
  total:=jsonb_set(total,'{gyms}',to_jsonb((total->>'gyms')::integer+1));
 end loop;
 return total;
end $$;

-- 3. The claim-time gate for a scheduled reminder: null to send; DEFER to leave it queued; otherwise the reason to suppress it. A dispatch
-- with no reminder row (an ordinary renewal message) is not gated. The window is the one the PRD names, [09:00, 20:00) gym time.
create function private.renewal_gate(p_dispatch uuid,p_now timestamptz) returns text language plpgsql stable security definer set search_path='' as $$
declare rem private.renewal_reminders;ms public.gym_memberships;mem public.gym_members;g public.gyms;ld date;inv text;dsp private.message_dispatches;
begin
 select * into rem from private.renewal_reminders where dispatch_id=p_dispatch;
 if not found then return null; end if;
 select * into ms from public.gym_memberships where id=rem.membership_id;
 select * into mem from public.gym_members where id=rem.member_id and gym_id=rem.gym_id;
 select * into g from public.gyms where id=rem.gym_id;
 ld:=(p_now at time zone g.timezone)::date;
 inv:=private.renewal_invalid(ms,mem,ld);
 if inv is not null then return inv; end if;
 select * into dsp from private.message_dispatches where id=p_dispatch;
 if mem.phone is distinct from dsp.recipient then return 'PHONE_CHANGED'; end if;
 if rem.last_included<>ms.ends_on-1 then return 'DEFER'; end if;
 if ld>rem.due_date then return 'PAST_DUE'; end if;
 if ld<rem.due_date or not private.renewal_window_open(g.timezone,p_now) then return 'DEFER'; end if;
 return null;
end $$;

-- message_claim as G18.api wrote it, plus the gate after the opt-out check (the added lines are marked).
create or replace function private.message_claim(p_worker text,p_limit integer default 10) returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.message_dispatches;t private.message_templates;claimed jsonb:='[]'::jsonb;verdict text;
begin
 if p_worker is null or length(p_worker) not between 1 and 100 or p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid claim' using errcode='22023'; end if;
 update private.message_dispatches set status='held',reason='WORKER_LOST',held_at=now() where status='dispatching' and dispatched_at<=now()-interval '5 minutes';
 for d in select * from private.message_dispatches where status='queued' and run_after<=now() order by run_after,created_at,id for update skip locked limit p_limit loop
  select * into t from private.message_templates where purpose=d.purpose and language=d.template_language and version=d.template_version;
  begin
   perform private.message_purpose_guard(d.purpose,t.class,d.recipient_source);
  exception when insufficient_privilege then
   update private.message_dispatches set status='failed',reason='PURPOSE_REFUSED',failed_at=now() where id=d.id;
   continue;
  end;
  if exists(select 1 from public.gyms g where g.id=d.gym_id and (g.offboarded_at is not null or g.closed_at is not null)) then
   update private.message_dispatches set status='cancelled',reason='GYM_OFFBOARDED' where id=d.id;
   continue;
  end if;
  if d.purpose<>'invite' and d.member_id is not null and not private.gym_utility_allowed(d.gym_id,d.member_id) then
   update private.message_dispatches set status='suppressed',reason='OPTED_OUT' where id=d.id;
   continue;
  end if;
  -- G20.api: a scheduled renewal reminder is sent only inside its window and only while it still applies.
  if d.purpose='renewal' then
   verdict:=private.renewal_gate(d.id,now());
   if verdict='DEFER' then
    update private.message_dispatches set run_after=now()+interval '15 minutes' where id=d.id;
    continue;
   end if;
   if verdict is not null then
    update private.message_dispatches set status='suppressed',reason=verdict where id=d.id;
    continue;
   end if;
  end if;
  if d.attempts>=d.max_attempts then
   update private.message_dispatches set status='failed',reason='RETRIES_EXHAUSTED',failed_at=now() where id=d.id;
   continue;
  end if;
  update private.message_dispatches set status='dispatching',attempts=attempts+1,dispatch_id=coalesce(dispatch_id,gen_random_uuid()),dispatched_at=now() where id=d.id returning * into d;
  claimed:=claimed||jsonb_build_array(jsonb_build_object('id',d.id,'dispatchId',d.dispatch_id,'to',d.recipient,'body',d.body,'channel',d.channel,'providerTemplateId',t.provider_template_id,'attempt',d.attempts));
 end loop;
 return claimed;
end $$;

-- 4. The alert sweep for one gym (PRD 15.2): reopen expired snoozes, close absence alerts of members who came in since, raise absence alerts for
-- the last seven OPEN dates, and raise the weekly praise and streak milestones. Operational tables only.
create function private.alert_sweep_gym(p_gym uuid,p_now timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.gyms;today date;od date[];ws date;we date;c_complete integer;c_partial integer;c_unknown integer;r record;prior integer;conf jsonb;wk date;lw date;n integer;ins integer;
 created integer:=0;closed integer:=0;reopened integer:=0;
begin
 select * into g from public.gyms where id=p_gym and closed_at is null and offboarded_at is null;
 if not found then return jsonb_build_object('created',0,'closed',0,'reopened',0); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_gym::text,1));
 today:=(p_now at time zone g.timezone)::date;
 update private.gym_alerts set status='open',snoozed_until=null where gym_id=p_gym and status='snoozed' and snoozed_until<=p_now;
 get diagnostics reopened=row_count;
 update private.gym_alerts a set status='resolved',snoozed_until=null,closed_reason='visited_since' where a.gym_id=p_gym and a.rule='absence' and a.status<>'resolved'
  and exists(select 1 from private.gym_visit_days d where d.gym_id=a.gym_id and d.member_id=a.member_id and d.local_date>=a.period_start and d.local_date<=today);
 get diagnostics closed=row_count;
 od:=private.gym_open_dates(today,g.opening_days,7);
 if cardinality(od)=7 then
  ws:=od[1];we:=od[7];
  select count(*) filter(where state='complete')::integer,count(*) filter(where state='partial')::integer into c_complete,c_partial from private.gym_coverage_days where gym_id=p_gym and local_date=any(od);
  c_unknown:=7-c_complete-c_partial;
  for r in select m.id,(m.linked_user_id is not null) as linked from public.gym_members m where m.gym_id=p_gym and not m.archived and m.age_status='adult'
   and exists(select 1 from public.gym_memberships x where x.gym_id=p_gym and x.member_id=m.id and today>=x.starts_on and today<x.ends_on and (x.cancelled_on is null or today<x.cancelled_on))
   and not exists(select 1 from public.gym_freezes f where f.gym_id=p_gym and f.member_id=m.id and f.status='approved' and today>=f.starts_on and today<least(f.ends_on,coalesce(f.ended_early_on,f.ends_on)))
   and (select min(x.starts_on) from public.gym_memberships x where x.gym_id=p_gym and x.member_id=m.id and x.cancelled_on is null)<=today-14
   and not exists(select 1 from private.gym_visit_days d where d.gym_id=p_gym and d.member_id=m.id and d.local_date between ws and today)
   and not exists(select 1 from private.gym_alerts a where a.gym_id=p_gym and a.member_id=m.id and a.rule='absence' and (a.status<>'resolved' or a.period_end>=ws)) loop
   select count(*)::integer into prior from private.gym_visit_days d where d.gym_id=p_gym and d.member_id=r.id and d.local_date between ws-14 and ws-1;
   conf:=private.absence_confidence(g.coverage_mode,r.linked,c_complete,c_partial,c_unknown,prior);
   if (conf->>'considered')::boolean then
    insert into private.gym_alerts(gym_id,member_id,rule,period_start,period_end,confidence,confidence_reasons,created_at)
     values(p_gym,r.id,'absence',ws,we,conf->>'confidence',array(select jsonb_array_elements_text(conf->'reasons')),p_now) on conflict do nothing;
    get diagnostics ins=row_count;created:=created+ins;
   end if;
  end loop;
 end if;
 wk:=date_trunc('week',today::timestamp)::date;lw:=wk-7;
 for r in select distinct d.member_id from private.gym_visit_days d join public.gym_members mm on mm.gym_id=d.gym_id and mm.id=d.member_id and not mm.archived where d.gym_id=p_gym and d.local_date between lw and today loop
  if private.gym_eligible_days(p_gym,r.member_id,wk,wk+6)>=3 then
   insert into private.gym_alerts(gym_id,member_id,rule,period_start,period_end,confidence,created_at) values(p_gym,r.member_id,'praise_weekly',wk,wk+6,'not_applicable',p_now) on conflict do nothing;
   get diagnostics ins=row_count;created:=created+ins;
  end if;
  if private.gym_eligible_days(p_gym,r.member_id,lw,lw+6)>=3 then
   n:=private.gym_streak_weeks(p_gym,r.member_id,lw);
   if n=any(array[2,4,8,12,26,52]) then
    insert into private.gym_alerts(gym_id,member_id,rule,period_start,period_end,confidence,milestone,created_at) values(p_gym,r.member_id,'praise_streak',lw,lw+6,'not_applicable',n,p_now) on conflict do nothing;
    get diagnostics ins=row_count;created:=created+ins;
   end if;
  end if;
 end loop;
 return jsonb_build_object('created',created,'closed',closed,'reopened',reopened);
end $$;

create function private.alert_sweep(p_now timestamptz,p_gym uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;one jsonb;created integer:=0;closed integer:=0;reopened integer:=0;gyms integer:=0;failed integer:=0;
begin
 if p_now is null then raise exception 'A sweep needs a clock' using errcode='22023'; end if;
 for gid in select id from public.gyms where (p_gym is null or id=p_gym) and closed_at is null and offboarded_at is null order by id loop
  begin
   one:=private.alert_sweep_gym(gid,p_now);
  exception when others then
   raise warning 'alert sweep failed for one gym (SQLSTATE %)',sqlstate;
   failed:=failed+1;
   continue;
  end;
  created:=created+(one->>'created')::integer;closed:=closed+(one->>'closed')::integer;reopened:=reopened+(one->>'reopened')::integer;gyms:=gyms+1;
 end loop;
 return jsonb_build_object('gyms',gyms,'created',created,'closed',closed,'reopened',reopened,'failedGyms',failed);
end $$;

-- 5. Reads. Owner and manager only. Every answer is ids, dates, counts and codes: no name, no number, no note, no message text.
create function private.gym_renewal_reminders(p_gym uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);tz text;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 if p_member is not null and not exists(select 1 from public.gym_members m where m.id=p_member and m.gym_id=p_gym) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select timezone into tz from public.gyms where id=p_gym;
 return jsonb_build_object('reminders',coalesce((select jsonb_agg(jsonb_build_object('memberId',r.member_id,'membershipId',r.membership_id,'offsetDays',r.offset_days,'lastIncluded',r.last_included,'dueDate',r.due_date,
   'runAfter',coalesce(d.run_after,private.renewal_run_at(r.due_date,tz)),'scheduleVersion',r.schedule_version,'status',coalesce(d.status,r.state),'reason',coalesce(d.reason,r.reason))
   order by r.due_date,r.member_id,r.membership_id,r.offset_days)
  from private.renewal_reminders r left join private.message_dispatches d on d.id=r.dispatch_id where r.gym_id=p_gym and (p_member is null or r.member_id=p_member)),'[]'::jsonb));
end $$;

create function private.alert_json(a private.gym_alerts,p_days integer[]) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',a.id,'memberId',a.member_id,'rule',a.rule,'ruleVersion',a.rule_version,'periodStart',a.period_start,'periodEnd',a.period_end,'confidence',a.confidence,
  'confidenceReasons',to_jsonb(a.confidence_reasons),
  'coverageGaps',case when a.rule='absence' then coalesce((select jsonb_agg(x.d order by x.d) from (select dd::date as d from generate_series(a.period_start::timestamp,a.period_end::timestamp,interval '1 day') dd
    where extract(dow from dd)::integer=any(p_days) and not exists(select 1 from private.gym_coverage_days c where c.gym_id=a.gym_id and c.local_date=dd::date and c.state='complete')) x),'[]'::jsonb) else '[]'::jsonb end,
  'contactAllowed',private.gym_utility_allowed(a.gym_id,a.member_id),'milestone',a.milestone,'status',case when a.status='snoozed' and a.snoozed_until<=now() then 'open' else a.status end,'snoozedUntil',a.snoozed_until,'closedReason',a.closed_reason,'createdAt',a.created_at,
  'latestOutcome',(select jsonb_build_object('disposition',o.disposition,'verification',o.verification,'basis',o.basis,'at',o.created_at) from private.gym_alert_outcomes o where o.alert_id=a.id order by o.created_at desc,o.id desc limit 1))
$$;

create function private.gym_calls(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);g public.gyms;today date;od date[];
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 select * into g from public.gyms where id=p_gym;
 today:=(now() at time zone g.timezone)::date;
 od:=private.gym_open_dates(today,g.opening_days,7);
 return jsonb_build_object('asOf',today,
  'coverage',jsonb_build_object('mode',g.coverage_mode,'days',coalesce((select jsonb_agg(jsonb_build_object('date',x,'state',(select c.state from private.gym_coverage_days c where c.gym_id=p_gym and c.local_date=x)) order by x) from unnest(od) x),'[]'::jsonb)),
  'overdueRenewals',coalesce((select jsonb_agg(jsonb_build_object('memberId',x.member_id,'membershipId',x.id,'lastIncluded',x.ends_on-1,'daysOverdue',today-(x.ends_on-1),'contactAllowed',private.gym_utility_allowed(p_gym,x.member_id)) order by x.ends_on desc,x.id)
    from public.gym_memberships x join public.gym_members b on b.gym_id=x.gym_id and b.id=x.member_id
    where x.gym_id=p_gym and x.cancelled_on is null and not b.archived and x.ends_on-1<today and x.ends_on-1>=today-60
     and not exists(select 1 from public.gym_memberships o2 where o2.gym_id=x.gym_id and o2.member_id=x.member_id and o2.id<>x.id and o2.cancelled_on is null and o2.ends_on>x.ends_on)),'[]'::jsonb),
  'absenceHigh',coalesce((select jsonb_agg(private.alert_json(a,g.opening_days) order by a.period_end desc,a.id) from private.gym_alerts a where a.gym_id=p_gym and a.rule='absence' and a.confidence='high' and (a.status='open' or (a.status='snoozed' and a.snoozed_until<=now()))),'[]'::jsonb),
  'absenceLow',coalesce((select jsonb_agg(private.alert_json(a,g.opening_days) order by a.period_end desc,a.id) from private.gym_alerts a where a.gym_id=p_gym and a.rule='absence' and a.confidence='low' and (a.status='open' or (a.status='snoozed' and a.snoozed_until<=now()))),'[]'::jsonb),
  'praise',coalesce((select jsonb_agg(private.alert_json(a,g.opening_days) order by a.period_end desc,a.id) from private.gym_alerts a where a.gym_id=p_gym and a.rule in ('praise_weekly','praise_streak') and (a.status='open' or (a.status='snoozed' and a.snoozed_until<=now()))),'[]'::jsonb));
end $$;

create function private.gym_coverage(p_gym uuid,p_days integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);g public.gyms;today date;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 if p_days is null or p_days not between 1 and 90 then raise exception 'Coverage is read for 1 to 90 days' using errcode='PT422',hint='coverage_days'; end if;
 select * into g from public.gyms where id=p_gym;
 today:=(now() at time zone g.timezone)::date;
 return jsonb_build_object('mode',g.coverage_mode,'days',coalesce((select jsonb_agg(jsonb_build_object('date',d::date,'open',extract(dow from d)::integer=any(g.opening_days),'state',c.state) order by d)
  from generate_series((today-p_days)::timestamp,(today-1)::timestamp,interval '1 day') d left join private.gym_coverage_days c on c.gym_id=p_gym and c.local_date=d::date),'[]'::jsonb));
end $$;

-- One confidence segment of the precision read. The latest outcome of each alert decides; an alert counts as resolved when that outcome is a
-- contact attempt (anything but not_contacted); precision uses verified outcomes only and unknown is counted apart.
create function private.alert_segment(p_gym uuid,p_confidence text,p_from date,p_to date,p_tz text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('alerts',s.n,'verifiedAbsence',s.va,'verifiedFalseAlarm',s.fa,'unknown',s.u)||private.absence_precision(s.va,s.fa,s.u)
 from (select count(*)::integer n,
   (count(*) filter(where x.disp is not null and x.disp<>'not_contacted' and x.ver='verified_absence'))::integer va,
   (count(*) filter(where x.disp is not null and x.disp<>'not_contacted' and x.ver='verified_false_alarm'))::integer fa,
   (count(*) filter(where x.disp is not null and x.disp<>'not_contacted' and x.ver='unknown'))::integer u
  from (select a.id,(select o.disposition from private.gym_alert_outcomes o where o.alert_id=a.id order by o.created_at desc,o.id desc limit 1) disp,
    (select o.verification from private.gym_alert_outcomes o where o.alert_id=a.id order by o.created_at desc,o.id desc limit 1) ver
   from private.gym_alerts a where a.gym_id=p_gym and a.rule='absence' and a.confidence=p_confidence
    and (p_from is null or (a.created_at at time zone p_tz)::date>=p_from) and (p_to is null or (a.created_at at time zone p_tz)::date<=p_to)) x) s
$$;
create function private.gym_alert_precision(p_gym uuid,p_from date,p_to date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);tz text;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'The owner or a manager is required' using errcode='42501'; end if;
 if p_from is not null and p_to is not null and p_from>p_to then raise exception 'The window ends before it starts' using errcode='PT422',hint='window_invalid'; end if;
 select timezone into tz from public.gyms where id=p_gym;
 return jsonb_build_object('from',p_from,'to',p_to,'high',private.alert_segment(p_gym,'high',p_from,p_to,tz),'low',private.alert_segment(p_gym,'low',p_from,p_to,tz));
end $$;

-- 6. Commands: coverage.mark, alert.outcome, alert.snooze, alert.resolve. One route, replayed by command id like every gym command. No payload
-- carries free text: an unknown key (a note, a reason, a comment) is a 422, and a sharing, consent or assignment flag is refused before anything
-- is read (PRD 16.1).
create function private.gym_alert_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid;oid uuid;kind text;body jsonb;uid uuid:=auth.uid();scope text;g public.gyms;previous public.gym_commands;fp text:=md5(p_command::text);result jsonb;detail jsonb;
 dte date;st text;prev text;today date;aid uuid;al private.gym_alerts;disp text;ver text;bas text;refused text;days integer;oc private.gym_alert_outcomes;open_missing integer;
begin
 if not private.member_active() or jsonb_typeof(p_command)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 gid:=(p_command->>'gymId')::uuid;oid:=(p_command->>'id')::uuid;kind:=p_command->>'kind';body:=p_command->'payload';
 if gid is null or oid is null or jsonb_typeof(body)<>'object' or kind is null then raise exception 'A valid alert command is required' using errcode='PT422',hint='invalid_input'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'An owner or manager is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(p_command-'payload');
 perform private.assert_no_health_scope(body);
 if kind not in ('coverage.mark','alert.outcome','alert.snooze','alert.resolve') then raise exception 'A valid alert command is required' using errcode='PT422',hint='invalid_input'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 select * into g from public.gyms where id=gid;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 today:=(now() at time zone g.timezone)::date;
 if kind='coverage.mark' then
  if body-'date'-'state'<>'{}'::jsonb or jsonb_typeof(body->'date') is distinct from 'string' or jsonb_typeof(body->'state') is distinct from 'string' then raise exception 'A date and a state are required' using errcode='PT422',hint='invalid_input'; end if;
  dte:=private.try_date(body->>'date');st:=body->>'state';
  if dte is null or st not in ('complete','partial') then raise exception 'A date and a state of complete or partial are required' using errcode='PT422',hint='invalid_input'; end if;
  if g.coverage_mode<>'complete' then raise exception 'Coverage is verified only by a gym that captures every visit' using errcode='PT422',hint='coverage_mode_partial'; end if;
  if dte>today-1 or dte<today-60 then raise exception 'Coverage is marked for the last 60 gym-local days, not today or later' using errcode='PT422',hint='coverage_date_invalid'; end if;
  select c.state into prev from private.gym_coverage_days c where c.gym_id=gid and c.local_date=dte;
  insert into private.gym_coverage_days(gym_id,local_date,state,marked_by) values(gid,dte,st,uid)
   on conflict(gym_id,local_date) do update set state=excluded.state,marked_by=excluded.marked_by,marked_at=now();
  result:=jsonb_build_object('date',dte,'state',st,'previous',prev);detail:=result;
 elsif kind='alert.outcome' then
  if body-'alertId'-'disposition'-'verification'-'basis'<>'{}'::jsonb or jsonb_typeof(body->'alertId') is distinct from 'string' or jsonb_typeof(body->'disposition') is distinct from 'string'
   or jsonb_typeof(body->'verification') is distinct from 'string' or jsonb_typeof(body->'basis') is distinct from 'string' then raise exception 'An alert, a contact outcome, a verification and a basis are required' using errcode='PT422',hint='invalid_input'; end if;
  aid:=(body->>'alertId')::uuid;disp:=body->>'disposition';ver:=body->>'verification';bas:=body->>'basis';
  if disp not in ('not_contacted','contacted','already_attending','plans_to_return','renewed','wrong_number','declined','no_response')
   or ver not in ('verified_absence','verified_false_alarm','unknown') or bas not in ('none','member_confirmed_absence','member_confirmed_attendance','complete_capture','verified_visit') then
   raise exception 'Unknown outcome value' using errcode='PT422',hint='invalid_input';
  end if;
  select * into al from private.gym_alerts where id=aid and gym_id=gid;
  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;
  if al.rule<>'absence' then raise exception 'Outcomes are recorded for absence alerts' using errcode='PT422',hint='outcome_not_for_praise'; end if;
  refused:=private.alert_outcome_rule(disp,ver,bas);
  if refused is not null then raise exception 'This outcome contradicts its evidence' using errcode='PT422',hint=refused; end if;
  if bas='complete_capture' then
   select count(*)::integer into open_missing from generate_series(al.period_start::timestamp,al.period_end::timestamp,interval '1 day') dd
    where extract(dow from dd)::integer=any(g.opening_days) and not exists(select 1 from private.gym_coverage_days c where c.gym_id=gid and c.local_date=dd::date and c.state='complete');
   if g.coverage_mode<>'complete' or open_missing>0 then raise exception 'Capture was not complete on every open day of the evidence period' using errcode='PT422',hint='capture_not_complete'; end if;
   if exists(select 1 from private.gym_visit_days d where d.gym_id=gid and d.member_id=al.member_id and d.local_date between al.period_start and al.period_end) then raise exception 'A counting visit exists in the evidence period' using errcode='PT422',hint='visit_in_period'; end if;
  elsif bas='verified_visit' then
   if not exists(select 1 from private.gym_visit_days d join public.gym_visits v on v.id=d.visit_id where d.gym_id=gid and d.member_id=al.member_id and d.local_date between al.period_start and al.period_end and v.verification in ('staff_verified','self_verified')) then
    raise exception 'No verified visit exists in the evidence period' using errcode='PT422',hint='no_verified_visit';
   end if;
  end if;
  insert into private.gym_alert_outcomes(gym_id,alert_id,disposition,verification,basis,operation_id,created_by) values(gid,aid,disp,ver,bas,oid,uid) returning * into oc;
  result:=jsonb_build_object('outcomeId',oc.id,'alertId',aid,'disposition',disp,'verification',ver,'basis',bas,'at',oc.created_at);
  detail:=jsonb_build_object('alertId',aid,'disposition',disp,'verification',ver,'basis',bas,'outcomeId',oc.id);
 elsif kind='alert.snooze' then
  if body-'alertId'-'days'<>'{}'::jsonb or jsonb_typeof(body->'alertId') is distinct from 'string' or (body ? 'days' and (jsonb_typeof(body->'days')<>'number' or (body->>'days') !~ '^[0-9]{1,3}$')) then raise exception 'An alert and optionally 1 to 30 days are required' using errcode='PT422',hint='invalid_input'; end if;
  days:=coalesce((body->>'days')::integer,7);
  if days not between 1 and 30 then raise exception 'An alert and optionally 1 to 30 days are required' using errcode='PT422',hint='invalid_input'; end if;
  aid:=(body->>'alertId')::uuid;
  select * into al from private.gym_alerts where id=aid and gym_id=gid for update;
  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;
  if al.status='resolved' then raise exception 'A resolved alert cannot be snoozed' using errcode='PT422',hint='alert_resolved'; end if;
  update private.gym_alerts set status='snoozed',snoozed_until=now()+make_interval(days=>days) where id=aid returning * into al;
  result:=jsonb_build_object('alertId',aid,'snoozedUntil',al.snoozed_until);
  detail:=jsonb_build_object('alertId',aid,'days',days,'snoozedUntil',al.snoozed_until);
 else
  if body-'alertId'<>'{}'::jsonb or jsonb_typeof(body->'alertId') is distinct from 'string' then raise exception 'An alert is required' using errcode='PT422',hint='invalid_input'; end if;
  aid:=(body->>'alertId')::uuid;
  select * into al from private.gym_alerts where id=aid and gym_id=gid for update;
  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;
  if al.status<>'resolved' then update private.gym_alerts set status='resolved',snoozed_until=null,closed_reason='staff' where id=aid; end if;
  result:=jsonb_build_object('alertId',aid,'status','resolved');
  detail:=jsonb_build_object('alertId',aid);
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fp,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,detail);
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format then raise exception 'A valid alert command is required' using errcode='PT422',hint='invalid_input';
end $$;

-- 7. Grants. Every helper is closed to every signed-in role; the five routes are for signed-in staff (and refuse a member, a desk and a
-- stranger themselves); the two sweeps are for the service role, which is what a scheduler runs as.
revoke all on function private.gym_open_dates(date,integer[],integer),private.renewal_invalid(public.gym_memberships,public.gym_members,date),private.gym_eligible_days(uuid,uuid,date,date),
 private.gym_streak_weeks(uuid,uuid,date),private.renewal_sweep_gym(uuid,timestamptz),private.renewal_sweep(timestamptz,uuid),private.renewal_gate(uuid,timestamptz),
 private.alert_sweep_gym(uuid,timestamptz),private.alert_sweep(timestamptz,uuid),private.alert_json(private.gym_alerts,integer[]),private.alert_segment(uuid,text,date,date,text) from public,anon,authenticated;
revoke all on function private.gym_renewal_reminders(uuid,uuid),private.gym_calls(uuid),private.gym_coverage(uuid,integer),private.gym_alert_precision(uuid,date,date),private.gym_alert_command(jsonb) from public,anon;
grant execute on function private.gym_renewal_reminders(uuid,uuid),private.gym_calls(uuid),private.gym_coverage(uuid,integer),private.gym_alert_precision(uuid,date,date),private.gym_alert_command(jsonb) to authenticated;
grant execute on function private.renewal_sweep(timestamptz,uuid),private.alert_sweep(timestamptz,uuid) to service_role;

create function public.gym_renewal_reminders_v1(p_gym uuid,p_member uuid default null) returns jsonb language sql security invoker set search_path='' as $$select private.gym_renewal_reminders(p_gym,p_member)$$;
create function public.gym_calls_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_calls(p_gym)$$;
create function public.gym_coverage_v1(p_gym uuid,p_days integer default 14) returns jsonb language sql security invoker set search_path='' as $$select private.gym_coverage(p_gym,p_days)$$;
create function public.gym_alert_precision_v1(p_gym uuid,p_from date default null,p_to date default null) returns jsonb language sql security invoker set search_path='' as $$select private.gym_alert_precision(p_gym,p_from,p_to)$$;
create function public.gym_alert_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_alert_command(p_command)$$;
create function public.gym_renewal_sweep_v1(p_now timestamptz default now(),p_gym uuid default null) returns jsonb language sql security invoker set search_path='' as $$select private.renewal_sweep(p_now,p_gym)$$;
create function public.gym_alert_sweep_v1(p_now timestamptz default now(),p_gym uuid default null) returns jsonb language sql security invoker set search_path='' as $$select private.alert_sweep(p_now,p_gym)$$;
revoke all on function public.gym_renewal_reminders_v1(uuid,uuid),public.gym_calls_v1(uuid),public.gym_coverage_v1(uuid,integer),public.gym_alert_precision_v1(uuid,date,date),public.gym_alert_command_v1(jsonb),
 public.gym_renewal_sweep_v1(timestamptz,uuid),public.gym_alert_sweep_v1(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.gym_renewal_reminders_v1(uuid,uuid),public.gym_calls_v1(uuid),public.gym_coverage_v1(uuid,integer),public.gym_alert_precision_v1(uuid,date,date),public.gym_alert_command_v1(jsonb) to authenticated;
grant execute on function public.gym_renewal_sweep_v1(timestamptz,uuid),public.gym_alert_sweep_v1(timestamptz,uuid) to service_role;
