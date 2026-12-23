import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, REPO_ROOT } from './local-stack.mjs';
import { AP3_API_URL, AP3_PROJECT_ID } from './replay-ap3.mjs';

// Guard mutation checks for AP-3. Each one breaks a guard on the disposable AP-3 replay (never the shared stack), runs
// verify-progression, and puts the guard back. A mutation must name the check that has to fail through `expect`.
//   node scripts/backend/mutate-ap3.mjs <replay directory>

const NEXT = 'private.progression_next(jsonb)';
const STALLED = 'private.progression_stalled(jsonb,numeric)';
const PLAN = 'private.plan_prescription(uuid,jsonb,jsonb)';
const fn = (name, signature, from, to, expect) => ({
  name,
  kind: 'function',
  suite: 'progression',
  signature,
  from,
  to,
  expect,
  why: name,
});

export const MUTATIONS = [
  fn(
    'missed reps advance the load',
    NEXT,
    "if (last ->> 'failed')::boolean then\n    run := private.progression_stalled(reads, 0.005)",
    'if false then\n    run := private.progression_stalled(reads, 0.005)',
    'linear: one missed rep holds the load',
  ),
  fn(
    'a left-out set is ignored',
    NEXT,
    "if not (last ->> 'complete')::boolean then\n    return private.progression_out('hold', case when light",
    "if false then\n    return private.progression_out('hold', case when light",
    'linear: a skipped set holds the load',
  ),
  fn(
    'a lighter load counts',
    NEXT,
    'round(asked - lowest, 6) > 0.005',
    'false',
    'lighter load than the accepted target',
  ),
  fn(
    'a light set is not a miss',
    NEXT,
    'failed := failed or (complete and light);',
    '',
    'three sessions with a light set',
  ),
  fn(
    'a light attempt is counted at what was lifted',
    NEXT,
    'key := case when light then asked else key end;',
    '',
    'light sets and missed reps at one load',
  ),
  fn(
    'the snap tolerance is judged on raw figures',
    NEXT,
    'round(abs(lowest - asked), 6) <= 0.005',
    'abs(lowest - asked) <= 0.005',
    'a target load a hair over the tolerance',
  ),
  fn(
    'the mixed-load tolerance is judged on raw figures',
    NEXT,
    'round(highest - lowest, 6) > 0.005',
    'highest - lowest > 0.005',
    'loads a hair over the tolerance apart',
  ),
  fn(
    'a lighter all-out set advances',
    NEXT,
    "if (top ->> 'loadKg') is null or round(lowest - (top ->> 'loadKg')::numeric, 6) > 0.005 then",
    'if false then',
    'a lighter all-out set',
  ),
  fn(
    'a load within rounding is not snapped',
    NEXT,
    'if asked is not null and round(abs(lowest - asked), 6) <= 0.005 then lowest := asked; end if;',
    '',
    'within rounding of the accepted target',
  ),
  fn(
    'mixed loads are advanced',
    NEXT,
    'round(highest - lowest, 6) > 0.005',
    'false',
    'different loads with no target',
  ),
  fn(
    'assistance gains load',
    NEXT,
    "elsif ex_basis = 'assistance' then",
    'elsif false then',
    'assistance never gains load',
  ),
  fn(
    'an unmarked top set is inferred',
    NEXT,
    "is distinct from (top ->> 'id')",
    'is null and false',
    'no marked top set holds',
  ),
  fn(
    'a short top set advances',
    NEXT,
    "coalesce((rule ->> 'threshold')::integer, reps_max) then",
    '0 then',
    'short of the threshold holds',
  ),
  fn(
    'one high set qualifies double progression',
    NEXT,
    "if kind = 'double' and reps < reps_max then",
    'if false then',
    'one high-rep set does not qualify',
  ),
  fn(
    'an unconfirmed step is assumed',
    NEXT,
    "step := (rule ->> 'step')::numeric;",
    "step := coalesce((rule ->> 'step')::numeric, 2.5);",
    'unconfirmed weight step',
  ),
  fn(
    'the increment is not rounded to the step',
    NEXT,
    "added := floor(coalesce((rule ->> 'increment')::numeric, step) / step + 0.000000001) * step;",
    "added := coalesce((rule ->> 'increment')::numeric, step);",
    'cannot make is not exceeded',
  ),
  fn(
    'a deload is no lighter',
    NEXT,
    'in_unit * 90 / 100',
    'in_unit',
    'the third failure at one load',
  ),
  fn(
    'a deload may be nothing',
    NEXT,
    'if down <= 0 then',
    'if false then',
    'never rounds to nothing',
  ),
  fn(
    'two failures make a stall',
    STALLED,
    'jsonb_array_length(run) = 3',
    'jsonb_array_length(run) = 2',
    'the third failure',
  ),
  fn(
    'a met session does not break the run',
    STALLED,
    "not (r ->> 'failed')::boolean or ",
    '',
    'a met session breaks the run',
  ),
  fn(
    'a declined session counts as a miss',
    STALLED,
    "exit when (r ->> 'overridden')::boolean;",
    '',
    'a declined session is not one of the three',
  ),
  fn(
    'an accepted deload keeps the run',
    STALLED,
    "exit when (r ->> 'deload')::boolean;",
    '',
    'an accepted deload resets the run',
  ),
  fn(
    'prescription.save drops the rule',
    PLAN,
    "jsonb_build_object('progression', p_payload -> 'progression')",
    "'{}'::jsonb",
    'prescription.save keeps the rule',
  ),
  {
    name: 'the rule functions are open to members',
    kind: 'ddl',
    suite: 'progression',
    apply: 'grant execute on function private.progression_next(jsonb) to authenticated',
    restore: 'revoke execute on function private.progression_next(jsonb) from authenticated',
    expect: 'private to the database',
    why: 'the rule functions are open to members',
  },
];

const runSuite = (dir) => () => {
  const run = spawnSync(
    process.execPath,
    ['scripts/backend/verify-progression.mjs', dir, AP3_API_URL],
    { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return {
    status: run.status,
    failed: `${run.stdout}\n${run.stderr}`
      .split('\n')
      .filter((line) => /^not ok - /.test(line))
      .map((line) => line.replace(/^not ok - /, '')),
  };
};

if (invokedDirectly(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? '');
  const db = localDatabase({ projectDir: dir, expectedApiUrl: AP3_API_URL });
  if (db.container !== `supabase_db_${AP3_PROJECT_ID}`)
    throw new Error('Not the AP-3 replay; refusing to mutate');
  let missed = 0;
  for (const mutation of MUTATIONS) {
    const out = mutate(db, dir, mutation, { suite: runSuite(dir) });
    const hit = out.failed.find((name) => name.includes(mutation.expect));
    if (!hit) missed += 1;
    process.stdout.write(
      `${hit ? 'CAUGHT' : 'MISSED'} ${mutation.name}: ${hit ? `not ok - ${hit}` : `no failing check names "${mutation.expect}"`} (${out.failed.length} failing)\n`,
    );
  }
  process.stdout.write(`\n${MUTATIONS.length - missed} of ${MUTATIONS.length} mutations caught\n`);
  process.exitCode = missed ? 1 : 0;
}
