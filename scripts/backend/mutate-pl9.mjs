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
  const start = migration.indexOf(`create function ${name}(`);
  assert.ok(start >= 0, `no function ${name} in the migration`);
  const open = migration.indexOf('$$', start);
  const end = migration.indexOf('$$;', open + 2) + 3;
  return migration.slice(start, end).replace('create function', 'create or replace function');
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
    'private.push_claim',
    "not private.flag_on('messaging')",
    'false',
    'messaging off:',
  ],
  [
    'receipt gaps are never counted',
    'private.ops_signals',
    'where c.last<>',
    'where false and c.last<>',
    'each seeded fault',
  ],
  [
    'a missed deadline is not counted',
    'private.ops_signals',
    'and j.deadline<=now())',
    'and false)',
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
let failures = 0;
for (const [why, apply, restore, check] of cases) {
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
  }
  const caught = out.stdout.split('\n').find((line) => line.startsWith(`not ok - ${check}`));
  if (!caught) failures += 1;
  process.stdout.write(`${caught ? 'caught ' : 'SURVIVED'} ${why}${caught ? `: ${caught}` : ''}\n`);
}
process.stdout.write(`\n${cases.length - failures}/${cases.length} mutants caught\n`);
process.exitCode = failures ? 1 : 0;
