import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import { PL6_API_URL, PL6_PROJECT_ID } from './replay-pl6.mjs';

// Guard mutation checks for PL-6. Each breaks one guard, runs the suite that must notice, and puts it back. A mutation is CAUGHT
// only if a failing check's name contains its `expect`, so an unrelated failure never passes for the guard. Database guards are
// broken on the disposable PL-6 replay only, never the shared stack, and a fingerprint of every PL-6 function, grant, trigger and
// constraint must match afterwards. Source guards are edited in this checkout and restored byte for byte. Nothing depends on the
// time of day or on an earlier mutation.
//   node scripts/backend/mutate-pl6.mjs <replay directory> [mutation name ...]

const DB_SUITE = 'scripts/backend/verify-push.mjs';
const ADAPTER_SUITE = 'scripts/backend/push-adapter.test.mjs';
const APP_SUITE = 'src/features/settings/__tests__/push-device.test.tsx';
const LAYOUT_SUITE = 'src/ui/__tests__/root-layout-gate.test.tsx';
const PUSH = 'supabase/functions/_shared/push';
const APP = 'apps/mobile/src';

const fn = (name, expect, signature, from, to) => ({
  name,
  expect,
  suite: 'push',
  kind: 'function',
  signature,
  from,
  to,
  why: `${signature.split('(')[0]}: ${from}`,
});
const ddl = (name, expect, apply, restore) => ({
  name,
  expect,
  suite: 'push',
  kind: 'ddl',
  apply,
  restore,
  why: apply,
});
const source = (name, expect, file, from, to, suite = 'adapter') => ({
  name,
  expect,
  suite,
  kind: 'source',
  file,
  from,
  to,
  why: `${file}: ${from}`,
});

const REGISTER = 'private.push_token_register(text,text)';
const UNREGISTER = 'private.push_token_unregister()';
const CLAIM = 'private.push_claim(integer)';
const REPORT = 'private.push_report(uuid,uuid,jsonb)';
const SEND = 'private.member_message_send(uuid,text,text,text)';
const SETTLE = 'private.push_settle()';
const TICK = 'private.push_tick()';
const SESSION_FK = 'push_tokens_session_id_fkey';

export const MUTATIONS = [
  // ---- payload privacy ----
  fn(
    'claim-returns-notice-params',
    'no push carries a name, meal text, body value or note',
    CLAIM,
    "'destination',o.destination)",
    "'destination',o.destination,'params',(select n.params from public.notifications n where n.id=o.notification_id))",
  ),
  source(
    'message-spreads-claim',
    'nothing else the claim carries reaches the message',
    `${PUSH}/payload.ts`,
    '    to: token,',
    '    ...push,\n    to: token,',
  ),
  source(
    'destination-unchecked',
    'a destination outside the two inbox screens',
    `${PUSH}/payload.ts`,
    "typeof destination !== 'string' || !DESTINATION.test(destination)",
    "typeof destination !== 'string'",
  ),
  fn(
    'claim-words-for-every-notice',
    'no push carries a name, meal text, body value or note',
    CLAIM,
    "case when o.copy_key='push.message' then",
    'case when true then',
  ),
  // ---- the operator's messages ----
  ddl(
    'messages-open-to-members',
    'only the operator sends messages',
    'grant execute on function private.member_message_send(uuid,text,text,text), public.member_message_send_v1(uuid,text,text,text) to authenticated',
    'revoke execute on function private.member_message_send(uuid,text,text,text), public.member_message_send_v1(uuid,text,text,text) from authenticated',
  ),
  fn(
    'message-to-inactive-account',
    'only the operator sends messages',
    SEND,
    " and p.status='active'",
    '',
  ),
  fn(
    'message-title-unlimited',
    'only the operator sends messages',
    SEND,
    'not between 1 and 80',
    'not between 1 and 8000',
  ),
  fn(
    'reused-id-hides-a-message',
    'an operator message reaches the inbox',
    SEND,
    ' and x.params=words',
    '',
  ),
  ddl(
    'queued-push-wakes-nobody',
    'a queued push wakes the sender',
    'alter table private.push_deliveries disable trigger push_deliveries_wake',
    'alter table private.push_deliveries enable trigger push_deliveries_wake',
  ),
  fn(
    'tick-wakes-nobody',
    'a queued push wakes the sender',
    TICK,
    'perform private.push_wake();',
    'null;',
  ),
  fn(
    'tickets-stay-open',
    'a queued push wakes the sender',
    SETTLE,
    "interval '24 hours'",
    "interval '24 days'",
  ),
  source(
    'no-channel',
    'makes the channel the server names',
    `${APP}/features/settings/push-device.ts`,
    "if (platform === 'android')",
    "if (platform === 'never')",
    'app',
  ),
  source(
    'taps-not-mounted',
    'not the type specimen, in a normal build',
    `${APP}/app/_layout.tsx`,
    '<PushTaps />',
    '',
    'layout',
  ),
  // ---- the token is private and leaves with its sign-in ----
  ddl(
    'tokens-readable-by-members',
    'readable by no other account',
    'grant select on private.push_tokens to authenticated',
    'revoke select on private.push_tokens from authenticated',
  ),
  // PL-9 put the messaging flag in front of the claim, and members may not read it either, so all three are opened.
  ddl(
    'claim-open-to-members',
    'readable by no other account',
    'grant execute on function private.push_claim(integer), public.push_claim_v1(integer), private.flag_on(text) to authenticated',
    'revoke execute on function private.push_claim(integer), public.push_claim_v1(integer), private.flag_on(text) from authenticated',
  ),
  ddl(
    'token-outlives-its-sign-in',
    'signing out removes the token',
    `alter table private.push_tokens drop constraint ${SESSION_FK}`,
    `delete from private.push_tokens t where not exists(select 1 from auth.sessions s where s.id=t.session_id);
     alter table private.push_tokens add constraint ${SESSION_FK} foreign key(session_id) references auth.sessions(id) on delete cascade`,
  ),
  fn(
    'unregister-keeps-the-token',
    'signing out removes the token',
    UNREGISTER,
    'delete from private.push_tokens t where',
    'delete from private.push_tokens t where false and',
  ),
  fn(
    'ended-sign-in-registers',
    'signing out removes the token',
    REGISTER,
    'if uid is null or not private.member_active() then',
    'if uid is null then',
  ),
  fn(
    'token-format-unchecked',
    'only a valid token on a known platform',
    REGISTER,
    'if p_token is null or p_token !~',
    'if false and p_token !~',
  ),
  fn('no-device-cap', 'at most its ten newest phones', REGISTER, 'offset 10', 'offset 100'),
  fn(
    'old-account-keeps-the-phone',
    'a phone that changes account takes nothing with it',
    REGISTER,
    '(t.token=p_token and t.owner_id<>uid) or ',
    '',
  ),
  // ---- the queue ----
  ddl(
    'no-fan-out',
    'one delivery per registered phone',
    'alter table private.push_outbox disable trigger push_outbox_fan_out',
    'alter table private.push_outbox enable trigger push_outbox_fan_out',
  ),
  fn(
    'device-gone-keeps-token',
    'a dead token is removed',
    REPORT,
    'delete from private.push_tokens where id=d.token_id;',
    'null;',
  ),
  fn(
    'rejection-removes-token',
    'no other answer removes one',
    REPORT,
    "if o='device_gone' then",
    "if o in ('device_gone','rejected') then",
  ),
  fn(
    'any-claim-may-report',
    'a failed send is retried',
    REPORT,
    'd.claim_id is distinct from p_claim or ',
    '',
  ),
  fn('no-attempt-limit', 'given up after four attempts', REPORT, 'd.attempts>=4', 'd.attempts>=40'),
  fn(
    'flat-backoff',
    'retried after 1, 5 and 30 minutes',
    REPORT,
    'when 2 then 300',
    'when 2 then 60',
  ),
  fn(
    'lost-claim-never-returns',
    'a lost worker loses its claim',
    SETTLE,
    "claimed_at<=now()-interval '5 minutes'",
    "claimed_at<=now()-interval '5 days'",
  ),
  fn(
    'old-push-still-sent',
    'an old push expires unsent',
    SETTLE,
    "where status='queued' and expires_at<=now();",
    "where status='queued' and false;",
  ),
  fn(
    'inactive-account-gets-push',
    'an inactive account gets none',
    CLAIM,
    "p.status<>'active'",
    "p.status='nobody'",
  ),
  // ---- the adapter and the function ----
  source(
    'no-credentials-still-sends',
    'it fails closed',
    `${PUSH}/expo.ts`,
    'if (missing.length || !accessToken) return { ok: false, missing };',
    '',
  ),
  source(
    'any-error-removes-device',
    'reads each ticket',
    `${PUSH}/expo.ts`,
    "if (error === 'DeviceNotRegistered')",
    'if (error !== undefined)',
  ),
  source(
    'member-may-dispatch',
    'only a service-role POST dispatches',
    `${PUSH}/handler.ts`,
    "if (!isServiceRoleBearer(request.headers.get('authorization')))",
    'if (!isServiceRoleBearer)',
  ),
  // ---- review findings ----
  fn(
    'unregister-removes-every-phone',
    'signing out removes the token',
    UNREGISTER,
    " and t.session_id::text=(select auth.jwt()->>'session_id')",
    '',
  ),
  fn(
    'receipt-never-delivers',
    'a receipt marks a push delivered',
    REPORT,
    "(o='delivered' and d.status<>'ticketed')",
    "o='delivered'",
  ),
  fn(
    'rejection-is-retried',
    'a dead token is removed',
    REPORT,
    "elsif o='rejected' then",
    "elsif o='never' then",
  ),
  fn(
    'receipt-asked-too-early',
    'a receipt marks a push delivered',
    REPORT,
    "claimed_at=now(),run_after=now()+interval '15 minutes'",
    'claimed_at=now(),run_after=now()',
  ),
  fn(
    'claim-limit-unchecked',
    'a lost worker loses its claim',
    CLAIM,
    'p_limit not between 1 and 100',
    'p_limit not between 1 and 100000',
  ),
  source(
    'refused-batch-not-split',
    'one bad token cannot fail the others',
    `${PUSH}/expo.ts`,
    'batch.length > 1',
    'batch.length > 1000',
  ),
  source(
    'stale-report-counted',
    'a report the database did not apply',
    `${PUSH}/dispatch.ts`,
    'answer?.applied !== false',
    'true',
  ),
  source(
    'refusing-provider-silent',
    'accepted nothing from',
    `${PUSH}/handler.ts`,
    'summary.codes.length && !summary.ticketed',
    'false',
  ),
  source(
    'rpc-error-quotes-body',
    'service-role RPC port',
    `${PUSH}/handler.ts`,
    'failed with HTTP ${response.status}`',
    'failed with HTTP ${response.status} ${await response.text()}`',
  ),
  source(
    'sign-out-keeps-the-device',
    'unregisters the phone itself',
    `${APP}/features/settings/push-device.ts`,
    'await deps.api.unregisterForNotificationsAsync().catch(() => undefined);',
    '',
    'app',
  ),
  source(
    'sign-out-skips-the-release',
    'sign-out releases the phone',
    `${APP}/features/auth/session-actions.ts`,
    '    releasePushDevice(),\n',
    '',
    'app',
  ),
  source(
    'upkeep-not-mounted',
    'not the type specimen, in a normal build',
    `${APP}/app/_layout.tsx`,
    '<PushUpkeep />',
    '',
    'layout',
  ),
  // ---- the app ----
  source(
    'registers-without-permission',
    'when notifications are denied it asks for no token',
    'apps/mobile/src/features/settings/push-device.ts',
    "!== 'granted'",
    "=== 'never'",
    'app',
  ),
];

const FINGERPRINT = `select string_agg(x, E'\\n' order by x) from (
 select 'function '||p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid))||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('public','private') and p.proname ~ '^(push_|member_message_)'
 union all select 'trigger '||pg_get_triggerdef(oid)||tgenabled::text from pg_trigger where tgname in ('push_outbox_fan_out','push_deliveries_wake')
 union all select 'constraint '||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid in ('private.push_tokens'::regclass,'private.push_deliveries'::regclass)
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.oid in ('private.push_tokens'::regclass,'private.push_deliveries'::regclass)
) s`;

function fingerprint(db) {
  const out = db.psql(['-q', '-t', '-A', '-c', FINGERPRINT]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

/** The failing check names of one suite run, as each runner prints them. */
function runSuite(suite, dir) {
  const jest = (file) => [
    ['exec', 'jest', file, '--ci', '--no-watchman', '--verbose'],
    join(REPO_ROOT, 'apps/mobile'),
    /^\s*✕ (.*?)(?: \(\d+ ms\))?$/,
  ];
  const [args, cwd, failing] = {
    push: [[DB_SUITE, dir, PL6_API_URL], REPO_ROOT, /^not ok - (.*)$/],
    adapter: [['--test', '--test-reporter=tap', ADAPTER_SUITE], REPO_ROOT, /^not ok \d+ - (.*)$/],
    app: jest(APP_SUITE),
    layout: jest(LAYOUT_SUITE),
  }[suite];
  const run = spawnSync(suite === 'app' || suite === 'layout' ? 'pnpm' : process.execPath, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const failed = `${run.stdout}\n${run.stderr}`
    .split('\n')
    .flatMap((line) => failing.exec(line)?.[1] ?? []);
  return { status: run.status, failed };
}

/** Edits one source file for the run and restores its exact bytes, whatever happens. */
function mutateSource(mutation, dir) {
  const path = join(REPO_ROOT, mutation.file);
  const original = readFileSync(path, 'utf8');
  if (!original.includes(mutation.from))
    throw new Error(`${mutation.name}: the text to break is not in ${mutation.file}`);
  try {
    writeFileSync(path, original.replace(mutation.from, mutation.to));
    return { ...runSuite(mutation.suite, dir), name: mutation.name };
  } finally {
    writeFileSync(path, original);
  }
}

/** Every `expect` must be part of a test name in its suite, so a renamed check cannot silently turn a mutation into MISSED. */
export function assertExpectsExist() {
  const text = {
    push: DB_SUITE,
    adapter: ADAPTER_SUITE,
    app: join('apps/mobile', APP_SUITE),
    layout: join('apps/mobile', LAYOUT_SUITE),
  };
  for (const { name, suite, expect } of MUTATIONS) {
    const names = readFileSync(join(REPO_ROOT, text[suite]), 'utf8');
    const plain = expect.replace('when notifications are denied', 'when notifications are %s');
    if (!names.includes(plain)) throw new Error(`${name}: no check is named "${expect}"`);
  }
}

if (invokedDirectly(import.meta.url)) {
  assertExpectsExist();
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-pl6.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: PL6_API_URL });
  if (db.container !== `supabase_db_${PL6_PROJECT_ID}`)
    throw new Error('Not the PL-6 replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  if (names.length && chosen.length !== names.length)
    throw new Error('Unknown mutation name in the arguments');
  // A suite that already fails would let every mutation of it look caught.
  for (const suite of new Set(chosen.map((m) => m.suite))) {
    const green = runSuite(suite, resolve(dir));
    if (green.status !== 0)
      throw new Error(
        `the ${suite} suite is not green before any mutation: ${green.failed.join('; ')}`,
      );
    process.stdout.write(`BASELINE ${suite}: green before any mutation\n`);
  }
  const baseline = fingerprint(db);
  let missed = 0;
  for (const mutation of chosen) {
    const out =
      mutation.kind === 'source'
        ? mutateSource(mutation, resolve(dir))
        : mutate(db, resolve(dir), mutation, { suite: (_script, d) => runSuite('push', d) });
    const intended = out.failed.filter((name) => name.includes(mutation.expect));
    const caught = out.status !== 0 && intended.length > 0;
    if (!caught) missed += 1;
    process.stdout.write(`${caught ? 'CAUGHT' : 'MISSED'} ${mutation.name}: ${mutation.why}\n`);
    for (const name of (intended.length ? intended : out.failed).slice(0, 2))
      process.stdout.write(`    not ok - ${name}\n`);
    if (!intended.length)
      process.stdout.write(`    expected a failing check named "${mutation.expect}"\n`);
    if (fingerprint(db) !== baseline) {
      process.stdout.write(`RESTORE DRIFT after ${mutation.name}; stopping\n`);
      process.exitCode = 2;
      break;
    }
  }
  if (process.exitCode !== 2) {
    process.stdout.write(
      `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored\n`,
    );
    process.exitCode = missed ? 1 : 0;
  }
}
