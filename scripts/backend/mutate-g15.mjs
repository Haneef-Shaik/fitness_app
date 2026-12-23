import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import { G15_API_URL, G15_PROJECT_ID } from './replay-g15.mjs';

// Guard mutation checks for G15.api. Each breaks one guard, runs the suite that must notice, and puts it back. A mutation is
// CAUGHT only if a failing check's name contains its `expect`. Database guards are broken on the disposable G15 replay only,
// never the shared stack, and a fingerprint of the functions, grants and triggers must match afterwards. Source guards are
// edited in this checkout and restored byte for byte.
//   node scripts/backend/mutate-g15.mjs <replay directory> [mutation name ...]

const UNIT = 'unit';
const UNIT_FILES = ['scripts/backend/pro-store.test.mjs'];
const PRO = 'scripts/backend/verify-pro.mjs';
const ALLOWANCE = 'scripts/backend/verify-pro-allowance.mjs';
const HANDLER = 'supabase/functions/_shared/store/handler.ts';

const source = (name, expect, from, to) => ({
  name,
  expect,
  kind: 'source',
  file: HANDLER,
  from,
  to,
});
const fn = (name, suite, expect, signature, from, to) => ({
  name,
  suite,
  expect,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, suite, expect, apply, restore) => ({
  name,
  suite,
  expect,
  kind: 'ddl',
  apply,
  restore,
});

const VIEW = 'private.pro_entitlement(uuid)';
const APPLY = 'private.store_apply(jsonb,text,uuid)';
const NOTE = 'private.pro_note(uuid,text,timestamptz,text,text)';
const ALLOW = 'private.ai_allowance(text,uuid,uuid,text,date)';
const CLOSE = 'private.ai_close(uuid,text,text)';
const SETTLE = 'private.pro_settle(uuid)';

const FREE = 'AC12: a free member';
const ENDS = 'AC12: after Pro ends';
const STATES = 'pending, success, renewal cancel';
const RESTORE = 'a restore is idempotent';
const REPLAY = 'replayed and out-of-order';
const ORDER = 'applied in any order';
const BINDS = 'a webhook binds';
const OPERATOR = 'an operator grant expires';
const EVENT = 'purchase_verified is emitted once';
const LIMIT = '20 text and 10 photo';
const BILLED = 'given back only when nothing was billed';

export const MUTATIONS = [
  // G15.app, AC44's Pro part: what is ready stays confirmable and nothing is evicted when Pro ends.
  fn(
    'confirming-needs-pro',
    PRO,
    'AC44: after Pro ends',
    'private.ai_confirm(jsonb)',
    "oid:=private.plan_uuid(p->'operationId','operation id');",
    "if not private.ai_entitled(uid) then raise sqlstate 'PT403' using message='Food AI needs Pro',hint='PRO_REQUIRED'; end if;\n oid:=private.plan_uuid(p->'operationId','operation id');",
  ),
  fn(
    'ending-pro-evicts-photos',
    PRO,
    'AC44: after Pro ends',
    'private.pro_settle(uuid)',
    'if private.ai_entitled(p_uid) then return; end if;',
    "if private.ai_entitled(p_uid) then return; end if;\n update public.assets set status='deleting' where owner_id=p_uid and status='active';",
  ),
  fn(
    'anyone-is-entitled',
    PRO,
    FREE,
    'private.ai_entitled(uuid)',
    "(private.pro_entitlement(p_uid)->>'entitled')::boolean",
    'true',
  ),
  fn(
    'grace-never-ends',
    PRO,
    STATES,
    VIEW,
    "when s.grace_until>now() then 'grace'",
    "when s.grace_until is not null then 'grace'",
  ),
  fn(
    'pending-counts-as-paid',
    PRO,
    STATES,
    VIEW,
    "in ('pending','cancelled') then 'free'",
    "in ('cancelled') then 'free'",
  ),
  fn(
    'a-paid-period-never-ends',
    PRO,
    STATES,
    VIEW,
    'when s.expires_at>now() then',
    'when s.expires_at is not null then',
  ),
  fn('an-older-answer-wins', PRO, ORDER, APPLY, 'elsif v_as_of>held.as_of or', 'elsif true or'),
  fn('a-tie-keeps-the-purchase', PRO, ORDER, APPLY, "(v_state='revoked' or", '(false or'),
  fn(
    'a-tie-keeps-pending',
    PRO,
    'a paid answer stamped like the pending one',
    APPLY,
    "or (held.state='pending' and v_state<>'pending')",
    'or false',
  ),
  fn(
    'a-later-read-is-a-change',
    PRO,
    'a paid answer stamped like the pending one',
    APPLY,
    'changed:=(held.state,held.trial,held.expires_at,held.grace_until,held.will_renew) is distinct from',
    'changed:=true or (held.state,held.trial,held.expires_at,held.grace_until,held.will_renew) is distinct from',
  ),
  fn(
    'every-conflict-is-recorded',
    PRO,
    'a paid answer stamped like the pending one',
    APPLY,
    "(result='conflict' and (changed or not exists(",
    "(result='conflict' and (true or not exists(",
  ),
  fn(
    'an-inactive-owner-loses-it',
    PRO,
    'an inactive or banned account',
    APPLY,
    "where id=(p->>'accountId')::uuid;",
    "where id=(p->>'accountId')::uuid and status='active';",
  ),
  fn(
    'a-refund-leaves-the-queue',
    PRO,
    'a refund notification ends a queued analysis',
    APPLY,
    'perform private.pro_settle(held.owner_id);',
    'null;',
  ),
  fn(
    'used-on-any-day',
    ALLOWANCE,
    "yesterday's used allowance",
    'private.ai_used(uuid,text,date)',
    'and usage_day=p_day',
    'and usage_day<=p_day',
  ),
  fn(
    'a-time-ahead-is-taken',
    PRO,
    ORDER,
    APPLY,
    "if v_as_of>now()+interval '5 minutes' then",
    'if false then',
  ),
  fn(
    'a-replay-is-applied-again',
    PRO,
    REPLAY,
    APPLY,
    "if not found then return jsonb_build_object('outcome','duplicate','status',null); end if;",
    '',
  ),
  fn(
    'a-second-account-takes-it',
    PRO,
    RESTORE,
    APPLY,
    'if held.owner_id is null and coalesce(v_account,p_user) is not null then',
    'if coalesce(p_user,v_account) is not null then',
  ),
  fn(
    'the-conflict-is-silent',
    PRO,
    RESTORE,
    APPLY,
    "held.owner_id is distinct from p_user then 'conflict'",
    "held.owner_id is distinct from p_user and false then 'conflict'",
  ),
  fn(
    'the-caller-beats-the-store',
    PRO,
    BINDS,
    APPLY,
    'set owner_id=coalesce(v_account,p_user)',
    'set owner_id=coalesce(p_user,v_account)',
  ),
  fn(
    'every-delivery-is-a-purchase',
    PRO,
    EVENT,
    APPLY,
    "private.derived_uuid('purchase:'||v_provider||':'||v_id)",
    'gen_random_uuid()',
  ),
  fn(
    'pending-is-a-verified-purchase',
    PRO,
    EVENT,
    APPLY,
    "if held.state in ('active','grace') and",
    'if true or',
  ),
  fn(
    'a-grant-never-expires',
    PRO,
    OPERATOR,
    VIEW,
    "when g.expires_at>now() then 'pro_active'",
    "when g.expires_at is not null then 'pro_active'",
  ),
  fn('a-grant-has-no-limit', PRO, OPERATOR, NOTE, "interval '366 days'", "interval '3660 days'"),
  fn(
    'a-grant-needs-no-reason',
    PRO,
    OPERATOR,
    NOTE,
    'v_reason text:=btrim(p_reason);',
    "v_reason text:=coalesce(nullif(btrim(p_reason),''),'unstated');",
  ),
  ddl(
    'a-member-grants-itself',
    PRO,
    OPERATOR,
    'grant execute on function public.pro_grant_v1(uuid,timestamptz,text,text),private.pro_note(uuid,text,timestamptz,text,text) to authenticated',
    'revoke execute on function public.pro_grant_v1(uuid,timestamptz,text,text),private.pro_note(uuid,text,timestamptz,text,text) from authenticated',
  ),
  ddl(
    'the-store-record-can-be-edited',
    PRO,
    OPERATOR,
    'alter table private.store_events disable trigger store_events_append_only',
    'alter table private.store_events enable trigger store_events_append_only',
  ),
  fn(
    'a-revocation-leaves-the-queue',
    PRO,
    ENDS,
    SETTLE,
    'if private.ai_entitled(p_uid) then return; end if;',
    'if true then return; end if;',
  ),
  fn(
    'a-revocation-ends-a-sent-call',
    ALLOWANCE,
    'Pro revocation against dispatch',
    SETTLE,
    "and status='queued'",
    "and status in ('queued','processing')",
  ),
  fn(
    'the-allowance-is-unlimited',
    ALLOWANCE,
    LIMIT,
    ALLOW,
    "then return 'none'; end if;",
    'then null; end if;',
  ),
  fn(
    'one-more-than-the-limit',
    ALLOWANCE,
    LIMIT,
    ALLOW,
    '>=private.ai_limit(p_kind)',
    '>private.ai_limit(p_kind)',
  ),
  fn(
    'a-release-lands-today',
    ALLOWANCE,
    'stays in the day it was made',
    ALLOW,
    'r.kind,r.usage_day,p_event',
    "r.kind,(now() at time zone 'utc')::date,p_event",
  ),
  fn(
    'an-unbilled-cancel-keeps-the-place',
    ALLOWANCE,
    BILLED,
    CLOSE,
    "(a.allowance='reserved' or unbilled)",
    "a.allowance='reserved'",
  ),
  fn(
    'an-unknown-bill-gives-it-back',
    ALLOWANCE,
    BILLED,
    CLOSE,
    'unbilled:=not a.billed_before and',
    'unbilled:=true or',
  ),
  ddl(
    'a-billed-try-is-forgotten',
    ALLOWANCE,
    BILLED,
    'alter table private.ai_analyses disable trigger ai_analyses_billed_before',
    'alter table private.ai_analyses enable trigger ai_analyses_billed_before',
  ),
  source(
    'anyone-verifies',
    'verify takes the account from the session',
    "if (!user) return refuse(401, 'UNAUTHORIZED', 'Sign in first');",
    'if (user === undefined) return refuse(401, "UNAUTHORIZED", "Sign in first");',
  ),
  source(
    'the-body-names-the-account',
    'verify takes the account from the session',
    'Object.keys(value).length !== 2',
    'Object.keys(value).length < 2',
  ),
  source(
    'an-unsigned-notification-is-read',
    'unsigned or altered notification',
    "if (!notification) return refuse(401, 'SIGNATURE', 'The notification is not signed by the store');",
    "if (!notification) return json(200, { outcome: 'ignored' });",
  ),
  source(
    'any-size-is-read',
    'cut off at the limit',
    'if (size > MAX_BODY_BYTES) {',
    'if (false) {',
  ),
  source(
    'a-notification-for-nothing-is-acknowledged',
    'does not know yet is sent again',
    "503,\n    'PURCHASE_UNKNOWN',",
    "200,\n    'PURCHASE_UNKNOWN',",
  ),
  source(
    'an-outage-is-a-sign-out',
    'the session is checked with Auth and by the member gate',
    "if (!response.ok) throw new Error('store: the session could not be checked');",
    'if (!response.ok) return null;',
  ),
  source(
    'the-member-gate-is-skipped',
    'the session is checked with Auth and by the member gate',
    'return gate ? user.id : null;',
    'return user.id;',
  ),
];

/** Every source mutation's text is in its file, once. */
export function assertSourcesExist() {
  for (const { kind, name, file, from } of MUTATIONS)
    if (kind === 'source') {
      const found = readFileSync(join(REPO_ROOT, file), 'utf8').split(from).length - 1;
      if (found !== 1) throw new Error(`${name}: the text to break is in ${file} ${found} times`);
    }
}

const FINGERPRINT = `select string_agg(x, E'\\n' order by x) from (
 select 'function '||p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid))||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('public','private') and (p.proname like 'ai\\_%' or p.proname like 'pro\\_%' or p.proname like 'store\\_%')
 union all select 'trigger '||pg_get_triggerdef(oid)||tgenabled::text from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'private.%'
) s`;

function sql(db, text) {
  const out = db.psql(['-q', '-t', '-A', '-c', text]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}
const definition = (db, signature) =>
  sql(db, `select pg_get_functiondef('${signature}'::regprocedure)`);

/** One suite run: its exit status and the names of its failing checks. */
function runSuite(suite, dir) {
  const args =
    suite === UNIT ? ['--test', '--test-reporter=tap', ...UNIT_FILES] : [suite, dir, G15_API_URL];
  const run = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: run.status,
    failed: `${run.stdout}\n${run.stderr}`
      .split('\n')
      .map((line) => /^\s*not ok(?: \d+)? - (.*)$/.exec(line)?.[1])
      .filter(Boolean),
  };
}

function mutate(db, dir, mutation) {
  if (mutation.kind === 'source') {
    const path = join(REPO_ROOT, mutation.file);
    const original = readFileSync(path, 'utf8');
    try {
      writeFileSync(
        path,
        original.replace(mutation.from, () => mutation.to),
      );
      return runSuite(UNIT, dir);
    } finally {
      writeFileSync(path, original);
    }
  }
  const original = mutation.kind === 'function' ? definition(db, mutation.signature) : null;
  if (original !== null) {
    if (original.split(mutation.from).length !== 2)
      throw new Error(`${mutation.name}: the text to break is not once in ${mutation.signature}`);
    sql(db, `${original.replace(mutation.from, () => mutation.to)};`);
  } else sql(db, `${mutation.apply};`);
  try {
    return runSuite(mutation.suite, dir);
  } finally {
    sql(db, `${original ?? mutation.restore};`);
  }
}

if (invokedDirectly(import.meta.url)) {
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-g15.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G15_API_URL });
  if (db.container !== `supabase_db_${G15_PROJECT_ID}`)
    throw new Error('Not the G15 replay; refusing to break anything');
  assertSourcesExist();
  const selected = MUTATIONS.filter((m) => !names.length || names.includes(m.name));
  for (const suite of [UNIT, PRO, ALLOWANCE]) {
    const baseline = runSuite(suite, resolve(dir));
    if (baseline.status !== 0)
      throw new Error(`${suite} is not green before any mutation: ${baseline.failed.join('; ')}`);
    process.stdout.write(`baseline green: ${suite}\n`);
  }
  const before = sql(db, FINGERPRINT);
  let caught = 0;
  for (const mutation of selected) {
    const { status, failed } = mutate(db, resolve(dir), mutation);
    const hit = status !== 0 && failed.find((name) => name.includes(mutation.expect));
    caught += hit ? 1 : 0;
    process.stdout.write(
      hit
        ? `CAUGHT  ${mutation.name}: not ok - ${hit}\n`
        : `MISSED  ${mutation.name}: exit ${status}; failed: ${failed.join('; ') || 'nothing'}\n`,
    );
  }
  const same = sql(db, FINGERPRINT) === before;
  process.stdout.write(
    `\n${caught} of ${selected.length} mutations caught; database guards ${same ? 'restored' : 'NOT RESTORED'}\n`,
  );
  process.exitCode = caught === selected.length && same ? 0 : 1;
}
