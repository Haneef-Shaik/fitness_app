import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { G21_API_URL, G21_PROJECT_ID } from './replay-g21.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G21.api. Each check breaks one guard on the disposable G21 replay (never the shared stack), runs the suite that must
// notice, and puts the guard back. Every mutation MUST name the check that has to fail through `expect`: it is MISSED unless a failing check
// name contains that text, so an unrelated `not ok` can never pass for the guard. A function is compared byte for byte before and after; after each
// mutation a fingerprint of every G21 function (text and grants), trigger, constraint, index, policy and private-table grant must equal the one
// taken before the first mutation, so a restore that drifted fails the run.
//   node scripts/backend/mutate-g21.mjs <replay directory> [mutation name ...]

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

const CMD = 'private.gym_programme_command(jsonb)';
const STAFF = 'private.gym_programme_staff(uuid)';
const RX = 'private.gym_template_rx(jsonb)';
const DAYS = 'private.gym_template_days(jsonb)';
const BLOCK = 'private.gym_offer_blockers(uuid,uuid,uuid)';
const ACCEPT = 'private.gym_offer_accept(uuid)';
const DECLINE = 'private.gym_offer_decline(uuid)';
const MY_LIST = 'private.my_gym_offers(uuid)';
const MY_ONE = 'private.my_gym_offer(uuid)';
const SOURCES = 'private.my_programme_sources()';
const OFFERS = 'private.gym_offers_list(uuid,uuid,text)';
const TEMPLATES = 'private.gym_programme_templates_list(uuid,text)';
const UNLINK = 'private.gym_programme_unlink_sweep()';
const OFFBOARD = 'private.gym_programme_offboard_sweep()';

const SAVE = 'template.save: a first save is version 1';
const VALID = 'template.save validation';
const CATALOGUE = 'a template uses catalogue exercises only';
const VERSIONS = 'template versions: a second save is version 2';
const ARCHIVE = 'template archive, restore and move';
const READS = 'template reads';
const ROLES = 'roles: owner and manager manage templates';
const FLAGS = 'a retired role, health or measurement key';
const SEND = 'offer preview and send';
const MEMBER = 'the member reads offers addressed to them';
const STATES = 'decline, withdraw and the state rules';
const MACHINE = 'the offer state machine matches';
const V1 = 'AC26: a v1 offer stays v1';
const TWICE = 'AC26: accepting twice yields one owned copy';
const SIX = 'AC26: six concurrent accepts';
const UNIQUE = 'AC26: the database itself refuses a second copy';
const RACE = 'accept and withdraw race';
const SURVIVE = 'AC26: the copy survives member edits';
const OFFBOARDED = 'AC26: the copy survives gym offboarding';
const UNLINKED = 'unlinking withdraws';
const DEFENCE = 'a pending offer is not accepted for an archived register row';
const GUARDS = 'database guards:';
const REGISTRY = 'MB-7 registry';
const STATUS_ONLY = 'AC26 gym sees status only';
const STAFF_READS = 'every staff role, a stranger and another gym';
const H1 = 'H1: the member reads no staff-only';
const CLOSED = 'H1: the offer tables are closed';
const SWEEP = 'sweep: every new route answers each persona';

export const MUTATIONS = [
  // ---- the copy: exactly the offered version, once ----
  fn(
    'accept-copies-latest-version',
    'offers',
    V1,
    ACCEPT,
    'select * into v from private.gym_programme_template_versions where template_id=o.template_id and version=o.template_version;',
    'select * into v from private.gym_programme_template_versions where template_id=o.template_id and version=(select t.latest_version from private.gym_programme_templates t where t.id=o.template_id);',
    'accepting must copy the offered version, not the template head',
  ),
  fn(
    'offer-follows-latest-version',
    'offers',
    V1,
    MY_ONE,
    'select * into v from private.gym_programme_template_versions where template_id=o.template_id and version=o.template_version;',
    'select * into v from private.gym_programme_template_versions where template_id=o.template_id and version=(select t.latest_version from private.gym_programme_templates t where t.id=o.template_id);',
    'the preview must show the offered version, not the template head',
  ),
  fn(
    'accept-repeat-not-idempotent',
    'offers',
    TWICE,
    ACCEPT,
    "if o.status='accepted' then",
    'if false then',
    'a repeated accept must answer from the stored copy',
  ),
  fn(
    'accept-unlocked',
    'offers',
    SIX,
    ACCEPT,
    'perform pg_advisory_xact_lock(hashtextextended(uid::text,0));\n select * into o from private.gym_programme_offers where id=p_offer and recipient=uid for update;',
    'select * into o from private.gym_programme_offers where id=p_offer and recipient=uid;',
    'concurrent accepts of one offer are serialised',
  ),
  fn(
    'accept-not-bound-to-recipient',
    'offers',
    MEMBER,
    ACCEPT,
    'and recipient=uid for update;',
    'for update;',
    'only the addressee can accept an offer',
  ),
  fn(
    'decline-not-bound-to-recipient',
    'offers',
    MEMBER,
    DECLINE,
    'and recipient=uid for update;',
    'for update;',
    'only the addressee can decline an offer',
  ),
  fn(
    'accept-ignores-register-state',
    'offers',
    DEFENCE,
    ACCEPT,
    'if mem.id is null or mem.linked_user_id is distinct from uid or mem.archived then',
    'if false then',
    'an unlinked or archived register row cannot accept',
  ),
  fn(
    'accept-ignores-gym-state',
    'offers',
    DEFENCE,
    ACCEPT,
    'if g.closed_at is not null or g.offboarded_at is not null then raise exception',
    'if false then raise exception',
    'a closed or offboarded gym cannot be accepted from',
  ),
  fn(
    'accept-flips-after-decline',
    'offers',
    STATES,
    ACCEPT,
    "if o.status='declined' then raise exception 'You already declined this offer' using errcode='PT409',hint='already_declined'; end if;",
    '',
    'a declined offer cannot be accepted',
  ),
  fn(
    'decline-after-accept-allowed',
    'offers',
    STATES,
    DECLINE,
    "if o.status='accepted' then raise exception",
    'if false then raise exception',
    'a member cannot decline an accepted offer (the copy is theirs)',
  ),
  fn(
    'withdraw-accepted-allowed',
    'offers',
    STATES,
    CMD,
    "if o.status='accepted' then raise exception 'The member already accepted",
    "if false then raise exception 'The member already accepted",
    'the gym can never withdraw an accepted copy',
  ),
  fn(
    'withdraw-declined-allowed',
    'offers',
    MACHINE,
    CMD,
    "if o.status='declined' then raise exception 'The member already declined",
    "if false then raise exception 'The member already declined",
    'the shared transition table: withdraw after decline is refused',
  ),
  fn(
    'withdraw-not-bound-to-gym',
    'offers',
    STATES,
    CMD,
    'where id=offer_id and gym_id=gid for update;',
    'where id=offer_id for update;',
    "another gym's owner cannot withdraw an offer",
  ),
  fn(
    'unlink-sweep-also-takes-accepted',
    'offers',
    SURVIVE,
    UNLINK,
    "and status='pending' returning id,gym_id",
    "and status in ('pending','accepted') returning id,gym_id",
    'unlinking must never touch an accepted copy',
  ),
  fn(
    'offboard-sweep-also-takes-accepted',
    'offers',
    OFFBOARDED,
    OFFBOARD,
    "and status='pending' returning id,gym_id",
    "and status in ('pending','accepted') returning id,gym_id",
    'offboarding must never touch an accepted copy',
  ),
  ddl(
    'unlink-sweep-dropped',
    'offers',
    UNLINKED,
    'drop trigger gym_programme_unlink on public.gym_members',
    'create trigger gym_programme_unlink after update of linked_user_id on public.gym_members for each row execute function private.gym_programme_unlink_sweep()',
    'unlinking withdraws the pending offers',
  ),
  ddl(
    'offboard-sweep-dropped',
    'offers',
    OFFBOARDED,
    'drop trigger gym_programme_offboard on public.gyms',
    'create trigger gym_programme_offboard after update of offboarded_at on public.gyms for each row execute function private.gym_programme_offboard_sweep()',
    'offboarding withdraws the pending offers',
  ),
  fn(
    'withdrawn-content-shown',
    'offers',
    STATES,
    MY_ONE,
    "shown:=o.status in ('accepted','declined') or (o.status='pending' and avail);",
    'shown:=true;',
    'a withdrawn offer shows no content',
  ),
  // ---- database guards ----
  ddl(
    'copy-primary-key-dropped',
    'offers',
    UNIQUE,
    'alter table private.gym_programme_copies drop constraint gym_programme_copies_pkey',
    'alter table private.gym_programme_copies add constraint gym_programme_copies_pkey primary key(offer_id)',
    'one copy per offer is a primary key',
  ),
  ddl(
    'offer-guard-dropped',
    'offers',
    GUARDS,
    'drop trigger gym_programme_offers_guard on private.gym_programme_offers',
    'create trigger gym_programme_offers_guard before update on private.gym_programme_offers for each row execute function private.guard_gym_programme_offer()',
    'a decided offer and an offer identity cannot change',
  ),
  ddl(
    'offer-version-reference-loses-gym',
    'offers',
    GUARDS,
    'alter table private.gym_programme_offers drop constraint gym_programme_offers_gym_id_template_id_template_version_fkey, add constraint g21_mutation_fkey foreign key(template_id,template_version) references private.gym_programme_template_versions(template_id,version) on delete cascade',
    'alter table private.gym_programme_offers drop constraint g21_mutation_fkey, add constraint gym_programme_offers_gym_id_template_id_template_version_fkey foreign key(gym_id,template_id,template_version) references private.gym_programme_template_versions(gym_id,template_id,version) on delete cascade',
    "an offer cannot name another gym's template version",
  ),
  ddl(
    'versions-append-only-dropped',
    'offers',
    GUARDS,
    'drop trigger gym_programme_versions_append_only on private.gym_programme_template_versions',
    'create trigger gym_programme_versions_append_only before update or delete on private.gym_programme_template_versions for each row execute function private.guard_gym_programme_append_only()',
    'template versions are immutable',
  ),
  ddl(
    'events-append-only-dropped',
    'offers',
    GUARDS,
    'drop trigger gym_programme_events_append_only on private.gym_programme_events',
    'create trigger gym_programme_events_append_only before update or delete on private.gym_programme_events for each row execute function private.guard_gym_programme_append_only()',
    'offer events are append-only',
  ),
  ddl(
    'events-truncate-guard-dropped',
    'offers',
    GUARDS,
    'drop trigger gym_programme_events_no_truncate on private.gym_programme_events',
    'create trigger gym_programme_events_no_truncate before truncate on private.gym_programme_events for each statement execute function private.guard_gym_programme_append_only()',
    'offer events cannot be truncated',
  ),
  ddl(
    'copy-guard-dropped',
    'offers',
    GUARDS,
    'drop trigger gym_programme_copies_guard on private.gym_programme_copies',
    'create trigger gym_programme_copies_guard before update on private.gym_programme_copies for each row execute function private.guard_gym_programme_copy()',
    'provenance never changes',
  ),
  ddl(
    'one-pending-index-dropped',
    'offers',
    GUARDS,
    'drop index private.gym_programme_offers_one_pending',
    "create unique index gym_programme_offers_one_pending on private.gym_programme_offers(member_id,template_id) where status='pending'",
    'one live offer per member and template, by an index',
  ),
  // ---- templates ----
  fn(
    'template-uses-custom-exercises',
    'offers',
    CATALOGUE,
    RX,
    'owner_id is null and not archived',
    'not archived',
    "an owner's private exercise must never reach a member",
  ),
  fn(
    'template-unknown-day-key-allowed',
    'offers',
    VALID,
    DAYS,
    "if k<>all(array['id','name','notes','weekdays','exercises']) then",
    'if false then',
    'unknown day keys are refused',
  ),
  fn(
    'template-unknown-prescription-key-allowed',
    'offers',
    VALID,
    RX,
    "if k<>all(array['id','exerciseId','exerciseVersion','sets','repsMin','repsMax','loadKg','durationSeconds','distanceMetres','restSeconds','supersetId']) then",
    'if false then',
    'unknown prescription keys are refused',
  ),
  fn(
    'template-empty-allowed',
    'offers',
    VALID,
    DAYS,
    'if v_total=0 then raise exception',
    'if false then raise exception',
    'a template needs an exercise',
  ),
  fn(
    'template-reps-order-unchecked',
    'offers',
    VALID,
    RX,
    'or v_min>v_max',
    '',
    'minimum reps must not exceed maximum',
  ),
  fn(
    'template-duplicate-ids-allowed',
    'offers',
    VALID,
    DAYS,
    "raise exception 'Duplicate plan identifiers' using errcode='22023';",
    'null;',
    'duplicate day or prescription ids are refused',
  ),
  fn(
    'template-stale-base-allowed',
    'offers',
    VERSIONS,
    CMD,
    'if tpl.latest_version<>base then',
    'if false then',
    'a stale base version is a conflict',
  ),
  fn(
    'template-archived-editable',
    'offers',
    ARCHIVE,
    CMD,
    "if tpl.archived then raise exception 'Restore the template",
    "if false then raise exception 'Restore the template",
    'an archived template cannot be edited',
  ),
  fn(
    'template-create-over-existing',
    'offers',
    VERSIONS,
    CMD,
    "if exists(select 1 from private.gym_programme_templates where id=tid) then raise exception 'This template ID is already used",
    "if false then raise exception 'This template ID is already used",
    'creating over an existing template id is a conflict',
  ),
  fn(
    'template-move-not-resequenced',
    'offers',
    ARCHIVE,
    CMD,
    'ids:=ids[1:pos]||tid||ids[pos+1:cardinality(ids)];',
    'ids:=ids||tid;',
    'moving puts the template at the position',
  ),
  fn(
    'template-archive-filter-ignored',
    'offers',
    READS,
    TEMPLATES,
    "p_archived='include' or",
    'true or',
    'the archived filter works',
  ),
  fn(
    'template-note-leaks-into-version',
    'offers',
    MEMBER,
    CMD,
    'values(tid,nv,gid,nm,descr,v_days,uid);',
    "values(tid,nv,gid,nm,descr||coalesce(note,''),v_days,uid);",
    'the staff-only note never enters a version',
  ),
  fn(
    'command-replay-ignored',
    'offers',
    SAVE,
    CMD,
    'select * into previous from public.gym_commands where id=oid;',
    'select * into previous from public.gym_commands where id=oid and false;',
    'a replayed command id answers the stored result',
  ),
  fn(
    'offboarded-gym-accepts-commands',
    'offers',
    OFFBOARDED,
    CMD,
    "if g.offboarded_at is not null then raise exception 'This gym is offboarded",
    "if false then raise exception 'This gym is offboarded",
    'an offboarded gym is read-only',
  ),
  // ---- who may do what ----
  fn(
    'front-desk-may-offer',
    'offers',
    ROLES,
    STAFF,
    "if v_scope not in ('owner','manager') then",
    "if v_scope not in ('owner','manager','front_desk') then",
    'front desk cannot offer or edit templates',
  ),
  fn(
    'member-may-use-staff-routes',
    'privacy',
    SWEEP,
    STAFF,
    "if v_scope not in ('owner','manager') then",
    'if false then',
    'a linked member is not staff',
  ),
  fn(
    'stranger-gets-403-not-404',
    'privacy',
    SWEEP,
    STAFF,
    "if v_scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;",
    '',
    'a stranger and another gym learn nothing: 404',
  ),
  fn(
    'health-scope-tripwire-removed',
    'offers',
    FLAGS,
    CMD,
    'perform private.assert_no_health_scope(body);',
    '',
    'a retired role, health or measurement key is refused',
  ),
  fn(
    'send-allows-foreign-template',
    'offers',
    SEND,
    CMD,
    'select * into tpl from private.gym_programme_templates where id=tid and gym_id=gid;',
    'select * into tpl from private.gym_programme_templates where id=tid;',
    "another gym's template is 404",
  ),
  fn(
    'send-allows-foreign-member',
    'offers',
    SEND,
    CMD,
    'select * into mem from public.gym_members where id=mid and gym_id=gid for update;',
    'select * into mem from public.gym_members where id=mid for update;',
    "another gym's member is 404",
  ),
  fn(
    'send-allows-unknown-version',
    'offers',
    SEND,
    CMD,
    "if not exists(select 1 from private.gym_programme_template_versions where template_id=tid and version=ver) then raise exception 'Template version not found'",
    "if false then raise exception 'Template version not found'",
    'an unknown version is 404',
  ),
  fn(
    'blocker-not-linked-removed',
    'offers',
    SEND,
    BLOCK,
    'if mem.linked_user_id is null then',
    'if false then',
    'an unlinked row cannot be offered',
  ),
  fn(
    'blocker-not-adult-removed',
    'offers',
    SEND,
    BLOCK,
    "if mem.age_status is distinct from 'adult' then",
    'if false then',
    'a row of unknown age cannot be offered',
  ),
  fn(
    'blocker-member-archived-removed',
    'offers',
    SEND,
    BLOCK,
    'if mem.archived then',
    'if false then',
    'an archived row cannot be offered',
  ),
  fn(
    'blocker-template-archived-removed',
    'offers',
    ARCHIVE,
    BLOCK,
    'if tpl.archived then',
    'if false then',
    'an archived template cannot be newly offered',
  ),
  fn(
    'blocker-pending-removed',
    'offers',
    SEND,
    BLOCK,
    "where o.member_id=p_member and o.template_id=p_template and o.status='pending') then",
    'where false) then',
    'one live offer per member and template',
  ),
  // ---- what staff see, what members see ----
  fn(
    'staff-offers-show-copy-id',
    'privacy',
    STATUS_ONLY,
    OFFERS,
    "'status',x.status,'sentAt',x.created_at,'decidedAt',x.decided_at)",
    "'status',x.status,'sentAt',x.created_at,'decidedAt',x.decided_at,'programmeId',(select c.programme_id from private.gym_programme_copies c where c.offer_id=x.id))",
    'the gym never learns the copy id',
  ),
  fn(
    'member-detail-shows-staff-note',
    'offers',
    MEMBER,
    MY_ONE,
    "'description',case when shown then v.description end",
    "'description',case when shown then v.description end,'staffNote',(select t.staff_note from private.gym_programme_templates t where t.id=o.template_id)",
    'the staff-only note never reaches a member',
  ),
  fn(
    'member-list-shows-offering-actor',
    'offers',
    MEMBER,
    MY_LIST,
    "'decidedAt',o.decided_at) order by",
    "'decidedAt',o.decided_at,'offeredBy',o.offered_by) order by",
    'no staff actor key reaches a member',
  ),
  fn(
    'member-list-not-bound-to-recipient',
    'privacy',
    SWEEP,
    MY_LIST,
    'where o.recipient=uid and (p_gym is null',
    'where (p_gym is null',
    'a member lists only their own offers',
  ),
  fn(
    'member-detail-not-bound-to-recipient',
    'offers',
    MEMBER,
    MY_ONE,
    'where id=p_offer and recipient=uid;',
    'where id=p_offer;',
    'a member reads only their own offer',
  ),
  fn(
    'sources-not-bound-to-owner',
    'privacy',
    SWEEP,
    SOURCES,
    'from private.gym_programme_copies c where c.owner_id=auth.uid()),',
    'from private.gym_programme_copies c),',
    'a member reads only their own provenance',
  ),
  // ---- closed tables and grants ----
  ddl(
    'offers-table-granted',
    'privacy',
    CLOSED,
    'grant select on private.gym_programme_offers to authenticated',
    'revoke select on private.gym_programme_offers from authenticated',
    'no role reads the offer table directly',
  ),
  ddl(
    'templates-table-granted',
    'privacy',
    CLOSED,
    'grant select on private.gym_programme_templates to anon',
    'revoke select on private.gym_programme_templates from anon',
    'no role reads the template table directly',
  ),
  ddl(
    'copies-table-granted',
    'privacy',
    CLOSED,
    'grant select on private.gym_programme_copies to authenticated',
    'revoke select on private.gym_programme_copies from authenticated',
    'no role reads provenance directly',
  ),
  ddl(
    'versions-policy-added',
    'privacy',
    CLOSED,
    'create policy g21_mutation_read on private.gym_programme_template_versions for select to authenticated using (true)',
    'drop policy g21_mutation_read on private.gym_programme_template_versions',
    'no policy opens the version table',
  ),
  ddl(
    'offers-rls-disabled',
    'privacy',
    CLOSED,
    'alter table private.gym_programme_offers disable row level security',
    'alter table private.gym_programme_offers enable row level security',
    'row security stays on',
  ),
  ddl(
    'accept-granted-to-anon',
    'privacy',
    CLOSED,
    'grant execute on function public.gym_offer_accept_v1(uuid) to anon',
    'revoke execute on function public.gym_offer_accept_v1(uuid) from anon',
    'a caller with no session cannot accept',
  ),
  ddl(
    'command-granted-to-public',
    'privacy',
    CLOSED,
    'grant execute on function public.gym_programme_command_v1(jsonb) to public',
    'revoke execute on function public.gym_programme_command_v1(jsonb) from public',
    'the offer command is for signed-in callers only',
  ),
  ddl(
    'staff-peek-policy-on-programmes',
    'privacy',
    STAFF_READS,
    'create policy g21_staff_peek on public.programmes for select to authenticated using (exists(select 1 from public.gym_roles r where r.user_id=(select auth.uid()) and r.revoked_at is null))',
    'drop policy g21_staff_peek on public.programmes',
    "staff cannot read a member's programmes",
  ),
  ddl(
    'staff-peek-policy-on-sessions',
    'privacy',
    STAFF_READS,
    'create policy g21_staff_peek on public.workout_sessions for select to authenticated using (exists(select 1 from public.gym_roles r where r.user_id=(select auth.uid()) and r.revoked_at is null))',
    'drop policy g21_staff_peek on public.workout_sessions',
    "staff cannot read a member's workouts",
  ),
  // A leaked direct-write grant with a staff insert policy, one for each personal table a staff role might try to write.
  ...['body_entries', 'goals', 'progress_photos', 'workout_sessions'].map((table) =>
    ddl(
      `staff-insert-policy-on-${table.replaceAll('_', '-')}`,
      'privacy',
      `AC09: staff cannot write ${table} for a member by a direct table insert`,
      `grant insert on public.${table} to authenticated; create policy g21_staff_write on public.${table} for insert to authenticated with check (exists(select 1 from public.gym_roles r where r.user_id=(select auth.uid()) and r.revoked_at is null))`,
      `drop policy g21_staff_write on public.${table}; revoke insert on public.${table} from authenticated`,
      `staff cannot write ${table} for a member`,
    ),
  ),
  // A bare grant, with no policy: nothing is written yet, but the next permissive policy would open it.
  ...[
    ['update', 'body_entries', 'authenticated'],
    ['delete', 'workout_sessions', 'authenticated'],
    ['update', 'progress_photos', 'authenticated'],
    ['insert', 'goals', 'anon'],
  ].map(([verb, table, role]) =>
    ddl(
      `${verb}-grant-to-${role}-on-${table.replaceAll('_', '-')}`,
      'privacy',
      'AC09: no signed-in or anonymous caller holds a direct write privilege',
      `grant ${verb} on public.${table} to ${role}`,
      `revoke ${verb} on public.${table} from ${role}`,
      `no caller may ${verb} ${table} directly`,
    ),
  ),
  ddl(
    'trainer-role-allowed',
    'privacy',
    'AC09: the trainer role is invalid everywhere',
    "alter table public.gym_roles drop constraint gym_roles_role_check; alter table public.gym_roles add constraint gym_roles_role_check check(role in ('owner','manager','front_desk','trainer'))",
    "alter table public.gym_roles drop constraint gym_roles_role_check; alter table public.gym_roles add constraint gym_roles_role_check check(role = any (array['owner'::text,'manager'::text,'front_desk'::text]))",
    'the trainer role value is invalid in the table',
  ),
  ddl(
    'registry-row-removed',
    'offers',
    REGISTRY,
    "delete from private.personal_entities where entity='gym_programme_offers'",
    "insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values('gym_programme_offers','private.gym_programme_offers',null,'exclude','keep',null,null,'{}','Gym programme offers: state, template version and the actor keys of the gym member and the offering staff. Kept with the gym record.')",
    'every new table is registered for export and erasure',
  ),
];

const SUITES = {
  offers: 'scripts/backend/verify-gym-offers.mjs',
  privacy: 'scripts/backend/verify-gym-offer-privacy.mjs',
};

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

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G21_API_URL], {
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

/** One text for every guard this run may break: function text and grants, triggers, constraints, indexes, policies and private-table grants. */
const FINGERPRINT = `select md5(coalesce(string_agg(x,E'\\n' order by x),'')) from (
 select pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f' and p.proname ~ '(gym_programme|gym_offer|gym_template|my_gym_offer|my_programme_source)'
 union all select 'trigger '||pg_get_triggerdef(t.oid)||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and (c.relname ~ '^gym_programme_' or c.relname in ('gym_members','gyms','programmes','workout_sessions'))
 union all select 'constraint '||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid::regclass::text ~ '^(private\\.gym_programme_|public\\.gym_roles|public\\.gym_staff_invites)'
 union all select 'index '||indexrelid::regclass::text||pg_get_indexdef(indexrelid) from pg_index where indrelid::regclass::text ~ '^private\\.gym_programme_'
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='private'::regnamespace and c.relkind='r' and c.relname ~ '^gym_programme_'
 union all select 'policy '||schemaname||'.'||tablename||policyname||coalesce(qual,'') from pg_policies where tablename ~ '^(gym_programme_|programmes$|workout_sessions$|body_entries$|goals$|progress_photos$)'
 union all select 'personal relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relname in ('body_entries','goals','progress_photos','workout_sessions')
 union all select 'registry '||entity||relation||disposition||erase from private.personal_entities where entity ~ '^gym_programme_'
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
      'usage: node scripts/backend/mutate-g21.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G21_API_URL });
  if (db.container !== `supabase_db_${G21_PROJECT_ID}`)
    throw new Error('Not the G21.api replay; refusing to mutate');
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
