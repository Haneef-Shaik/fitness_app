import { spawnSync } from 'node:child_process';
import { REPO_ROOT, invokedDirectly } from './local-stack.mjs';

// The replay the checks run on: the MB-3.merge replay (600xx, both suites) by default, or the MB-3 replay (567xx, whose suite
// list is the logging suite only) with FITLOG_MUTATE_REPLAY=logging. Either must have been built from the current migrations.
const { REPLAY_API_URL, REPLAY_PROJECT_ID, REPLAY_SUITES } = await import(
  process.env.FITLOG_MUTATE_REPLAY === 'logging' ? './replay-logging.mjs' : './replay-merge.mjs'
);

// MB-3 mutation checks for the guards the durable outbox depends on (replay, stored outcomes, base revisions, one active
// workout, dependencies, account binding, row-level security). Each one breaks a guard on the disposable replay (never the
// shared stack), runs the replay's suites (verify-logging, verify-set-merge), requires a check whose title contains `expect` to fail (a failure elsewhere, a timeout or
// a hiccup does not count), restores the original, proves the restore is identical and runs the suite again.
// usage: node scripts/backend/mutate-logging.mjs <replay directory> [text in the mutation name, to run only those]
// MB-3.merge moved set.commit into private.apply_set_commit, so its guards are broken there; the older layers (sessions, core) still
// hold every other workout operation and keep their mutants, each now reached by a non-set operation in verify-logging.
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
const SET_COMMIT = 'private.apply_set_commit(jsonb)';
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
    'set.commit: the stored outcome is returned for any input under its operation id',
    'changed input under a used operation id is refused',
    SET_COMMIT,
    'previous.request_hash <> fingerprint',
    'false',
  ),
  fn(
    "set.commit: another member may replay a member's operation id",
    'B cannot replay A',
    SET_COMMIT,
    'previous.owner_id <> uid or',
    'false and previous.owner_id <> uid or',
  ),
  fn(
    'set.commit: an operation that names another owner is applied under the caller',
    'queued operation sent under',
    SET_COMMIT,
    "if (p_operation ->> 'ownerId')::uuid is distinct from uid then",
    'if false then',
  ),
  fn(
    'set.commit: an applied commit leaves no stored outcome, so a replay applies again',
    'a set commit sent twice returns the original outcome',
    SET_COMMIT,
    "insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, 'set.commit', result, fingerprint);",
    '',
  ),
  fn(
    'set.commit: a finished workout takes more sets (also on a stale base)',
    'a finished workout takes no more sets',
    SET_COMMIT,
    "if w.status <> 'in_progress' then",
    "if false and w.status <> 'in_progress' then",
  ),
  fn(
    'set.commit: a commit runs before the operation it depends on was applied',
    'operations replay in order',
    SET_COMMIT,
    'if not exists (select 1 from public.mutation_outcomes where id = dep::uuid and owner_id = uid) then',
    'if false and not exists (select 1 from public.mutation_outcomes where id = dep::uuid and owner_id = uid) then',
  ),
  fn(
    'set.commit: a set with no reps is stored',
    'invalid set values are refused',
    SET_COMMIT,
    "if (ex_type in ('resistance', 'bodyweight') and new_set ->> 'reps' is null) or",
    "if false and (ex_type in ('resistance', 'bodyweight') and new_set ->> 'reps' is null) or",
  ),
  fn(
    'set.commit: a set for an exercise the workout does not hold is stored',
    'a merged set for an exercise the other device removed is refused',
    SET_COMMIT,
    'if instance is null then',
    'if false and instance is null then',
  ),
  fn(
    'set.commit: a base ahead of the workout is accepted',
    'a commit written against a revision the workout never reached is refused',
    SET_COMMIT,
    'if base > w.revision then',
    'if false and base > w.revision then',
  ),
  fn(
    'set.commit: a base below 1 is accepted',
    'a commit written against a revision the workout never reached is refused',
    SET_COMMIT,
    'or base < 1 or',
    'or',
  ),
  fn(
    'set.commit: a commit is refused on any stale base again (the merge is gone)',
    'two devices log new sets from the same revision',
    SET_COMMIT,
    'if base > w.revision then',
    'if base <> w.revision then',
  ),
  fn(
    'set.commit: the outcome says base + 1, not where the commit landed',
    'two devices log new sets from the same revision',
    SET_COMMIT,
    "jsonb_build_object('id', eid, 'revision', new_revision)",
    "jsonb_build_object('id', eid, 'revision', base + 1)",
  ),
  fn(
    'set.commit: a merged commit does not move the workout revision',
    'two devices log new sets from the same revision',
    SET_COMMIT,
    'set revision = revision + 1 where id = eid returning revision into new_revision',
    'set revision = revision where id = eid returning revision into new_revision',
  ),
  fn(
    'set.commit: the history snapshot is kept on the wrong revision',
    'the merged commit keeps the history snapshot',
    SET_COMMIT,
    'values (uid, eid, w.revision, oid, to_jsonb(w)',
    'values (uid, eid, w.revision + 100, oid, to_jsonb(w)',
  ),
  fn(
    'set.commit: a base one ahead of the workout is accepted',
    'a commit written one revision ahead of the workout is refused too',
    SET_COMMIT,
    'if base > w.revision then',
    'if base > w.revision + 1 then',
  ),
  fn(
    'set.commit: a set naming another operation id, or arriving deleted, is stored',
    'a merged set must carry its own operation id',
    SET_COMMIT,
    "if (new_set ->> 'mutationId')::uuid is distinct from oid or new_set ->> 'deletedAt' is not null then",
    'if false then',
  ),
  fn(
    'set.commit: a resistance set with no load is stored',
    'a merged set must carry its own operation id',
    SET_COMMIT,
    "or (ex_type = 'resistance' and new_set ->> 'loadKg' is null)",
    '',
  ),
  fn(
    'set.commit: an account that is not active may commit',
    'from an account that is not active is refused',
    SET_COMMIT,
    'if uid is null or not private.member_active() then',
    'if false then',
  ),
  fn(
    'a stale same-workout edit or delete is accepted (the sessions layer)',
    'a stale base revision is refused',
    SESSIONS,
    'w.revision<>base',
    'false and w.revision<>base',
  ),
  fn(
    "a same-set edit or delete does not need the set's own revision",
    'a same-set edit and delete need both revisions',
    SESSIONS,
    "and revision=(payload->>'setRevision')::integer",
    "and (payload->>'setRevision') is not null",
  ),
  fn(
    'an applied operation leaves no stored outcome, so a replay applies again',
    'the whole queue replayed after a kill',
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
    'a finished workout takes a state change (the core layer)',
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
  const runs = REPLAY_SUITES.map(([script, ...rest]) =>
    spawnSync(process.execPath, [script, dir, ...rest], { cwd: REPO_ROOT, encoding: 'utf8' }),
  );
  return {
    status: runs.every((run) => run.status === 0) ? 0 : 1,
    lines: runs.flatMap(failingLines),
  };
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
