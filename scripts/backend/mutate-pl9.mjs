import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { localDatabase, LOCAL_API_URL, REPO_ROOT } from './local-stack.mjs';

// Mutation checks for PL-9's database guards: each breaks one guard on a disposable replay, runs verify-ops, requires the
// named check to fail, and puts the guard back from the migration. It never touches the shared stack. Usage:
//   node scripts/backend/mutate-pl9.mjs <replay directory> <replay API URL>

const [projectDir, apiUrl] = process.argv.slice(2);
if (!projectDir || !apiUrl || apiUrl === LOCAL_API_URL)
  throw new Error(
    'usage: mutate-pl9.mjs <replay directory> <replay API URL> (never the shared stack)',
  );
const db = localDatabase({ projectDir, expectedApiUrl: apiUrl });
const migration = readFileSync(
  join(REPO_ROOT, 'supabase/migrations/20270109090000_pl9_flags_signals.sql'),
  'utf8',
);

/** The migration's own definition of one function, as a `create or replace`. */
function original(name) {
  const found = new RegExp(`create (or replace )?function ${name.replace('.', '\\.')}\\(`).exec(
    migration,
  );
  assert.ok(found, `no function ${name} in the migration`);
  const start = found.index;
  const open = migration.indexOf('$$', start);
  const end = migration.indexOf('$$;', open + 2) + 3;
  return migration.slice(start, end).replace(/^create function/, 'create or replace function');
}
const run = (sql) => {
  const out = db.psql(['-q'], sql);
  assert.equal(out.status, 0, out.stderr);
};
function broken(name, find, put) {
  const text = original(name);
  assert.ok(text.includes(find), `${name}: "${find}" is not in the definition`);
  return text.replaceAll(find, put);
}

const MUTANTS = [
  [
    'every flag reads as on',
    'private.flag_on',
    'where flag=p_flag),true)',
    'where flag=p_flag and false),true)',
    'gym off:',
  ],
  [
    'the gym gate never closes',
    'gate.pre_request',
    "if closed and not private.flag_on('gym')",
    'if false',
    'gym off:',
  ],
  [
    'the gym gate misses my_gym_ calls',
    'gate.pre_request',
    '|my_gym_',
    '',
    'every gym table and every client call',
  ],
  [
    'an AI reservation ignores the flag',
    'private.ai_spend_reserve',
    "not private.flag_on('ai')",
    'false',
    'AI off: a request is refused',
  ],
  [
    'a queued job is dispatched with AI off',
    'private.ai_dispatch',
    "not private.flag_on('ai')",
    'false',
    'AI off: a job accepted before',
  ],
  [
    'a failed call is retried with AI off',
    'private.ai_finish',
    "not private.flag_on('ai')",
    'false',
    'AI off: a call that fails after',
  ],
  [
    'gym messages are claimed with messaging off',
    'private.message_claim',
    "not private.flag_on('messaging') or",
    '',
    'messaging off:',
  ],
  [
    'pushes are claimed with messaging off',
    'public.push_claim_v1',
    "when private.flag_on('messaging')",
    'when true',
    'messaging off:',
  ],
  [
    'the gym switch closes every route, logging included',
    'gate.pre_request',
    "if closed and not private.flag_on('gym')",
    "if not private.flag_on('gym')",
    'all three off',
  ],
  [
    'gym tables stay readable through another table',
    'private.gym_layer_on',
    "private.flag_on('gym')",
    'true',
    'gym off:',
  ],
  [
    'held work is counted as late',
    'private.ops_signals',
    "v_gym boolean:=private.flag_on('gym');v_messaging boolean:=private.flag_on('messaging');",
    'v_gym boolean:=true;v_messaging boolean:=true;',
    'queued messages and pushes',
  ],
  [
    'a replaced failed export stays overdue',
    'private.ops_signals',
    "n.status='succeeded'",
    "n.status='never'",
    'an overdue or near erasure',
  ],
  [
    'a finished erasure counts as overdue',
    'private.ops_signals',
    'e.completed_at is null and e.due_at<=now()',
    'e.due_at<=now()',
    'an overdue or near erasure',
  ],
  [
    'AI spend is not measured',
    'private.ops_signals',
    'when cap.daily_micros>0 then',
    'when false then',
    'the AI cost',
  ],
  [
    'receipt gaps are never counted',
    'private.ops_signals',
    'where c.last<>',
    'where false and c.last<>',
    'real receipts make a whole series',
  ],
  [
    'a missed deadline is not counted',
    'private.ops_signals',
    "'failed') and j.deadline<=now()",
    "'failed') and false",
    'each seeded fault',
  ],
];
const EXTRA = [
  [
    'a signed-in member may read the signals',
    'grant execute on function private.ops_signals(),public.ops_signals_v1() to authenticated;',
    'revoke execute on function private.ops_signals(),public.ops_signals_v1() from authenticated;',
    'only the service role',
  ],
  [
    'a gym table lacks the second lock',
    'alter policy pl9_gym_layer on public.gym_plans rename to pl9_gym_layer_away;',
    'alter policy pl9_gym_layer_away on public.gym_plans rename to pl9_gym_layer;',
    'every gym table and every client call',
  ],
  [
    'the change history can be rewritten',
    'alter table private.feature_flag_changes disable trigger user;',
    'alter table private.feature_flag_changes enable trigger user;',
    'a flag change needs a reason',
  ],
];

const cases = [
  ...MUTANTS.map(([why, name, find, put, check]) => [
    why,
    broken(name, find, put),
    original(name),
    check,
  ]),
  ...EXTRA,
];
// A mutant can stop the suite from switching a flag back (one closes the flag call itself), so each case starts from all on.
const RESET = `do $$ begin if to_regclass('private.feature_flags_away') is not null then
  alter table private.feature_flags_away rename to feature_flags; end if; end $$;
  update private.feature_flags set enabled=true;`;
let failures = 0;
for (const [why, apply, restore, check] of cases) {
  run(RESET);
  run(apply);
  let out;
  try {
    out = spawnSync(process.execPath, ['scripts/backend/verify-ops.mjs', projectDir, apiUrl], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
  } finally {
    run(restore);
    run(RESET);
  }
  const caught = out.stdout.split('\n').find((line) => line.startsWith(`not ok - ${check}`));
  if (!caught) failures += 1;
  process.stdout.write(`${caught ? 'caught ' : 'SURVIVED'} ${why}${caught ? `: ${caught}` : ''}\n`);
}
process.stdout.write(`\n${cases.length - failures}/${cases.length} mutants caught\n`);
process.exitCode = failures ? 1 : 0;
