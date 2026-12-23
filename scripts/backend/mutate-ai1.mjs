import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import { AI1_API_URL, AI1_PROJECT_ID } from './replay-ai1.mjs';

// Guard mutation checks for AI-1. Each breaks one guard, runs the suite that must notice, and puts it back. A mutation is CAUGHT
// only if a failing check's name contains its `expect`, so an unrelated failure never passes for the guard. Database guards are
// broken on the disposable AI-1 replay only, never the shared stack, and a fingerprint of every AI function, grant, trigger and
// constraint must match afterwards. Source guards are edited in this checkout and restored byte for byte.
//   node scripts/backend/mutate-ai1.mjs <replay directory> [mutation name ...]

const UNIT_SUITE = 'unit';
const UNIT_FILES = ['scripts/backend/ai-gateway.test.mjs', 'scripts/backend/ai-check.test.mjs'];
const DB_SUITE = 'scripts/backend/verify-ai.mjs';
/** The checks that switch a guard off run apart, on the replay only. */
const DB_SUITES = [DB_SUITE, 'scripts/backend/verify-ai-replay.mjs'];
const AI = 'supabase/functions/_shared/ai';

const source = (name, expect, file, from, to) => ({
  name,
  expect,
  kind: 'source',
  file: `${AI}/${file}`,
  from,
  to,
});
const fn = (name, expect, signature, from, to) => ({
  name,
  expect,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, expect, apply, restore) => ({ name, expect, kind: 'ddl', apply, restore });

// PL-9 put a flag check in front of it under its old name; the body is in _open.
const RESERVE = 'private.ai_spend_reserve_open(uuid,text,text,bigint)';
const CLOSE = 'private.ai_spend_close(uuid,text,bigint,integer,integer,text)';
const SINCE = 'private.ai_spend_since(date)';
const LOCK = "perform pg_advisory_xact_lock(hashtextextended('private.ai_spend',0));";
const DEPLOYED = 'a deployed configuration with the test provider refuses to start';
const NOT_LOCAL = 'anything that is not a local stack address counts as deployed';
const NO_DEFAULT = 'there is no default and no fallback provider';

export const MUTATIONS = [
  // ---- box 1 ----
  source(
    'deployed-may-run-the-test-provider',
    DEPLOYED,
    'config.ts',
    "if (!isLocalStack(env('SUPABASE_URL')))",
    'if (false)',
  ),
  source(
    'any-host-is-local',
    NOT_LOCAL,
    'config.ts',
    'LOCAL_HOSTS.has(url.hostname)',
    'Boolean(url.hostname)',
  ),
  source('https-is-local', NOT_LOCAL, 'config.ts', "url.protocol === 'http:' && ", ''),
  source(
    'test-provider-by-default',
    NO_DEFAULT,
    'config.ts',
    "const provider = env('AI_PROVIDER');",
    "const provider = env('AI_PROVIDER') ?? 'test';",
  ),
  source('no-key-is-accepted', NO_DEFAULT, 'config.ts', 'if (!apiKey) throw', 'if (false) throw'),
  // ---- box 2, the gateway ----
  source(
    'a-refused-reservation-calls-anyway',
    'no refused reservation reaches the provider',
    'gateway.ts',
    "if (status !== 'reserved')",
    'if (false)',
  ),
  source(
    'an-unclear-failure-is-released',
    'one that may have been billed keeps its reservation',
    'gateway.ts',
    "error.billed === 'no'",
    'true',
  ),
  source(
    'the-model-check-is-ignored',
    'an unlisted model is never called',
    'gateway.ts',
    'if (unusable) return fail(unusable);',
    '',
  ),
  source(
    'long-text-is-sent',
    'input outside the limits',
    'gateway.ts',
    'text!.length <= AI_LIMITS.maxTextChars',
    'true',
  ),
  source('the-sdk-retries', 'is not retried', 'anthropic.ts', 'maxRetries: 0,', 'maxRetries: 1,'),
  source(
    'the-address-follows-the-environment',
    'at the fixed address',
    'anthropic.ts',
    'baseURL: API_URL,',
    '',
  ),
  source(
    'any-caller-may-check',
    'answers only an operator POST',
    'check.ts',
    "if (!isServiceRoleBearer(request.headers.get('authorization')))",
    'if (!isServiceRoleBearer)',
  ),
  source(
    'another-model-is-asked',
    'asked for the pinned model',
    'gateway.ts',
    'model: AI_MODEL.id,\n          maxOutputTokens',
    "model: 'other-model',\n          maxOutputTokens",
  ),
  source(
    'more-output-than-reserved',
    'asked for the pinned model',
    'gateway.ts',
    'maxOutputTokens: AI_LIMITS.maxOutputTokens,',
    'maxOutputTokens: 64_000,',
  ),
  source(
    'a-conflict-is-released',
    'classified as billed or not',
    'anthropic.ts',
    'status === 409 || ',
    '',
  ),
  source(
    'requests-are-traced',
    'neither retries, logs, traces',
    'anthropic.ts',
    'openTelemetry: false,',
    '',
  ),
  source(
    'requests-are-logged',
    'neither retries, logs, traces',
    'anthropic.ts',
    "logLevel: 'off',",
    '',
  ),
  // ---- box 2, the ledger ----
  fn(
    'the-month-is-only-today',
    'a charge from earlier this month',
    RESERVE,
    "private.ai_spend_since(date_trunc('month',today)::date)+p_micros",
    'private.ai_spend_since(today)+p_micros',
  ),
  fn(
    'no-daily-cap',
    'the daily cap and the monthly cap each bind',
    RESERVE,
    'private.ai_spend_since(today)+p_micros>cap.daily_micros',
    'false',
  ),
  fn(
    'no-monthly-cap',
    'the daily cap and the monthly cap each bind',
    RESERVE,
    "private.ai_spend_since(date_trunc('month',today)::date)+p_micros>cap.monthly_micros",
    'false',
  ),
  fn('no-ledger-lock', 'waits for it and is refused', RESERVE, LOCK, ''),
  fn(
    'no-cap-means-unlimited',
    'with no cap configured',
    RESERVE,
    "return jsonb_build_object('status','not_configured');",
    'cap.daily_micros:=1000000000000;cap.monthly_micros:=1000000000000;',
  ),
  fn(
    'a-dispatch-id-is-reused',
    'a dispatch ID permits one call only',
    RESERVE,
    "return jsonb_build_object('status','duplicate');",
    'null;',
  ),
  fn(
    'settling-does-not-replace',
    'settling replaces the reservation',
    SINCE,
    'coalesce(f.micros,r.micros)',
    'r.micros',
  ),
  fn(
    'a-settlement-is-overwritten',
    'the first of either is final',
    CLOSE,
    "return jsonb_build_object('status','already_final');",
    'null;',
  ),
  fn(
    'a-settlement-moves-to-today',
    'charged to the day of its reservation',
    CLOSE,
    'held.charged_day,p_input',
    "(now() at time zone 'utc')::date,p_input",
  ),
  // Dropped, not disabled: the suite re-enables the table's triggers after it backdates a row.
  ddl(
    'the-ledger-can-be-edited',
    'append-only',
    'drop trigger ai_spend_events_append_only on private.ai_spend_events',
    'create trigger ai_spend_events_append_only before update or delete on private.ai_spend_events for each row execute function private.guard_ai_spend()',
  ),
  ddl(
    'a-member-may-reserve',
    'no member or visitor',
    `grant execute on function public.ai_spend_reserve_v1(uuid,text,text,bigint),private.ai_spend_reserve(uuid,text,text,bigint) to authenticated;grant usage on schema private to authenticated`,
    `revoke execute on function public.ai_spend_reserve_v1(uuid,text,text,bigint),private.ai_spend_reserve(uuid,text,text,bigint) from authenticated`,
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
   where n.nspname in ('public','private') and p.proname like 'ai\\_%' or p.proname='guard_ai_spend'
 union all select 'trigger '||pg_get_triggerdef(oid)||tgenabled::text from pg_trigger where tgname like 'ai\\_spend\\_%'
 union all select 'constraint '||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid in ('private.ai_spend_caps'::regclass,'private.ai_spend_events'::regclass)
 union all select 'schema '||coalesce(nspacl::text,'') from pg_namespace where nspname='private'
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
  const args = DB_SUITES.includes(suite) ? [suite, dir, AI1_API_URL] : ['--test', ...UNIT_FILES];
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
      return runSuite(UNIT_SUITE, dir);
    } finally {
      writeFileSync(path, original);
    }
  }
  const original = mutation.kind === 'function' ? definition(db, mutation.signature) : null;
  if (original !== null) {
    if (!original.includes(mutation.from))
      throw new Error(`${mutation.name}: the text to break is not in ${mutation.signature}`);
    sql(db, `${original.replace(mutation.from, () => mutation.to)};`);
  } else sql(db, `${mutation.apply};`);
  try {
    const runs = DB_SUITES.map((suite) => runSuite(suite, dir));
    return {
      status: runs.find((run) => run.status !== 0)?.status ?? 0,
      failed: runs.flatMap((run) => run.failed),
    };
  } finally {
    sql(db, `${original ?? mutation.restore};`);
  }
}

if (invokedDirectly(import.meta.url)) {
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-ai1.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: AI1_API_URL });
  if (db.container !== `supabase_db_${AI1_PROJECT_ID}`)
    throw new Error('Not the AI-1 replay; refusing to break anything');
  assertSourcesExist();
  const selected = MUTATIONS.filter((m) => !names.length || names.includes(m.name));
  for (const suite of [UNIT_SUITE, ...DB_SUITES]) {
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
