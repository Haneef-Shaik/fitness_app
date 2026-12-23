import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import { AI3_API_URL, AI3_PROJECT_ID } from './replay-ai3.mjs';

// Guard mutation checks for AI-3. Each breaks one guard, runs the suite that must notice, and puts it back. A mutation is
// CAUGHT only if a failing check's name contains its `expect`. Database guards are broken on the disposable AI-3 replay only,
// never the shared stack, and a fingerprint of every AI function, grant and trigger must match afterwards. Source guards are
// edited in this checkout and restored byte for byte.
//   node scripts/backend/mutate-ai3.mjs <replay directory> [mutation name ...]

const UNIT_SUITE = 'unit';
const UNIT_FILES = ['scripts/backend/ai-worker.test.mjs'];
const DB_SUITES = [
  'scripts/backend/verify-ai-jobs.mjs',
  'scripts/backend/verify-ai-jobs-replay.mjs',
];
const WORKER = 'supabase/functions/_shared/ai/worker.ts';

const source = (name, expect, from, to) => ({
  name,
  expect,
  kind: 'source',
  file: WORKER,
  from,
  to,
});
const fn = (name, expect, signature, from, to, options = {}) => ({
  ...options,
  name,
  expect,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, expect, apply, restore) => ({ name, expect, kind: 'ddl', apply, restore });

const ACCEPT = 'private.ai_accept(uuid,uuid,uuid,text,text,text,uuid,date,text,text,uuid)';
const DISPATCH = 'private.ai_dispatch_open(uuid,text,bigint)'; // PL-9 wraps the old name in a flag check
const CONFIRM = 'private.ai_confirm(jsonb)';
const LISTED = 'needs a listed account and AI permission';
const AT_ONCE = 'confirmations sent at once';
const LOST = 'a lost call is never sent again';
const CANCEL = 'cancel and withdrawal before dispatch';

export const MUTATIONS = [
  source(
    'member-input-reaches-any-provider',
    'until DEC-08 is approved',
    "return env('AI_PROVIDER') === 'test' || env('AI_MEMBER_INPUT_APPROVED') === 'DEC-08';",
    'return !!env;',
  ),
  source(
    'a-large-picture-is-sent',
    'at most 2048 px',
    'if (size.width > MAX_IMAGE_EDGE || size.height > MAX_IMAGE_EDGE)',
    'if (size.width < 0)',
  ),
  fn(
    'anyone-is-entitled',
    LISTED,
    'private.ai_entitled(uuid)',
    "where t.user_id=p_uid and p.status='active')",
    "where t.user_id=p_uid and p.status='active') or true",
  ),
  fn(
    'permission-is-assumed',
    LISTED,
    'private.ai_consented(uuid)',
    'order by c.recorded_at desc,c.id desc limit 1),false)',
    'order by c.recorded_at desc,c.id desc limit 1),false) or true',
  ),
  fn(
    'a-candidate-is-logged-twice',
    AT_ONCE,
    CONFIRM,
    'cid) then continue; end if;',
    'cid) then null; end if;',
  ),
  fn(
    'anyone-reads-an-analysis',
    'another member and a signed-out caller',
    'private.ai_owned(uuid,uuid)',
    'where id=p_id and owner_id=p_uid',
    'where id=p_id',
  ),
  fn('no-open-job-limit', 'at most two analyses', ACCEPT, '>=2 then', '>=2000 then'),
  fn(
    'an-unconfigured-ledger-accepts',
    'a ledger that cannot reserve',
    ACCEPT,
    "if reserved<>'reserved' then",
    'if false then',
  ),
  fn(
    'the-cap-is-not-named',
    'a hit cap',
    ACCEPT,
    "if reserved='cap_exceeded' then",
    'if false then',
  ),
  fn(
    'a-withdrawn-member-is-dispatched',
    CANCEL,
    DISPATCH,
    'if not private.ai_consented(a.owner_id) then',
    'if false then',
  ),
  fn(
    'a-lost-call-is-sent-again',
    LOST,
    'private.ai_expire(uuid)',
    "elsif r.status='processing' then",
    'elsif false then',
  ),
  fn(
    'a-stalled-worker-requeues-a-live-call',
    'handed out again after its lease',
    'private.ai_finish_open(uuid,jsonb)',
    "if j.lease_owner is distinct from p->>'worker' then",
    'if false then',
  ),
  fn(
    'temporary-photos-stay',
    'temporary photos are removed',
    'private.ai_image_due(public.assets)',
    "interval '30 days'",
    "interval '3000 days'",
  ),
  fn(
    'the-generic-claim-takes-ai-jobs',
    'never takes an AI job',
    'private.job_claim(text,integer,integer)',
    "and kind not like 'ai.%'",
    '',
    { all: true },
  ),
  ddl(
    'any-member-uploads-a-food-photo',
    LISTED,
    'alter table public.assets disable trigger assets_food_photo_gate',
    'alter table public.assets enable trigger assets_food_photo_gate',
  ),
  ddl(
    'the-raw-answer-can-be-edited',
    'refuse updates and truncation',
    'alter table private.ai_outputs disable trigger ai_outputs_unchanged',
    'alter table private.ai_outputs enable trigger ai_outputs_unchanged',
  ),
  fn(
    'anyone-polls-an-analysis',
    'another member and a signed-out caller',
    'private.ai_get(uuid)',
    'and x.owner_id=uid;',
    ';',
  ),
  fn(
    'a-status-read-locks-the-row',
    'does not stop a wake from claiming',
    'private.ai_get(uuid)',
    'and x.owner_id=uid;',
    'and x.owner_id=uid for update;',
  ),
  ddl(
    'a-member-may-finish-a-job',
    'worker RPCs are the service role alone',
    'grant execute on function public.ai_finish_v1(uuid,jsonb),private.ai_finish(uuid,jsonb) to authenticated',
    'revoke execute on function public.ai_finish_v1(uuid,jsonb),private.ai_finish(uuid,jsonb) from authenticated',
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
   where n.nspname in ('public','private') and (p.proname like 'ai\\_%' or p.proname in ('job_claim','guard_ai_record','guard_food_photo_asset'))
 union all select 'trigger '||pg_get_triggerdef(oid)||tgenabled::text from pg_trigger where tgname like 'ai\\_%' or tgname='assets_food_photo_gate'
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
  const args = DB_SUITES.includes(suite)
    ? [suite, dir, AI3_API_URL]
    : ['--test', '--test-reporter=tap', ...UNIT_FILES];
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
    const broken = mutation.all
      ? original.replaceAll(mutation.from, () => mutation.to)
      : original.replace(mutation.from, () => mutation.to);
    sql(db, `${broken};`);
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
      'usage: node scripts/backend/mutate-ai3.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: AI3_API_URL });
  if (db.container !== `supabase_db_${AI3_PROJECT_ID}`)
    throw new Error('Not the AI-3 replay; refusing to break anything');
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
