import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, REPO_ROOT } from './local-stack.mjs';
import { PL10_API_URL, PL10_PROJECT_ID } from './replay-pl10.mjs';

// Guard mutation checks for PL-10. Each breaks one guard of the analytics events, runs the suite that must notice, and puts it
// back. A mutation is CAUGHT only if a failing check names its `expect`. It runs on the disposable PL-10 replay only.
//   node scripts/backend/mutate-pl10.mjs <replay directory> [mutation name ...]

const SUITE = 'scripts/backend/verify-analytics.mjs';
/** Where the suite's checks are written. */
const CHECK_SOURCES = [SUITE, 'scripts/backend/analytics-flow-checks.mjs'];
const EMIT = 'private.analytics_emit(text,uuid,uuid,timestamptz,uuid)';
const CLIENT = 'private.analytics_client(text,uuid,uuid)';
const COMMAND = 'private.analytics_on_member_command()';
const GYM = 'private.analytics_on_gym_command()';
const gymTrigger = (kinds) =>
  `drop trigger analytics_gym_command on public.gym_commands; create trigger analytics_gym_command after insert on public.gym_commands for each row when (new.kind in (${kinds.map((kind) => `'${kind}'`).join(',')})) execute function ${GYM}`;
const GYM_KINDS = [
  'import.commit',
  'invite.send',
  'visit.record',
  'visit.checkin',
  'visit.reconcile',
  'visit.import',
  'payment.record',
  'freeze.approve',
  'freeze.reject',
];
const without = (kind) => gymTrigger(GYM_KINDS.filter((other) => other !== kind));
const fn = (name, signature, expect, from, to) => ({
  name,
  signature,
  expect,
  kind: 'function',
  from,
  to,
  why: `${from} -> ${to || '(removed)'}`,
});
const ddl = (name, expect, apply, restore) => ({
  name,
  expect,
  kind: 'ddl',
  apply,
  restore,
  why: apply,
});

export const MUTATIONS = [
  fn(
    'a-fault-reaches-the-caller',
    'private.analytics_try(text,uuid,uuid,timestamptz,uuid)',
    'a broken event sink never loses',
    "raise warning 'analytics: % was not recorded (%)',p_event,sqlstate;",
    'raise;',
  ),
  fn(
    'a-confirmed-row-is-not-completed',
    'private.analytics_on_account()',
    'a row that arrives already confirmed',
    'if coalesce(new.email_confirmed_at,new.phone_confirmed_at) is not null then\n',
    'if false then\n',
  ),
  fn(
    'the-pseudonym-is-the-account',
    EMIT,
    'signup_started',
    'insert into private.analytics_subjects(user_id) values(p_user)',
    'insert into private.analytics_subjects(user_id,subject_id) values(p_user,p_user)',
  ),
  fn(
    'deleting-accounts-still-record',
    EMIT,
    'erasure removes the pseudonym',
    "or exists(select 1 from public.profiles p where p.id=p_user and p.status<>'active')",
    '',
  ),
  fn(
    'erased-and-system-actors-record',
    EMIT,
    'no member, staff or anonymous caller',
    "(a.kind<>'member' or a.erased_at is not null)",
    'false',
  ),
  fn(
    'no-future-clamp',
    EMIT,
    'ahead of the server clock',
    'least(coalesce(p_at,now()),now())',
    'coalesce(p_at,now())',
  ),
  fn('no-gym-pseudonym', EMIT, 'payment_recorded', 'if p_gym is not null then', 'if false then'),
  fn(
    'malformed-derived-id',
    EMIT,
    'no column a name',
    "private.derived_uuid(subject::text||':'||p_event)",
    "md5(subject::text||':'||p_event)::uuid",
  ),
  fn(
    'another-account-accepted',
    CLIENT,
    'a send for another account',
    'if p_user is distinct from uid then return false; end if;',
    '',
  ),
  fn(
    'server-events-sendable',
    CLIENT,
    'a send for another account',
    'where event=p_event and client_sent',
    'where event=p_event',
  ),
  fn('no-daily-limit', CLIENT, 'limited to 200', '>=200 then', '>=100000 then'),
  fn(
    'one-limit-for-everyone',
    CLIENT,
    'limited to 200',
    's.user_id=uid and c.client_sent',
    'c.client_sent',
  ),
  fn('a-limit-for-life', CLIENT, 'limited to 200', "and e.recorded_at>now()-interval '1 day'", ''),
  fn(
    'discarded-is-finished',
    COMMAND,
    'workout_finished',
    "if w.status='completed' then",
    'if true then',
  ),
  fn(
    'meals-dated-at-sync',
    COMMAND,
    'meal_confirmed',
    'select consumed_at into at_time',
    'select null::timestamptz into at_time',
  ),
  fn(
    'an-import-counts-twice',
    GYM,
    'gym_import_completed',
    "if new.kind='import.commit' and exists(",
    'if false and exists(',
  ),
  ddl(
    'reconciled-visits-uncounted',
    'an owner accepting a queued visit',
    without('visit.reconcile'),
    gymTrigger(GYM_KINDS),
  ),
  ddl(
    'imported-visits-uncounted',
    'a device file is one event per command',
    without('visit.import'),
    gymTrigger(GYM_KINDS),
  ),
  fn(
    'a-visit-command-always-counts',
    GYM,
    'a visit id sent again',
    "if new.kind like 'visit.%' and not exists(",
    'if false and not exists(',
  ),
  fn(
    'a-gym-command-fault-reaches-the-caller',
    GYM,
    'no analytics trigger can fail',
    'exception when others then',
    'exception when no_data_found then',
  ),
  fn(
    'a-member-command-fault-reaches-the-caller',
    COMMAND,
    'no analytics trigger can fail',
    'exception when others then',
    'exception when no_data_found then',
  ),
  ddl(
    'a-free-text-column',
    'no column a name',
    'alter table private.analytics_events add column note text',
    'alter table private.analytics_events drop column note',
  ),
  ddl(
    'events-readable',
    'no member, staff or anonymous caller',
    'grant select on private.analytics_events to authenticated',
    'revoke select on private.analytics_events from authenticated',
  ),
];

function runSuite(dir) {
  const run = spawnSync(process.execPath, [SUITE, dir, PL10_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const failed = `${run.stdout}\n${run.stderr}`
    .split('\n')
    .filter((line) => line.startsWith('not ok - '))
    .map((line) => line.slice('not ok - '.length));
  return { status: run.status, failed };
}

/** Every `expect` must be part of a check name, so a renamed check cannot silently turn a mutation into MISSED. */
export function assertExpectsExist() {
  const names = CHECK_SOURCES.map((file) => readFileSync(join(REPO_ROOT, file), 'utf8')).join('\n');
  for (const { name, expect } of MUTATIONS)
    if (!names.includes(expect)) throw new Error(`${name}: no check is named "${expect}"`);
}

if (invokedDirectly(import.meta.url)) {
  assertExpectsExist();
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-pl10.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: PL10_API_URL });
  if (db.container !== `supabase_db_${PL10_PROJECT_ID}`)
    throw new Error('Not the PL-10 replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  const green = runSuite(resolve(dir));
  if (green.status !== 0)
    throw new Error(`the suite is not green before any mutation: ${green.failed.join('; ')}`);
  process.stdout.write('BASELINE: green before any mutation\n');
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, { suite: (_script, d) => runSuite(d) });
    const intended = out.failed.filter((line) => line.includes(mutation.expect));
    const caught = out.status !== 0 && intended.length > 0;
    if (!caught) missed += 1;
    process.stdout.write(`${caught ? 'CAUGHT' : 'MISSED'} ${mutation.name}: ${mutation.why}\n`);
    for (const line of (intended.length ? intended : out.failed).slice(0, 2))
      process.stdout.write(`    ${line.trim().slice(0, 200)}\n`);
  }
  const after = runSuite(resolve(dir));
  process.stdout.write(
    `${chosen.length - missed} of ${chosen.length} mutations caught; after restoring, the suite ${after.status === 0 ? 'is green' : `FAILS: ${after.failed.join('; ')}`}\n`,
  );
  process.exitCode = missed || after.status !== 0 ? 1 : 0;
}
