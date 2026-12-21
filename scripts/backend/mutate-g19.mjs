import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { G19_API_URL, G19_PROJECT_ID } from './replay-g19.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G19.api. Each check breaks one guard on the disposable G19 replay (never the shared stack), runs the suite that must
// notice, and puts the guard back. Every mutation MUST name the check that has to fail through `expect`: it is MISSED unless a failing check
// name contains that text, so an unrelated `not ok` (a typo, a timeout, an earlier run's leftovers) can never pass for the guard. A function is
// compared byte for byte before and after; after each mutation a fingerprint of every G19 function (text and grants), trigger, constraint and
// private-table grant must equal the one taken before the first mutation, so a restore that drifted fails the run.
//   node scripts/backend/mutate-g19.mjs <replay directory> [mutation name ...]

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

const POSTER_CHECK = 'private.poster_check(uuid,text)';
const POSTER_CMD = 'private.gym_poster_command(jsonb)';
const POSTER_READ = 'private.gym_poster_read(uuid)';
const CHECKIN = 'private.gym_checkin(jsonb)';
const VISIT_CMD = 'private.gym_visit_command(jsonb)';
const WRAPPER = 'private.gym_command(jsonb)';
const SKEW = 'private.visit_skew(timestamptz,timestamptz)';
const RAW = 'private.assert_no_raw_location(jsonb,integer)';
const SETTLE = 'private.gym_visit_day_settle(uuid,uuid,date)';
const ANSWER = 'private.visit_answer(uuid)';
const IMPORT = 'private.visit_import_run(uuid,text,jsonb,boolean,uuid,uuid)';
const PREVIEW = 'private.gym_visit_import_preview(uuid,text,jsonb)';
const STAFF_LIST = 'private.gym_visits_staff(uuid,uuid,text,date,date,integer)';
const MY_LIST = 'private.gym_my_visits(uuid,integer)';
const APPEND = 'private.visit_eligibility_append(uuid,text,text,uuid)';
const EVIDENCE = 'private.visit_evidence(uuid,uuid,date,timestamptz,text)';
const DECISION =
  'private.visit_eligibility_decision(boolean,boolean,boolean,boolean,boolean,text,boolean,boolean)';
const FUTURE =
  "if occurred>now()+interval '5 minutes' then raise exception 'A visit cannot be in the future' using errcode='PT422',hint='future_time'; end if;";
const NO_FUTURE = "if false then raise exception 'A visit cannot be in the future'; end if;";
const ALREADY =
  "raise exception 'An owner already reconciled this queued operation' using errcode='PT409',hint='already_reconciled'; end if;";

// One guard is deliberately not mutated because no mutation of it can change an observable answer: the date window of the backdated-freeze
// trigger when it is WIDENED (an automatic rebuild can only lower a visit, and a visit outside the window has the same evidence either way).
// Narrowing it is mutated below.
export const MUTATIONS = [
  // ---- posters: the MAC, the gym, revocation ----
  fn(
    'poster-mac-not-checked',
    'visits',
    'tampered poster',
    POSTER_CHECK,
    'or private.poster_mac(k.secret,k.gym_id,k.version)<>m[3]',
    '',
    'another MAC must be refused',
  ),
  fn(
    'poster-gym-not-matched',
    'visits',
    'tampered poster',
    POSTER_CHECK,
    'or m[1]::uuid<>p_gym',
    '',
    "another gym's name around this gym's MAC must be refused",
  ),
  fn(
    'poster-revoked-accepted',
    'visits',
    'revoked poster',
    POSTER_CHECK,
    "case when k.revoked_at is null then 'ok' else 'revoked' end",
    "'ok'",
    'a revoked poster must be refused at sync',
  ),
  fn(
    'poster-version-ignored',
    'visits',
    'revoked poster',
    POSTER_CHECK,
    'x.version=m[2]::integer',
    'x.version=(select max(y.version) from private.gym_poster_keys y where y.gym_id=p_gym)',
    'a cached older version that is still valid must be accepted, not judged as the newest',
  ),
  fn(
    'checkin-invalid-poster-accepted',
    'visits',
    'tampered poster',
    CHECKIN,
    "if ps_status='invalid' then raise",
    'if false then raise',
    'an invalid poster must be refused, not saved as a scan',
  ),
  fn(
    'checkin-outside-band-self-verified',
    'visits',
    'self check-in: outside the radius',
    CHECKIN,
    "if band='inside' then cls:='self_verified'; end if;",
    "cls:='self_verified';",
    'only the inside band earns self verification',
  ),
  // ---- time: future, clock skew, late sync, stale roster ----
  fn(
    'checkin-future-allowed',
    'visits',
    'future times',
    CHECKIN,
    "if occurred>now()+interval '5 minutes' then",
    'if false then',
    'a check-in more than five minutes ahead must be refused',
  ),
  fn(
    'clock-skew-ignored',
    'visits',
    'off-clock and late attendance',
    SKEW,
    'abs(extract(epoch from p_client-now()))>600',
    'false',
    'a device clock more than ten minutes off must go to review',
  ),
  fn(
    'late-sync-ignored',
    'visits',
    'off-clock and late attendance',
    SKEW,
    "when now()-p_occurred>interval '72 hours'",
    'when false',
    'an event more than 72 hours late must go to review',
  ),
  fn(
    'staff-future-allowed',
    'history',
    'late and off-clock staff visits',
    VISIT_CMD,
    `${FUTURE}\n  skew:=`,
    `${NO_FUTURE}\n  skew:=`,
    'a staff visit in the future must be refused',
  ),
  fn(
    'stale-roster-allowed',
    'history',
    'a stale roster cache',
    VISIT_CMD,
    "if occurred-roster>interval '24 hours' then",
    'if false then',
    'a roster cache more than 24 hours old must not create a visit',
  ),
  // ---- raw coordinates ----
  fn(
    'checkin-raw-location-scan-removed',
    'visits',
    'raw coordinates are refused',
    CHECKIN,
    "if jsonb_typeof(body)='object' then perform private.assert_no_raw_location(body); end if;",
    'null;',
    'a coordinate key must be refused before anything else',
  ),
  fn(
    'raw-location-not-recursive',
    'visits',
    'raw coordinates are refused',
    RAW,
    'perform private.assert_no_raw_location(v,p_depth+1);\n  end loop;',
    'null;\n  end loop;',
    'a coordinate hidden in a nested object must be refused',
  ),
  fn(
    'raw-location-text-allowed',
    'visits',
    'raw coordinates are refused',
    RAW,
    "elsif jsonb_typeof(p)='string' and",
    "elsif false and jsonb_typeof(p)='string' and",
    'a coordinate pair hidden in a string must be refused',
  ),
  fn(
    'import-raw-location-allowed',
    'history',
    'import: a coordinate in a device file',
    IMPORT,
    'perform private.assert_no_raw_location(p_rows);',
    'null;',
    'a coordinate in a device file must be refused',
  ),
  // ---- dedupe and the counting visit ----
  fn(
    'settle-latest-wins',
    'visits',
    'dedupe: among equal evidence the earliest occurrence',
    SETTLE,
    'v.occurred_at,v.received_at,v.id limit 1',
    'v.occurred_at desc,v.received_at,v.id limit 1',
    'among equal evidence the first event is the counting visit',
  ),
  fn(
    'settle-ignores-evidence-rank',
    'visits',
    'dedupe: the highest evidence wins',
    SETTLE,
    'private.gym_visit_rank(v.verification,m.base_class,m.review) desc,v.occurred_at',
    'v.occurred_at',
    'a staff mark beats an unverified scan of the same day',
  ),
  fn(
    'duplicate-flag-never-set',
    'visits',
    'dedupe: a second scan',
    ANSWER,
    "'duplicate',exists(",
    "'duplicate',false and exists(",
    'a second scan the same day answers duplicate',
  ),
  fn(
    'settle-never-moves-the-counting-visit',
    'visits',
    'dedupe: the highest evidence wins',
    SETTLE,
    'on conflict(gym_id,member_id,local_date) do update set visit_id=excluded.visit_id',
    'on conflict(gym_id,member_id,local_date) do nothing',
    'a stronger event replaces the counting visit of the day',
  ),
  fn(
    'checkin-not-serialised',
    'eligibility',
    'handled one at a time',
    CHECKIN,
    'perform pg_advisory_xact_lock(hashtextextended(gid::text,1));',
    'null;',
    'parallel scans of one member are serialised by the gym lock',
  ),
  fn(
    'visit-command-not-serialised',
    'eligibility',
    'handled one at a time',
    VISIT_CMD,
    'perform pg_advisory_xact_lock(hashtextextended(gid::text,1));',
    'null;',
    'staff visit commands of one gym are handled one at a time',
  ),
  fn(
    'checkin-foreign-visit-id-allowed',
    'visits',
    'a visit id that belongs to another gym',
    CHECKIN,
    "if existing.gym_id<>gid or existing.member_id<>mem.id then raise exception 'Gym record not found' using errcode='PT404'; end if;",
    'null;',
    "another member's visit id must answer 404",
  ),
  fn(
    'checkin-link-revoked-hidden',
    'visits',
    'who may check in',
    CHECKIN,
    "if exists(select 1 from private.gym_link_events e where e.gym_id=gid and e.actor_id=uid and e.kind='invite_claimed') then",
    'if false then',
    'a withdrawn link says link_revoked, not not-found',
  ),
  // ---- device import ----
  ddl(
    'import-event-index-dropped',
    'history',
    'import: the dedupe is a unique database index',
    'drop index private.gym_visit_meta_device_event',
    'create unique index gym_visit_meta_device_event on private.gym_visit_meta(gym_id,device_id,external_event_id) where device_id is not null',
    'the same external event is one row, by a unique index',
  ),
  fn(
    'import-duplicate-event-not-skipped',
    'history',
    'import dedupe',
    IMPORT,
    'ext=any(seen_ext) or exists(select 1 from private.gym_visit_meta x where x.gym_id=p_gym and x.device_id=p_device and x.external_event_id=ext)',
    'ext=any(seen_ext)',
    'a repeated external event is skipped, not saved twice',
  ),
  fn(
    'import-future-allowed',
    'history',
    'import preview',
    IMPORT,
    "elsif occurred>now()+interval '5 minutes' then st:='future_time';",
    "elsif false then st:='future_time';",
    'a future time in a file is named and not saved',
  ),
  fn(
    'import-open-to-front-desk',
    'history',
    'import preview',
    PREVIEW,
    "if scope not in ('owner','manager') then",
    'if false then',
    'only an owner or manager previews a device file',
  ),
  fn(
    'import-commit-open-to-front-desk',
    'history',
    'only an owner or manager reconciles',
    VISIT_CMD,
    "kind in ('visit.review','visit.rebuild','visit.reconcile','visit.import') and role not in ('owner','manager') then",
    "kind in ('visit.review','visit.rebuild','visit.reconcile','visit.import') and false then",
    'review, rebuild, reconcile and import are owner and manager only',
  ),
  // ---- role gates ----
  fn(
    'poster-command-open-to-front-desk',
    'visits',
    'front desk, a linked member, a stranger',
    POSTER_CMD,
    "if scope not in ('owner','manager') then",
    'if false then',
    'only an owner or manager issues or revokes a poster',
  ),
  fn(
    'poster-read-open-to-member',
    'visits',
    'every staff role reads',
    POSTER_READ,
    "if scope not in ('owner','manager','front_desk') then",
    'if false then',
    'a member never reads the poster',
  ),
  fn(
    'staff-visits-open-to-member',
    'eligibility',
    'a member reads their visits through pinned keys',
    STAFF_LIST,
    "if scope not in ('owner','manager','front_desk') then",
    'if false then',
    'a member never reads the staff evidence list',
  ),
  fn(
    'revoked-staff-not-named',
    'history',
    'revoked staff',
    WRAPPER,
    "if kind like 'visit.%' and exists(",
    'if false and exists(',
    'a revoked role is refused with its own reason',
  ),
  // ---- reconciliation ----
  fn(
    'reconcile-second-allowed',
    'history',
    'a second reconciliation',
    VISIT_CMD,
    `if exists(select 1 from private.gym_visit_reconciliations r where r.gym_id=gid and r.original_operation_id=orig_op) then ${ALREADY}`,
    `if false then ${ALREADY}`,
    'an operation is reconciled once',
  ),
  fn(
    'reconciled-original-replay-allowed',
    'history',
    'a second reconciliation',
    VISIT_CMD,
    `if exists(select 1 from private.gym_visit_reconciliations r where r.gym_id=gid and r.original_operation_id=oid) then ${ALREADY}`,
    `if false then ${ALREADY}`,
    'a reconciled operation is never applied afterwards',
  ),
  fn(
    'reconcile-applied-operation-allowed',
    'history',
    'a rejection stores the decision',
    VISIT_CMD,
    'if exists(select 1 from public.gym_commands c where c.id=orig_op) or exists(select 1 from public.gym_visits x where x.id=vid) then',
    'if false then',
    'an operation that was applied cannot be reconciled',
  ),
  fn(
    'reconcile-unknown-actor-allowed',
    'history',
    'only an owner or manager reconciles',
    VISIT_CMD,
    'if not exists(select 1 from public.gym_roles r where r.gym_id=gid and r.user_id=orig_actor) then',
    'if false then',
    'the original actor must have held a role in this gym',
  ),
  fn(
    'reconcile-future-allowed',
    'history',
    'only an owner or manager reconciles',
    VISIT_CMD,
    `${FUTURE}\n  if decision='accept' then`,
    `${NO_FUTURE}\n  if decision='accept' then`,
    'a reconciled time in the future is refused',
  ),
  fn(
    'reconcile-uses-now',
    'history',
    'an owner accepts once',
    VISIT_CMD,
    "ans:=private.visit_event_insert(gid,mid,vid,occurred,'staff','staff_verified','staff_verified',uid,oid,null,null,null,null,null,orig_op,orig_actor);",
    "ans:=private.visit_event_insert(gid,mid,vid,now(),'staff','staff_verified','staff_verified',uid,oid,null,null,null,null,null,orig_op,orig_actor);",
    'the reconciled visit keeps its original time',
  ),
  // ---- review ----
  fn(
    'review-twice-allowed',
    'history',
    'review: a manager accepts',
    VISIT_CMD,
    "if m.review is not null then raise exception 'This visit was already reviewed'",
    "if false then raise exception 'This visit was already reviewed'",
    'a visit is reviewed once',
  ),
  fn(
    'review-accepts-anything',
    'history',
    'review: a rejection',
    VISIT_CMD,
    "if decision='accept' and m.skew_review is null then",
    'if false then',
    'only a visit in time review can be accepted',
  ),
  // ---- eligibility versions ----
  fn(
    'decision-adult-not-checked',
    'eligibility',
    'the eligibility decision gives the fixture answer',
    DECISION,
    'when not coalesce(p_adult,false)',
    'when false',
    'a non-adult never ranks',
  ),
  fn(
    'explicit-rebuild-cannot-raise',
    'eligibility',
    'only an explicit correction',
    APPEND,
    "if p_mode in ('occurrence','explicit') then",
    "if p_mode in ('occurrence') then",
    'an explicit correction re-reads everything and may raise',
  ),
  fn(
    'auto-rebuild-can-raise-membership',
    'eligibility',
    'an automatic correction (an age change)',
    APPEND,
    "'membership',(last_v.evidence->>'membership')::boolean and (fresh->>'membership')::boolean",
    "'membership',(fresh->>'membership')::boolean",
    'an automatic correction never raises a visit',
  ),
  fn(
    'version-number-reused',
    'eligibility',
    'a backdated freeze invalidates only the visit it covers',
    APPEND,
    'nextv:=coalesce(last_v.version,0)+1;',
    'nextv:=1;',
    'each change is a new numbered version',
  ),
  fn(
    'linked-read-at-now',
    'eligibility',
    'linked at occurrence',
    EVIDENCE,
    "e.kind in ('invite_claimed','unlinked') and e.created_at<=p_occurred order by",
    "e.kind in ('invite_claimed','unlinked') and e.created_at<=now() order by",
    'linked is judged at the time of the visit, not today',
  ),
  fn(
    'archived-read-at-now',
    'eligibility',
    'archived at occurrence',
    EVIDENCE,
    'from private.gym_member_state_events e where e.gym_id=p_gym and e.member_id=p_member and e.created_at<=p_occurred',
    'from private.gym_member_state_events e where e.gym_id=p_gym and e.member_id=p_member and e.created_at<=now()',
    'archived is judged at the time of the visit, not today',
  ),
  ddl(
    'backdated-freeze-trigger-dropped',
    'eligibility',
    'a backdated freeze invalidates only the visit it covers',
    'drop trigger gym_freezes_visit_rebuild on public.gym_freezes',
    "create trigger gym_freezes_visit_rebuild after insert or update on public.gym_freezes for each row when (new.status='approved') execute function private.visit_trg_freeze()",
    'an approved backdated freeze appends versions',
  ),
  ddl(
    'backdated-cancellation-trigger-dropped',
    'eligibility',
    'a backdated cancellation and a mistaken age correction',
    'drop trigger gym_memberships_visit_rebuild on public.gym_memberships',
    'create trigger gym_memberships_visit_rebuild after update of cancelled_on on public.gym_memberships for each row when (new.cancelled_on is not null and new.cancelled_on is distinct from old.cancelled_on) execute function private.visit_trg_cancel()',
    'a backdated cancellation appends versions',
  ),
  ddl(
    'age-correction-trigger-dropped',
    'eligibility',
    'a backdated cancellation and a mistaken age correction',
    'drop trigger gym_members_visit_rebuild on public.gym_members',
    'create trigger gym_members_visit_rebuild after update of age_status on public.gym_members for each row when (new.age_status is distinct from old.age_status) execute function private.visit_trg_age()',
    'an age correction appends versions',
  ),
  fn(
    'eligibility-versions-editable',
    'eligibility',
    'eligibility versions are append-only',
    'private.guard_g19_append_only()',
    "raise exception '% rows are append-only',tg_table_name using errcode='42501';",
    'return coalesce(new,old);',
    'eligibility versions are append-only',
  ),
  // ---- the member route: pinned keys, own visits ----
  fn(
    'member-visits-add-device-id',
    'eligibility',
    'a member reads their visits through pinned keys',
    MY_LIST,
    "'review',m.review) row",
    "'review',m.review,'deviceId',m.device_id) row",
    'a member never sees a device id',
  ),
  fn(
    'member-visits-add-actor',
    'eligibility',
    'a member reads their visits through pinned keys',
    MY_LIST,
    "'review',m.review) row",
    "'review',m.review,'actorId',v.actor_id) row",
    'a member never sees which staff member marked a visit',
  ),
  fn(
    'member-visits-all-members',
    'eligibility',
    'a member reads their visits through pinned keys',
    MY_LIST,
    'where v.gym_id=p_gym and v.member_id=mid order by',
    'where v.gym_id=p_gym order by',
    'a member reads only their own visits',
  ),
  // ---- private data stays private ----
  ddl(
    'poster-secret-readable',
    'visits',
    'the secret lives in a private table',
    'grant select on private.gym_poster_keys to authenticated',
    'revoke select on private.gym_poster_keys from authenticated',
    'no signed-in role reads the poster secret',
  ),
  ddl(
    'visit-evidence-readable',
    'eligibility',
    'a member reads their visits through pinned keys',
    'grant select on private.gym_visit_meta to authenticated',
    'revoke select on private.gym_visit_meta from authenticated',
    'no signed-in role reads the visit evidence table',
  ),
  ddl(
    'workout-trigger-reaches-visits',
    'visits',
    'no function or trigger on a personal logging table',
    'create function private.tmp_g19_leak() returns trigger language plpgsql as $f$ begin perform 1 from private.gym_visit_days limit 1; return new; end $f$; create trigger tmp_g19_leak after insert on public.workout_sessions for each row execute function private.tmp_g19_leak()',
    'drop trigger tmp_g19_leak on public.workout_sessions; drop function private.tmp_g19_leak()',
    'attendance never sits inside a personal write',
  ),
  // ---- the time the evidence is judged at, trigger windows, merges ----
  fn(
    'membership-judged-today',
    'eligibility',
    'historical eligibility survives a later expiry',
    EVIDENCE,
    'and p_date>=x.starts_on and p_date<x.ends_on and (x.cancelled_on is null or p_date<x.cancelled_on)',
    'and current_date>=x.starts_on and current_date<x.ends_on and (x.cancelled_on is null or current_date<x.cancelled_on)',
    'the term is the one that covered the visit date, not the one running today',
  ),
  fn(
    'freeze-judged-today',
    'eligibility',
    'a backdated freeze invalidates only the visit it covers',
    EVIDENCE,
    "f.status='approved' and p_date>=f.starts_on and p_date<least(f.ends_on,coalesce(f.ended_early_on,f.ends_on))",
    "f.status='approved' and current_date>=f.starts_on and current_date<least(f.ends_on,coalesce(f.ended_early_on,f.ends_on))",
    'a freeze counts for the dates it covers, not for today',
  ),
  fn(
    'freeze-rebuild-window-narrowed',
    'eligibility',
    'a backdated freeze invalidates only the visit it covers',
    'private.visit_trg_freeze()',
    "'backdated_freeze',new.starts_on,new.ends_on-1,null",
    "'backdated_freeze',new.starts_on,new.starts_on,null",
    'a backdated freeze rebuilds every date it covers',
  ),
  fn(
    'cancellation-rebuild-window-narrowed',
    'eligibility',
    'a backdated cancellation and a mistaken age correction',
    'private.visit_trg_cancel()',
    "'backdated_cancellation',new.cancelled_on,new.ends_on,null",
    "'backdated_cancellation',new.ends_on,new.ends_on,null",
    'a backdated cancellation rebuilds every date it covers',
  ),
  fn(
    'auto-rebuild-can-raise-adult',
    'eligibility',
    'an automatic correction (an age change)',
    APPEND,
    "'adult',(last_v.evidence->>'adult')::boolean and (fresh->>'adult')::boolean",
    "'adult',(fresh->>'adult')::boolean",
    'an automatic correction never raises a visit by restoring adulthood',
  ),
  fn(
    'auto-rebuild-never-freezes',
    'eligibility',
    'a backdated freeze invalidates only the visit it covers',
    APPEND,
    "'frozen',(last_v.evidence->>'frozen')::boolean or (fresh->>'frozen')::boolean",
    "'frozen',(last_v.evidence->>'frozen')::boolean and (fresh->>'frozen')::boolean",
    'a backdated freeze turns frozen on',
  ),
  fn(
    'staff-clock-skew-ignored',
    'history',
    'late and off-clock staff visits',
    VISIT_CMD,
    'skew:=private.visit_skew(occurred,client);\n  ver:=case when skew',
    'skew:=null;\n  ver:=case when skew',
    'a staff device clock off by more than ten minutes goes to review',
  ),
  fn(
    'visit-command-raw-location-scan-removed',
    'visits',
    'raw coordinates are refused',
    VISIT_CMD,
    'perform private.assert_no_raw_location(body);',
    'null;',
    'a coordinate in a staff visit command is refused',
  ),
  // ---- incomplete input, caps ----
  fn(
    'review-null-decision-accepted',
    'history',
    'an incomplete command is a 422',
    VISIT_CMD,
    "or vid is null or coalesce(decision not in ('accept','reject'),true) then raise exception 'A visit and a decision are required'",
    "or vid is null or decision not in ('accept','reject') then raise exception 'A visit and a decision are required'",
    'a review without a decision is refused, not stored as a rejection',
  ),
  fn(
    'reconcile-null-decision-accepted',
    'history',
    'an incomplete command is a 422',
    VISIT_CMD,
    "or occurred is null or coalesce(decision not in ('accept','reject'),true) then",
    "or occurred is null or decision not in ('accept','reject') then",
    'a reconciliation without a decision is refused, not stored as a rejection',
  ),
  fn(
    'import-row-missing-key-accepted',
    'history',
    'an incomplete command is a 422',
    IMPORT,
    "coalesce(jsonb_typeof(r->'externalEventId')<>'string',true) or coalesce((r->>'externalEventId') !~ '^[A-Za-z0-9._:-]{1,100}$',true)",
    "jsonb_typeof(r->'externalEventId')<>'string'",
    'an import row without an external event id is invalid, not new',
  ),
  fn(
    'record-unknown-keys-accepted',
    'history',
    'an incomplete command is a 422',
    VISIT_CMD,
    "if body-'memberId'-'visitId'-'occurredAt'-'clientNow'-'rosterSyncedAt'<>'{}'::jsonb or mid is null",
    'if mid is null',
    'a staff visit carries only the decided keys',
  ),
  fn(
    'checkin-daily-cap-removed',
    'visits',
    'a person cannot fill the tables',
    CHECKIN,
    'o.local_date=(occurred at time zone g.timezone)::date)>=20 then',
    'o.local_date=(occurred at time zone g.timezone)::date)>=2000 then',
    'one account cannot create unlimited events in a day',
  ),
  fn(
    'checkin-replay-after-unlink-refused',
    'visits',
    'answered again, from the stored result',
    CHECKIN,
    'select * into previous from public.gym_commands where id=oid and gym_id=gid and actor_id=uid;',
    'select * into previous from public.gym_commands where false;',
    'a check-in already applied is answered from the stored result',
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

const SUITES = {
  visits: 'scripts/backend/verify-gym-visits.mjs',
  history: 'scripts/backend/verify-gym-visit-history.mjs',
  eligibility: 'scripts/backend/verify-gym-visit-eligibility.mjs',
};

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G19_API_URL], {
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

/** One text for every guard this run may break: function text and grants, triggers, constraints and private-table grants. */
const FINGERPRINT = `select md5(coalesce(string_agg(x,E'\\n' order by x),'')) from (
 select pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f' and p.proname ~ '^(gym_|poster_|visit_|assert_no_raw|guard_|my_gym)'
 union all select 'trigger '||pg_get_triggerdef(t.oid)||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and c.relnamespace in ('public'::regnamespace,'private'::regnamespace) and (c.relname ~ '^gym_' or c.relname in ('workout_sessions','performed_sets','body_entries','goals'))
 union all select 'constraint '||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid::regclass::text ~ '^(private\\.gym_|public\\.gym_visits)'
 union all select 'index '||indexrelid::regclass::text||pg_get_indexdef(indexrelid) from pg_index where indrelid::regclass::text ~ '^private\\.gym_visit'
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='private'::regnamespace and c.relkind in ('r') and c.relname ~ '^gym_' and c.relname !~ '^tmp_'
) s`;

function fingerprint(db) {
  const out = db.psql(['-q', '-t', '-A', '-c', FINGERPRINT]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

if (invokedDirectly(import.meta.url)) {
  assertEveryMutationExpects();
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-g19.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G19_API_URL });
  if (db.container !== `supabase_db_${G19_PROJECT_ID}`)
    throw new Error('Not the G19.api replay; refusing to mutate');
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
