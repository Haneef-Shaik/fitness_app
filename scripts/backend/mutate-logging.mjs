import { spawnSync } from 'node:child_process';
import { REPO_ROOT, invokedDirectly } from './local-stack.mjs';
import { REPLAY_API_URL, REPLAY_PROJECT_ID, REPLAY_SUITES } from './replay-logging.mjs';

// MB-3 mutation checks for the guards the durable outbox depends on (replay, stored outcomes, base revisions, one active
// workout, dependencies, account binding, row-level security). Each one breaks a guard on the disposable replay (never the
// shared stack), runs verify-logging, requires a check whose title contains `expect` to fail (a failure elsewhere, a timeout or
// a hiccup does not count), restores the original, proves the restore is identical and runs the suite again.
// usage: node scripts/backend/mutate-logging.mjs <replay directory> [text in the mutation name, to run only those]
const DB = `supabase_db_${REPLAY_PROJECT_ID}`;

function psql(sql) {
  const run = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'],
    { input: sql, encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(`psql failed: ${run.stderr || run.stdout}`);
  return run.stdout.trim();
}
const definitionOf = (signature) =>
  psql(`select pg_get_functiondef('${signature}'::regprocedure);`);

/** Rewrites one function body: `from` must occur, so a mutation that no longer matches the source fails loudly. */
function fn(name, expect, signature, from, to) {
  return {
    name,
    expect,
    apply: () => {
      const original = definitionOf(signature);
      if (!original.includes(from))
        throw new Error(`${name}: the text to break is not in ${signature}`);
      psql(`${original.split(from).join(to)};`);
    },
    snapshot: () => definitionOf(signature),
    restoreFrom: (original) => void psql(`${original};`),
    current: () => definitionOf(signature),
  };
}
/** Breaks a policy, grant, index or trigger with SQL; `probe` reads the state back so the restore can be compared. */
function sql(name, expect, breakSql, fixSql, probe) {
  return {
    name,
    expect,
    apply: () => void psql(breakSql),
    snapshot: () => psql(probe),
    restoreFrom: () => void psql(fixSql),
    current: () => psql(probe),
  };
}
/** Breaks several guards at once, for a rule that two layers hold (either alone keeps the rule). */
function together(name, expect, ...parts) {
  return {
    name,
    expect,
    apply: () => parts.forEach((part) => part.apply()),
    snapshot: () => JSON.stringify(parts.map((part) => part.snapshot())),
    restoreFrom: (original) =>
      JSON.parse(original).forEach((one, index) => parts[index].restoreFrom(one)),
    current: () => JSON.stringify(parts.map((part) => part.current())),
  };
}

const CORE = 'private.apply_member_operation_core(jsonb)';
const SESSIONS = 'private.apply_member_operation_sessions(jsonb)';

export const MUTATIONS = [
  together(
    'the stored outcome is returned for any input under its operation id (both layers)',
    'changed input under a used operation id is refused',
    fn('sessions: input hash', '', SESSIONS, 'previous.request_hash<>fingerprint', 'false'),
    fn('core: input hash', '', CORE, 'old_outcome.request_hash<>fingerprint', 'false'),
  ),
  together(
    "another member may replay a member's operation id (both layers)",
    'B cannot replay A',
    fn(
      'sessions: outcome owner',
      '',
      SESSIONS,
      'previous.owner_id<>uid or',
      'false and previous.owner_id<>uid or',
    ),
    fn(
      'core: outcome owner',
      '',
      CORE,
      'old_outcome.owner_id<>uid or',
      'false and old_outcome.owner_id<>uid or',
    ),
  ),
  together(
    'an operation that names another owner is applied under the caller (both layers)',
    'queued operation sent under',
    fn(
      'sessions: envelope owner',
      '',
      SESSIONS,
      "or uid<>(p_operation->>'ownerId')::uuid then",
      'then',
    ),
    fn('core: envelope owner', '', CORE, "or (p_operation->>'ownerId')::uuid<>uid then", 'then'),
  ),
  fn(
    'an applied operation leaves no stored outcome, so a replay applies again',
    'a set commit sent twice returns the original outcome',
    CORE,
    'insert into public.mutation_outcomes(id,owner_id,entity_id,kind,result,request_hash) values(oid,uid,eid,kind,result,fingerprint);',
    '',
  ),
  fn(
    'a stale base revision is accepted',
    'a stale base revision is refused',
    CORE,
    'if workout.revision<>base then',
    'if false and workout.revision<>base then',
  ),
  fn(
    'a finished workout takes more sets',
    'a finished workout takes no more sets',
    CORE,
    "if workout.status<>'in_progress' then",
    "if false and workout.status<>'in_progress' then",
  ),
  together(
    'a second active workout is allowed (the check and the unique index)',
    'two devices start offline workouts',
    fn(
      'core: active workout check',
      '',
      CORE,
      "if exists(select 1 from public.workout_sessions where owner_id=uid and status='in_progress' and deleted_at is null)",
      "if false and exists(select 1 from public.workout_sessions where owner_id=uid and status='in_progress' and deleted_at is null)",
    ),
    sql(
      'one_active_workout index',
      '',
      'drop index public.one_active_workout;',
      "create unique index one_active_workout on public.workout_sessions using btree (owner_id) where ((status = 'in_progress'::text) and (deleted_at is null));",
      "select indexdef from pg_indexes where indexname = 'one_active_workout';",
    ),
  ),
  fn(
    'an operation runs before the one it depends on was applied',
    'operations replay in order',
    CORE,
    'if not exists(select 1 from public.mutation_outcomes where id=dep::uuid and owner_id=uid) then',
    'if false and not exists(select 1 from public.mutation_outcomes where id=dep::uuid and owner_id=uid) then',
  ),
  fn(
    'a set with no reps is stored',
    'invalid set values are refused',
    CORE,
    "if (ex_type in ('resistance','bodyweight') and set_data->>'reps' is null) or",
    "if false and (ex_type in ('resistance','bodyweight') and set_data->>'reps' is null) or",
  ),
  sql(
    'any member reads every set',
    'another member reads none of the sets',
    'alter policy owner_read on public.performed_sets using (true);',
    'alter policy owner_read on public.performed_sets using ((owner_id = (select auth.uid())) and (select private.member_active()));',
    "select qual from pg_policies where tablename = 'performed_sets' and policyname = 'owner_read';",
  ),
  sql(
    'any member reads every stored outcome',
    'another member reads none of the sets',
    'alter policy owner_read on public.mutation_outcomes using (true);',
    'alter policy owner_read on public.mutation_outcomes using ((owner_id = (select auth.uid())) and (select private.member_active()));',
    "select qual from pg_policies where tablename = 'mutation_outcomes' and policyname = 'owner_read';",
  ),
  sql(
    'any member reads every workout',
    'another member reads none of the sets',
    'alter policy owner_read on public.workout_sessions using (true);',
    'alter policy owner_read on public.workout_sessions using ((owner_id = (select auth.uid())) and (select private.member_active()));',
    "select qual from pg_policies where tablename = 'workout_sessions' and policyname = 'owner_read';",
  ),
];

/** The non-passing lines of a suite run: the failed check titles and their reasons. */
const failingLines = (run) =>
  `${run.stdout}\n${run.stderr}`
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('ok - '));

function runSuite(dir) {
  const [script, ...rest] = REPLAY_SUITES[0];
  const run = spawnSync(process.execPath, [script, dir, ...rest], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return { status: run.status, lines: failingLines(run) };
}

export function runMutation(mutation, dir, run = runSuite) {
  const original = mutation.snapshot();
  let broken;
  let problem = null;
  try {
    mutation.apply();
    broken = run(dir);
  } catch (error) {
    problem = String(error.message ?? error).slice(0, 300);
  } finally {
    mutation.restoreFrom(original);
  }
  const restoredExactly = mutation.current() === original;
  const caught =
    !problem && broken.status !== 0 && broken.lines.some((line) => line.includes(mutation.expect));
  const after = restoredExactly && !problem ? run(dir) : { status: 1 };
  return {
    mutation: mutation.name,
    expect: mutation.expect,
    caught,
    problem,
    firstFailures: problem ? [] : (broken.lines ?? []).slice(0, 3),
    restoredExactly,
    greenAfterRestore: after.status === 0,
  };
}

function main(dir, only) {
  if (!dir)
    throw new Error(
      'usage: node scripts/backend/mutate-logging.mjs <replay directory> [parts of mutation names joined by |]',
    );
  const baseline = runSuite(dir);
  if (baseline.status !== 0)
    throw new Error(
      `verify-logging is not green before any mutation: ${baseline.lines.join(' | ')}`,
    );
  process.stdout.write(`baseline: verify-logging passes on ${REPLAY_API_URL}\n`);
  const rows = [];
  for (const mutation of MUTATIONS.filter(
    (one) => !only || only.split('|').some((part) => one.name.includes(part)),
  )) {
    const row = runMutation(mutation, dir);
    rows.push(row);
    process.stdout.write(`${JSON.stringify(row)}\n`);
  }
  const bad = rows.filter((row) => !row.caught || !row.restoredExactly || !row.greenAfterRestore);
  process.stdout.write(
    bad.length
      ? `\n${bad.length} of ${rows.length} mutations were not caught by the named check or not restored: ${bad.map((row) => row.mutation).join('; ')}\n`
      : `\nall ${rows.length} mutations were caught by the check named for them, restored exactly, and the suite passed again\n`,
  );
  process.exitCode = bad.length ? 1 : 0;
}

if (invokedDirectly(import.meta.url)) main(process.argv[2], process.argv[3]);
