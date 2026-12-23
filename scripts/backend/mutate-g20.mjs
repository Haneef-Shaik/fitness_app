import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { G20_API_URL, G20_PROJECT_ID } from './replay-g20.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G20.api. Each check breaks one guard on the disposable G20 replay (never the shared stack), runs the suite that must
// notice, and puts the guard back. Every mutation MUST name the check that has to fail through `expect`: it is MISSED unless a failing check
// name contains that text, so an unrelated `not ok` (a typo, a timeout, an earlier run's leftovers) can never pass for the guard. A function is
// compared byte for byte before and after; after each mutation a fingerprint of every G20 function (text and grants), trigger, constraint and
// private-table grant must equal the one taken before the first mutation, so a restore that drifted fails the run. Every mutation is run on a
// replay built fresh from the committed migrations and never depends on an earlier mutation or an earlier run.
//   node scripts/backend/mutate-g20.mjs <replay directory> [mutation name ...]

const fn = (name, suite, expect, signature, from, to, why) => ({
  name,
  why,
  suite,
  expect,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, suite, expect, apply, restore, why) => ({
  name,
  why,
  suite,
  expect,
  kind: 'ddl',
  apply,
  restore,
});

const DUE = 'private.renewal_due(date,integer)';
const WINDOW = 'private.renewal_window_open(text,timestamptz)';
const INVALID = 'private.renewal_invalid(public.gym_memberships,public.gym_members,date)';
const SWEEP = 'private.renewal_sweep_gym(uuid,timestamptz)';
const GATE = 'private.renewal_gate(uuid,timestamptz)';
const CLAIM = 'private.message_claim_open(text,integer)'; // PL-9 wraps the old name in a flag check
const CONF = 'private.absence_confidence(text,boolean,integer,integer,integer,integer)';
const PREC = 'private.absence_precision(integer,integer,integer)';
const RULE = 'private.alert_outcome_rule(text,text,text)';
const SEGMENT = 'private.alert_segment(uuid,text,date,date,text)';
const ALERT_SWEEP = 'private.alert_sweep_gym(uuid,timestamptz)';
const OPEN_DATES = 'private.gym_open_dates(date,integer[],integer)';
const ELIGIBLE = 'private.gym_eligible_days(uuid,uuid,date,date)';
const COMMAND = 'private.gym_alert_command(jsonb)';
const CALLS = 'private.gym_calls(uuid)';
const COVERAGE = 'private.gym_coverage(uuid,integer)';
const REMINDERS = 'private.gym_renewal_reminders(uuid,uuid)';
const PRECISION = 'private.gym_alert_precision(uuid,date,date)';
const ALERT_JSON = 'private.alert_json(private.gym_alerts,integer[])';
const ROLE_LINE = "if scope not in ('owner','manager') then raise exception";
const ROLE_OFF = 'if false then raise exception';

export const MUTATIONS = [
  // ---- renewals: the dates ----
  fn(
    'renewal-due-from-exclusive-end',
    'renewals',
    'the reminder dates follow the finance rule',
    DUE,
    'p_ends_on-1+p_offset',
    'p_ends_on+p_offset',
    'the reminder date counts from the last INCLUDED date, one day before the stored exclusive end',
  ),
  // ---- renewals: the window ----
  fn(
    'window-opens-at-0800',
    'renewals',
    'the sending window is [09:00, 20:00) gym time',
    WINDOW,
    "time '09:00'",
    "time '08:00'",
    'nothing may be sent before 09:00 gym time',
  ),
  fn(
    'window-closes-at-2100',
    'renewals',
    'the sending window is [09:00, 20:00) gym time',
    WINDOW,
    "<time '20:00'",
    "<time '21:00'",
    'nothing may be sent from 20:00 gym time',
  ),
  fn(
    'window-end-inclusive',
    'renewals',
    'the sending window is [09:00, 20:00) gym time',
    WINDOW,
    "<time '20:00'",
    "<=time '20:00'",
    '20:00:00 itself is outside the window',
  ),
  fn(
    'sweep-queues-before-ten',
    'renewals',
    'the reminder is queued from 10:00 to just before 20:00',
    SWEEP,
    "lt>=time '10:00'",
    "lt>=time '00:00'",
    'a reminder is queued from 10:00 gym time on the due date',
  ),
  fn(
    'sweep-queues-at-evening',
    'renewals',
    'the reminder is queued from 10:00 to just before 20:00',
    SWEEP,
    "and lt<time '20:00' then",
    "and lt<=time '23:59' then",
    'a reminder is not queued from 20:00 gym time',
  ),
  fn(
    'sweep-day-is-utc',
    'renewals',
    'the due date is the gym-local date, not the UTC date',
    SWEEP,
    'today:=(p_now at time zone g.timezone)::date;lt:=',
    "today:=(p_now at time zone 'UTC')::date;lt:=",
    'the due date is a gym-local date',
  ),
  fn(
    'claim-gate-not-called',
    'renewals',
    'a reminder queued earlier is not sent after 20:00 gym time',
    CLAIM,
    'verdict:=private.renewal_gate(d.id,now());',
    'verdict:=null;',
    'the claim must hold a reminder outside the window',
  ),
  fn(
    'gate-window-not-checked',
    'renewals',
    'a reminder is not sent before 09:00 gym time',
    GATE,
    "if ld<rem.due_date or not private.renewal_window_open(g.timezone,p_now) then return 'DEFER'; end if;",
    "if ld<rem.due_date then return 'DEFER'; end if;",
    'a reminder claimed before 09:00 gym time stays queued',
  ),
  fn(
    'gate-past-due-sent',
    'renewals',
    'a reminder nobody claimed on its day is suppressed at the claim of a later day',
    GATE,
    "if ld>rem.due_date then return 'PAST_DUE'; end if;",
    '',
    'a reminder is never sent on a later day',
  ),
  fn(
    'claim-defer-suppresses',
    'renewals',
    'a reminder is not sent before 09:00 gym time',
    CLAIM,
    "if verdict='DEFER' then",
    "if verdict='NEVER' then",
    'a deferred reminder stays queued for its window, it is not suppressed',
  ),
  fn(
    'claim-defer-keeps-head',
    'renewals',
    'a reminder queued earlier is not sent after 20:00 gym time',
    CLAIM,
    "update private.message_dispatches set run_after=now()+interval '15 minutes' where id=d.id;",
    'null;',
    'a deferred reminder leaves the head of the queue',
  ),
  fn(
    'gate-stale-date-sent',
    'renewals',
    'a reminder whose end date moved after it was queued is held at the claim',
    GATE,
    "if rem.last_included<>ms.ends_on-1 then return 'DEFER'; end if;",
    '',
    'a reminder for an old end date is held, never sent',
  ),
  fn(
    'gate-phone-not-rechecked',
    'renewals',
    'a phone number changed or cleared after the reminder was queued',
    GATE,
    "if mem.phone is distinct from dsp.recipient then return 'PHONE_CHANGED'; end if;",
    '',
    'a changed number is not sent to the old one',
  ),
  fn(
    'sweep-refusal-not-recorded',
    'renewals',
    'a message the adapter refuses is recorded on the reminder',
    SWEEP,
    "set state='void',reason='MESSAGE_REFUSED' where",
    "set state='void',reason='MESSAGE_REFUSED' where false and",
    'a refused message is recorded, not dropped',
  ),
  fn(
    'sweep-archived-queued',
    'renewals',
    'an archived member is voided by the sweep itself on the due day',
    SWEEP,
    "   if inv is not null then\n    update private.renewal_reminders set state='void',reason=inv",
    "   if false then\n    update private.renewal_reminders set state='void',reason=inv",
    'an archived member is voided at the sweep',
  ),
  fn(
    'sweep-skipped-not-replanned',
    'renewals',
    'an offset skipped because its day had passed follows a moved end date',
    SWEEP,
    "update private.renewal_reminders r set state='planned',reason=null from public.gym_memberships x\n  where r.gym_id=p_gym",
    "update private.renewal_reminders r set state='planned',reason=null from public.gym_memberships x\n  where false and r.gym_id=p_gym",
    'a skipped offset follows a moved end date',
  ),
  fn(
    'sweep-horizon-too-wide',
    'renewals',
    'the sweep plans a term only from 7 days before its last included date',
    SWEEP,
    'x.ends_on-1 between today-3 and today+7',
    'x.ends_on-1 between today-4 and today+8',
    'the planning horizon',
  ),
  fn(
    'sweep-fleet-failure-stops-all',
    'renewals',
    'one gym that fails does not stop the sweep of the others',
    'private.renewal_sweep(timestamptz,uuid)',
    'exception when others then',
    'exception when no_data_found then',
    'a failing gym is isolated',
  ),
  fn(
    'reminders-read-foreign-member',
    'renewals',
    'the reminder list is for the owner and a manager only',
    REMINDERS,
    'if p_member is not null and not exists(select 1 from public.gym_members m where m.id=p_member and m.gym_id=p_gym) then',
    'if false then',
    'a member of another gym is not found',
  ),
  fn(
    'sweep-past-due-not-skipped',
    'renewals',
    'a reminder missed for the whole window is skipped, never sent late',
    SWEEP,
    'if rem.due_date<today then',
    'if false then',
    'a reminder whose day passed is skipped',
  ),
  // ---- renewals: the key, replays and the dispatch link ----
  fn(
    'sweep-key-has-date',
    'renewals',
    'each due date queues exactly its own offset',
    SWEEP,
    '||rem.offset_days::text);\n     did:=',
    '||rem.offset_days::text||rem.due_date::text);\n     did:=',
    'the key names no date',
  ),
  fn(
    'sweep-dispatch-link-dropped',
    'renewals',
    'each due date queues exactly its own offset',
    SWEEP,
    'update private.renewal_reminders set dispatch_id=did where',
    'update private.renewal_reminders set dispatch_id=dispatch_id where',
    'a queued reminder is linked to its dispatch',
  ),
  // ---- renewals: a reminder that no longer applies ----
  fn(
    'invalid-renewed-ignored',
    'renewals',
    'a renewal before the claim suppresses the reminder',
    INVALID,
    "then 'RENEWED'",
    'then null',
    'a renewed term sends no reminder',
  ),
  fn(
    'invalid-cancelled-ignored',
    'renewals',
    'a cancellation, an archive and a freeze that covers the day',
    INVALID,
    "then 'CANCELLED'",
    'then null',
    'a cancelled term sends no reminder',
  ),
  fn(
    'invalid-archived-ignored',
    'renewals',
    'a cancellation, an archive and a freeze that covers the day',
    INVALID,
    "then 'ARCHIVED'",
    'then null',
    'an archived member gets no reminder',
  ),
  fn(
    'invalid-frozen-ignored',
    'renewals',
    'a cancellation, an archive and a freeze that covers the day',
    INVALID,
    "then 'FROZEN'",
    'then null',
    'a member frozen on the due day gets no reminder',
  ),
  fn(
    'sweep-renewed-not-suppressed',
    'renewals',
    'the sweep itself suppresses the unsent offsets of a renewed term',
    SWEEP,
    "term:=case when inv in ('CANCELLED','RENEWED') then inv end;",
    'term:=null;',
    'the sweep voids or suppresses the unsent offsets of a renewed or cancelled term',
  ),
  // ---- renewals: a moved end date ----
  fn(
    'sweep-end-change-not-rescheduled',
    'renewals',
    'a freeze that moves the end date reschedules',
    SWEEP,
    'if rem.last_included<>ms.ends_on-1 then\n   new_due:=',
    'if false then\n   new_due:=',
    'an unsent offset follows a moved end date',
  ),
  fn(
    'sweep-sent-offset-moved',
    'renewals',
    'a freeze that moves the end date reschedules',
    SWEEP,
    "if d.id is not null and d.status<>'queued' then continue; end if;",
    '',
    'an offset already sent is never touched',
  ),
  fn(
    'sweep-queued-not-moved',
    'renewals',
    'a queued, unclaimed reminder is moved',
    SWEEP,
    'set run_after=private.renewal_run_at(new_due,g.timezone),',
    'set run_after=run_after,',
    'a queued reminder moves with its date',
  ),
  fn(
    'reminders-read-desk',
    'renewals',
    'the reminder list is for the owner and a manager only',
    REMINDERS,
    ROLE_LINE,
    ROLE_OFF,
    'the reminder list is owner and manager only',
  ),
  // ---- alerts: the rule ----
  fn(
    'open-dates-include-today',
    'retention',
    'absence: closed days are not counted',
    OPEN_DATES,
    'generate_series(1,90) n',
    'generate_series(0,90) n',
    'the evidence period is the open dates BEFORE today',
  ),
  fn(
    'sweep-closed-days-counted',
    'retention',
    'absence: closed days are not counted',
    ALERT_SWEEP,
    'od:=private.gym_open_dates(today,g.opening_days,7);',
    'od:=private.gym_open_dates(today,array[0,1,2,3,4,5,6],7);',
    'a closed day is not an absence',
  ),
  fn(
    'sweep-short-history-included',
    'retention',
    'absence: an archived, unknown-age, frozen, short-history',
    ALERT_SWEEP,
    'x.cancelled_on is null)<=today-14',
    'x.cancelled_on is null)<=today',
    'a member needs 14 days of history',
  ),
  fn(
    'sweep-archived-included',
    'retention',
    'absence: an archived, unknown-age, frozen, short-history',
    ALERT_SWEEP,
    'where m.gym_id=p_gym and not m.archived and m.age_status',
    'where m.gym_id=p_gym and m.age_status',
    'an archived member is never alerted',
  ),
  fn(
    'sweep-frozen-included',
    'retention',
    'absence: an archived, unknown-age, frozen, short-history',
    ALERT_SWEEP,
    'f.gym_id=p_gym and f.member_id=m.id',
    'false and f.gym_id=p_gym and f.member_id=m.id',
    'a frozen member is never alerted',
  ),
  fn(
    'sweep-visited-since-not-closed',
    'retention',
    'absence: one alert per member and period',
    ALERT_SWEEP,
    'and d.local_date>=a.period_start and d.local_date<=today',
    'and false',
    'a visit since closes the alert',
  ),
  fn(
    'calls-list-snoozed',
    'retention',
    'absence: one alert per member and period',
    CALLS,
    "(a.status='open' or (a.status='snoozed' and a.snoozed_until<=now()))",
    "a.status<>'resolved'",
    'a snoozed alert leaves the list',
  ),
  // ---- alerts: confidence ----
  fn(
    'confidence-complete-not-required',
    'retention',
    'absence confidence gives the fixture answer',
    CONF,
    "high:=p_mode='complete' and p_complete=7 and p_prior>=2;",
    "high:=p_mode='complete' and p_prior>=2;",
    'high confidence needs every open date complete',
  ),
  fn(
    'confidence-prior-not-required',
    'retention',
    'absence confidence gives the fixture answer',
    CONF,
    'and p_complete=7 and p_prior>=2;',
    'and p_complete=7 and p_prior>=0;',
    'high confidence needs a pattern of attending',
  ),
  fn(
    'partial-gym-unlinked-considered',
    'retention',
    'absence: an app-only (partial) gym never infers absence',
    CONF,
    "if p_mode='partial' and not coalesce(p_linked,false) then return",
    'if false then return',
    'an app-only gym proves nothing about an unlinked member',
  ),
  // ---- alerts: praise ----
  fn(
    'praise-two-days-enough',
    'retention',
    'praise: three participation-eligible visits',
    ALERT_SWEEP,
    'private.gym_eligible_days(p_gym,r.member_id,wk,wk+6)>=3',
    'private.gym_eligible_days(p_gym,r.member_id,wk,wk+6)>=2',
    'praise needs three days',
  ),
  fn(
    'praise-ignores-eligibility',
    'retention',
    'praise: three participation-eligible visits',
    ELIGIBLE,
    'and e.eligible',
    '',
    'a visit that does not count for participation earns no praise',
  ),
  fn(
    'streak-every-week',
    'retention',
    'praise: three participation-eligible visits',
    ALERT_SWEEP,
    'n=any(array[2,4,8,12,26,52])',
    'n>=2',
    'only the milestone weeks raise a streak alert',
  ),
  // ---- precision and outcomes ----
  fn(
    'precision-counts-unknown',
    'retention',
    'AC41: ten resolved contact outcomes',
    PREC,
    'verified:=p_absence+p_false_alarm;',
    'verified:=p_absence+p_false_alarm+p_unknown;',
    'unknown never enters the denominator',
  ),
  fn(
    'precision-zero-when-nothing-verified',
    'retention',
    'AC41: unknown never moves precision',
    PREC,
    'case when verified=0 then null else',
    'case when verified=-1 then null else',
    'nothing verified is no figure, never 0%',
  ),
  fn(
    'segment-counts-not-contacted',
    'retention',
    'AC41: unknown never moves precision',
    SEGMENT,
    "x.disp<>'not_contacted' and x.ver='unknown'",
    "x.ver='unknown'",
    'not contacted is not resolved',
  ),
  fn(
    'segment-uses-first-outcome',
    'retention',
    'AC41: unknown never moves precision',
    SEGMENT,
    'order by o.created_at desc,o.id desc limit 1) ver',
    'order by o.created_at,o.id limit 1) ver',
    'the latest outcome decides',
  ),
  fn(
    'rule-contradiction-allowed',
    'retention',
    'outcomes: every refused combination answers 422',
    RULE,
    "when p_disposition='already_attending' and p_verification='verified_absence' then 'contradiction'",
    "when false then 'contradiction'",
    'attending cannot be a verified absence',
  ),
  fn(
    'outcome-capture-not-verified',
    'retention',
    'outcomes: every refused combination answers 422',
    COMMAND,
    "if g.coverage_mode<>'complete' or open_missing>0 then raise exception",
    'if false then raise exception',
    'complete capture is checked by the server',
  ),
  fn(
    'outcome-visit-not-verified',
    'retention',
    'outcomes: every refused combination answers 422',
    COMMAND,
    'if not exists(select 1 from private.gym_visit_days d join public.gym_visits v',
    'if false and not exists(select 1 from private.gym_visit_days d join public.gym_visits v',
    'a verified visit is checked by the server',
  ),
  // ---- commands and reads: who, replay, dates ----
  fn(
    'command-desk-allowed',
    'retention',
    'coverage: an owner or manager marks',
    COMMAND,
    "if scope not in ('owner','manager') then raise exception 'An owner or manager is required'",
    "if false then raise exception 'An owner or manager is required'",
    'a desk cannot mark coverage or record outcomes',
  ),
  fn(
    'command-partial-gym-marks',
    'retention',
    'coverage: an owner or manager marks',
    COMMAND,
    "if g.coverage_mode<>'complete' then raise exception 'Coverage is verified only",
    "if false then raise exception 'Coverage is verified only",
    'an app-only gym cannot claim complete coverage',
  ),
  fn(
    'coverage-future-day-allowed',
    'retention',
    'coverage: a future day, a day more than 60 days back',
    COMMAND,
    'if dte>today-1 or dte<today-60 then',
    'if dte<today-60 then',
    'today and the future cannot be marked',
  ),
  fn(
    'command-replay-ignored',
    'retention',
    'coverage: a future day, a day more than 60 days back',
    COMMAND,
    'select * into previous from public.gym_commands where id=oid;',
    'select * into previous from public.gym_commands where false;',
    'a replayed command answers from its stored result',
  ),
  fn(
    'calls-read-desk',
    'retention',
    'calls: owner and manager only',
    CALLS,
    ROLE_LINE,
    ROLE_OFF,
    'the calls are owner and manager only',
  ),
  ddl(
    'sweep-opened-to-signed-in',
    'retention',
    'the sweep is a service-role call',
    'grant execute on function private.alert_sweep(timestamptz,uuid),public.gym_alert_sweep_v1(timestamptz,uuid) to authenticated',
    'revoke all on function private.alert_sweep(timestamptz,uuid) from authenticated; revoke all on function public.gym_alert_sweep_v1(timestamptz,uuid) from authenticated',
    'the sweep stays closed to a signed-in role (the route and the function behind it)',
  ),
  // ---- hardening: tenancy, replay ownership, bounds, window edges, guards ----
  fn(
    'outcome-alert-of-another-gym',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    'select * into al from private.gym_alerts where id=aid and gym_id=gid;',
    'select * into al from private.gym_alerts where id=aid;',
    "an outcome finds only this gym's alerts",
  ),
  fn(
    'snooze-alert-of-another-gym',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    "where id=aid and gym_id=gid for update;\n  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;\n  if al.status='resolved'",
    "where id=aid for update;\n  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;\n  if al.status='resolved'",
    "a snooze finds only this gym's alerts",
  ),
  fn(
    'resolve-alert-of-another-gym',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    "where id=aid and gym_id=gid for update;\n  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;\n  if al.status<>'resolved'",
    "where id=aid for update;\n  if not found then raise exception 'Alert not found' using errcode='PT404'; end if;\n  if al.status<>'resolved'",
    "a resolve finds only this gym's alerts",
  ),
  fn(
    'replay-actor-not-checked',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    'previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp',
    'previous.gym_id<>gid or previous.input_hash<>fp',
    'another actor cannot replay a command id',
  ),
  fn(
    'replay-body-not-checked',
    'retention',
    'coverage: a future day, a day more than 60 days back',
    COMMAND,
    'previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fp',
    'previous.gym_id<>gid or previous.actor_id<>uid',
    'a reused id with another body is refused',
  ),
  fn(
    'snooze-ignores-days',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    "days:=coalesce((body->>'days')::integer,7);",
    'days:=7;',
    'the days of a snooze are used',
  ),
  fn(
    'snooze-max-90',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    'if days not between 1 and 30 then',
    'if days not between 1 and 90 then',
    'a snooze is at most 30 days',
  ),
  fn(
    'snooze-note-accepted',
    'retention',
    'hardening: snooze, resolve and outcome find no alert of another gym',
    COMMAND,
    "if body-'alertId'-'days'<>'{}'::jsonb or",
    'if false or',
    'a snooze takes no free text',
  ),
  fn(
    'precision-read-desk',
    'retention',
    'calls: owner and manager only',
    PRECISION,
    ROLE_LINE,
    ROLE_OFF,
    'the precision read is owner and manager only',
  ),
  fn(
    'coverage-today-allowed',
    'retention',
    'coverage: a future day, a day more than 60 days back',
    COMMAND,
    'if dte>today-1 or dte<today-60 then',
    'if dte>today or dte<today-60 then',
    'today cannot be marked',
  ),
  fn(
    'coverage-61-days-allowed',
    'retention',
    'coverage: a future day, a day more than 60 days back',
    COMMAND,
    'if dte>today-1 or dte<today-60 then',
    'if dte>today-1 or dte<today-61 then',
    'a day 61 days back cannot be marked',
  ),
  fn(
    'history-off-by-one',
    'retention',
    'hardening: a member needs 14 days of history',
    ALERT_SWEEP,
    'x.cancelled_on is null)<=today-14',
    'x.cancelled_on is null)<=today-13',
    'a member needs 14 days of history',
  ),
  fn(
    'outcome-for-praise-allowed',
    'retention',
    'praise: three participation-eligible visits',
    COMMAND,
    "if al.rule<>'absence' then raise exception",
    'if false then raise exception',
    'praise takes no outcome',
  ),
  fn(
    'late-visit-not-closing',
    'retention',
    'hardening: a counting visit that arrives late inside the evidence period',
    ALERT_SWEEP,
    'd.local_date>=a.period_start and d.local_date<=today',
    'd.local_date>a.period_end and d.local_date<=today',
    'a visit inside the evidence period closes the alert',
  ),
  fn(
    'raised-for-member-back-today',
    'retention',
    'absence: closed days are not counted',
    ALERT_SWEEP,
    'd.member_id=m.id and d.local_date between ws and today)',
    'd.member_id=m.id and d.local_date=any(od))',
    'a member with a visit on a closed day inside the window is not alerted',
  ),
  fn(
    'prior-window-starts-late',
    'retention',
    'hardening: the 14 days before the window count',
    ALERT_SWEEP,
    'd.local_date between ws-14 and ws-1',
    'd.local_date between ws-13 and ws-1',
    'a visit 14 days before the window counts',
  ),
  fn(
    'prior-window-starts-early',
    'retention',
    'hardening: the 14 days before the window count',
    ALERT_SWEEP,
    'd.local_date between ws-14 and ws-1',
    'd.local_date between ws-15 and ws-1',
    'a visit 15 days before the window does not count',
  ),
  fn(
    'prior-window-ends-early',
    'retention',
    'hardening: the 14 days before the window count',
    ALERT_SWEEP,
    'd.local_date between ws-14 and ws-1',
    'd.local_date between ws-14 and ws-2',
    'the day before the window counts',
  ),
  fn(
    'overdue-window-widened',
    'retention',
    'hardening: an overdue renewal is listed for 60 days',
    CALLS,
    'x.ends_on-1>=today-60',
    'x.ends_on-1>=today-61',
    'overdue is listed for 60 days',
  ),
  fn(
    'gate-window-edge-wrong',
    'renewals',
    'the claim gate decides at fixed gym-time instants',
    WINDOW,
    "<time '20:00'",
    "<=time '20:00'",
    'the gate answers at the window edges',
  ),
  fn(
    'gate-day-before-sent',
    'renewals',
    'the claim gate decides at fixed gym-time instants',
    GATE,
    "if ld<rem.due_date or not private.renewal_window_open(g.timezone,p_now) then return 'DEFER'; end if;",
    "if not private.renewal_window_open(g.timezone,p_now) then return 'DEFER'; end if;",
    'the day before the due date waits',
  ),
  fn(
    'run-time-fixed-offset',
    'renewals',
    'on the fall-back day',
    'private.renewal_run_at(date,text)',
    "(p_due+time '10:00') at time zone p_tz",
    "(p_due+time '10:00') at time zone 'EST'",
    'a run time is 10:00 in the gym zone, daylight saving included, not a fixed offset',
  ),
  ddl(
    'alerts-guard-trigger-off',
    'retention',
    'hardening: a counting visit that arrives late inside the evidence period',
    'alter table private.gym_alerts disable trigger gym_alerts_guard',
    'alter table private.gym_alerts enable trigger gym_alerts_guard',
    'an alert keeps its evidence period',
  ),
  ddl(
    'one-live-absence-index-dropped',
    'retention',
    'hardening: a counting visit that arrives late inside the evidence period',
    'drop index private.gym_alerts_one_live_absence',
    "create unique index gym_alerts_one_live_absence on private.gym_alerts(gym_id,member_id) where rule='absence' and status<>'resolved'",
    'one live absence alert per member',
  ),
  ddl(
    'outcomes-append-only-off',
    'retention',
    'outcomes: they are append-only',
    'alter table private.gym_alert_outcomes disable trigger gym_alert_outcomes_append_only',
    'alter table private.gym_alert_outcomes enable trigger gym_alert_outcomes_append_only',
    'outcomes cannot be edited',
  ),
  // ---- hardening added after the first full mutation run ----
  fn(
    'absence-age-status-ignored',
    'retention',
    'absence: an archived, unknown-age, frozen',
    ALERT_SWEEP,
    "and m.age_status='adult'",
    '',
    'a member of unknown age is never on the absence list',
  ),
  fn(
    'absence-cancelled-term-still-active',
    'retention',
    'a member with an older term and a current term that was cancelled is not alerted',
    ALERT_SWEEP,
    'and (x.cancelled_on is null or today<x.cancelled_on))',
    ')',
    'a cancelled current term is not an active term',
  ),
  fn(
    'absence-resolved-period-reraised',
    'retention',
    'a resolved alert is not raised again by the next window',
    ALERT_SWEEP,
    "(a.status<>'resolved' or a.period_end>=ws)",
    "(a.status<>'resolved')",
    'a resolved alert is not raised again by the window that follows it',
  ),
  fn(
    'calls-contact-always-allowed',
    'retention',
    'contactAllowed follows the member utility opt-out',
    CALLS,
    "'contactAllowed',private.gym_utility_allowed(p_gym,x.member_id)",
    "'contactAllowed',true",
    'an overdue renewal carries the opt-out',
  ),
  fn(
    'alert-contact-always-allowed',
    'retention',
    'contactAllowed follows the member utility opt-out',
    ALERT_JSON,
    "'contactAllowed',private.gym_utility_allowed(a.gym_id,a.member_id)",
    "'contactAllowed',true",
    'an alert carries the opt-out',
  ),
  fn(
    'command-offboarded-gym-writes',
    'retention',
    'an offboarded gym refuses every alert command',
    COMMAND,
    "if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;",
    '',
    'an offboarded gym is read-only',
  ),
  fn(
    'alert-fleet-sweep-offboarded-gym',
    'retention',
    'an offboarded gym refuses every alert command',
    'private.alert_sweep(timestamptz,uuid)',
    'closed_at is null and offboarded_at is null order by id',
    'closed_at is null order by id',
    'the fleet sweep skips an offboarded gym',
  ),
  ...[
    ['calls', 'public.gym_calls_v1(uuid)'],
    ['coverage', 'public.gym_coverage_v1(uuid,integer)'],
    ['precision', 'public.gym_alert_precision_v1(uuid,date,date)'],
    ['reminders', 'public.gym_renewal_reminders_v1(uuid,uuid)'],
    ['command', 'public.gym_alert_command_v1(jsonb)'],
  ].map(([label, signature]) =>
    ddl(
      `route-${label}-granted-to-anon`,
      'privacy',
      'H1: every new table is closed to every role',
      `grant execute on function ${signature} to anon`,
      `revoke all on function ${signature} from anon`,
      `the ${label} route is not callable without signing in`,
    ),
  ),
  ...['gym_coverage_days', 'gym_alert_outcomes', 'renewal_reminders'].map((table) =>
    ddl(
      `${table}-table-granted`,
      'privacy',
      'H1: every new table is closed to every role',
      `grant select on private.${table} to authenticated`,
      `revoke all on private.${table} from authenticated`,
      `a signed-in role must not read ${table}`,
    ),
  ),
  // ---- privacy ----
  fn(
    'command-health-flag-ignored',
    'privacy',
    'gym staff never read private health data through the new routes',
    COMMAND,
    'perform private.assert_no_health_scope(body);',
    'null;',
    'a consent, sharing or assignment flag is refused before anything is read',
  ),
  fn(
    'alert-json-carries-name',
    'privacy',
    'owner alerts expose no training, nutrition or body detail',
    ALERT_JSON,
    "jsonb_build_object('id',a.id,'memberId',a.member_id,",
    "jsonb_build_object('id',a.id,'memberId',a.member_id,'name',(select m.name from public.gym_members m where m.id=a.member_id),",
    'an alert names no one',
  ),
  fn(
    'coverage-read-member',
    'privacy',
    'a linked member is refused on every route',
    COVERAGE,
    ROLE_LINE,
    ROLE_OFF,
    'a linked member reads no coverage',
  ),
  fn(
    'reminders-read-member',
    'privacy',
    'a linked member is refused on every route',
    REMINDERS,
    ROLE_LINE,
    ROLE_OFF,
    'a linked member reads no reminder list',
  ),
  ddl(
    'alerts-table-granted',
    'privacy',
    'H1: every new table is closed to every role',
    'grant select on private.gym_alerts to authenticated',
    'revoke all on private.gym_alerts from authenticated',
    'a signed-in role must not read the alert table',
  ),
  ddl(
    'alerts-row-security-off',
    'privacy',
    'H1: every new table is closed to every role',
    'alter table private.gym_alerts disable row level security',
    'alter table private.gym_alerts enable row level security',
    'row security stays on',
  ),
  ddl(
    'sweep-granted-to-authenticated',
    'privacy',
    'H1: every new table is closed to every role',
    'grant execute on function private.alert_sweep(timestamptz,uuid) to authenticated',
    'revoke all on function private.alert_sweep(timestamptz,uuid) from authenticated',
    'a sweep is not callable by a signed-in role',
  ),
  ddl(
    'outcome-note-column',
    'privacy',
    'H1: the new tables hold no staff-typed free text',
    'alter table private.gym_alert_outcomes add column note text',
    'alter table private.gym_alert_outcomes drop column note',
    'an outcome has no free text',
  ),
];

/** Every mutation names the check that must fail. Throws on the first one that does not. */
export function assertEveryMutationExpects(list = MUTATIONS) {
  const names = new Set();
  for (const m of list) {
    if (typeof m.expect !== 'string' || m.expect.trim().length < 8)
      throw new Error(`${m.name}: a mutation must name the check that has to fail (expect)`);
    if (names.has(m.name)) throw new Error(`${m.name}: duplicate mutation name`);
    names.add(m.name);
    if (!SUITES[m.suite]) throw new Error(`${m.name}: unknown suite ${m.suite}`);
  }
}

/** The titles of the checks a suite source declares: the first string argument of each `check(...)` call. Assertion messages are not titles. */
export function checkTitles(source) {
  const titles = [];
  const call = /\bcheck\(\s*(['"`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
  for (const match of source.matchAll(call)) titles.push(match[2].replace(/\\(['"`\\])/g, '$1'));
  return titles;
}

/** Every expected check name is part of the TITLE of a check that exists in its suite (so a renamed check cannot silently stop mattering). */
export function assertExpectsExistInSuites(
  list = MUTATIONS,
  read = (f) => readFileSync(resolve(REPO_ROOT, f), 'utf8'),
) {
  const titles = Object.fromEntries(
    Object.entries(SUITES).map(([k, f]) => [k, checkTitles(read(f))]),
  );
  for (const m of list)
    if (!titles[m.suite].some((title) => title.includes(m.expect)))
      throw new Error(`${m.name}: no check title in ${SUITES[m.suite]} contains "${m.expect}"`);
}

export const SUITES = {
  renewals: 'scripts/backend/verify-gym-renewals.mjs',
  retention: 'scripts/backend/verify-gym-retention.mjs',
  privacy: 'scripts/backend/verify-gym-retention-privacy.mjs',
};

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G20_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = `${run.stdout}\n${run.stderr}`.split('\n');
  return {
    status: run.status,
    failed: lines
      .filter((line) => /^not ok - /.test(line))
      .map((line) => line.replace(/^not ok - /, '')),
  };
}

/** One text for every guard this run may break: function text and grants, triggers, constraints, indexes and private-table grants. */
export const FINGERPRINT = `select md5(coalesce(string_agg(x,E'\\n' order by x),'')) from (
 select pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f' and p.proname ~ '^(gym_(open_dates|eligible_days|streak_weeks|calls|coverage|alert|renewal)|renewal_|alert_|absence_|message_claim|guard_gym_alerts)'
 union all select 'trigger '||pg_get_triggerdef(t.oid)||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and c.relnamespace='private'::regnamespace and c.relname in ('gym_coverage_days','gym_alerts','gym_alert_outcomes','renewal_reminders')
 union all select 'constraint '||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid::regclass::text ~ '^private\\.(gym_coverage_days|gym_alerts|gym_alert_outcomes|renewal_reminders)$'
 union all select 'column '||attrelid::regclass::text||attname from pg_attribute where attnum>0 and not attisdropped and attrelid::regclass::text ~ '^private\\.(gym_coverage_days|gym_alerts|gym_alert_outcomes|renewal_reminders)$'
 union all select 'index '||indexrelid::regclass::text||pg_get_indexdef(indexrelid) from pg_index where indrelid::regclass::text ~ '^private\\.(gym_coverage_days|gym_alerts|gym_alert_outcomes|renewal_reminders)$'
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='private'::regnamespace and c.relkind='r' and c.relname in ('gym_coverage_days','gym_alerts','gym_alert_outcomes','renewal_reminders')
) s`;

function fingerprint(db) {
  const out = db.psql(['-q', '-t', '-A', '-c', FINGERPRINT]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

if (invokedDirectly(import.meta.url)) {
  assertEveryMutationExpects();
  assertExpectsExistInSuites();
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-g20.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G20_API_URL });
  if (db.container !== `supabase_db_${G20_PROJECT_ID}`)
    throw new Error('Not the G20.api replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  if (names.length && chosen.length !== names.length)
    throw new Error('Unknown mutation name in the arguments');
  const baseline = fingerprint(db);
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, {
      suite: (_script, d) => runSuite(mutation, d),
    });
    const restored = fingerprint(db) === baseline;
    const intended = out.failed.some((name) => name.includes(mutation.expect));
    const caught = out.status !== 0 && intended;
    if (!caught) missed += 1;
    process.stdout.write(
      `${caught ? 'CAUGHT' : 'MISSED'} ${out.name} (${mutation.suite}): ${out.why}\n`,
    );
    if (!intended)
      process.stdout.write(`    expected a failing check named "${mutation.expect}"\n`);
    for (const name of out.failed.slice(0, 3)) process.stdout.write(`    not ok - ${name}\n`);
    if (out.failed.length > 3)
      process.stdout.write(`    ... and ${out.failed.length - 3} more failing checks\n`);
    if (!restored) {
      process.stdout.write(
        `RESTORE DRIFT after ${out.name}: the replay no longer matches its starting state; stopping\n`,
      );
      process.exitCode = 2;
      break;
    }
  }
  if (process.exitCode !== 2) {
    process.stdout.write(
      `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored (fingerprint equal)\n`,
    );
    process.exitCode = missed ? 1 : 0;
  }
}
