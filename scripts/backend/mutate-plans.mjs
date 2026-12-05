import { spawnSync } from 'node:child_process';
import { REPLAY_API_URL, REPLAY_PROJECT_ID, REPLAY_SUITES } from './replay-plans.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// MB-2 mutation checks. Each one breaks a guard on the disposable replay (never the shared stack), runs the four MB-2
// suites, expects at least one to fail, restores the original, proves the restore is byte-identical and runs the suites again.
// usage: node scripts/backend/mutate-plans.mjs <replay directory> [text in the mutation name to run only those]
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
function functionMutation(name, signature, from, to) {
  return {
    name,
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

function statementMutation(name, breakSql, fixSql, probe) {
  return {
    name,
    apply: () => void psql(breakSql),
    snapshot: () => psql(probe),
    restoreFrom: () => void psql(fixSql),
    current: () => psql(probe),
  };
}

/** Breaks several guards at once, for a rule that two guards hold (a defence in depth: either alone keeps the rule). */
function together(name, ...parts) {
  return {
    name,
    apply: () => parts.forEach((part) => part.apply()),
    snapshot: () => JSON.stringify(parts.map((part) => part.snapshot())),
    restoreFrom: (original) =>
      JSON.parse(original).forEach((one, index) => parts[index].restoreFrom(one)),
    current: () => JSON.stringify(parts.map((part) => part.current())),
  };
}

const MUTATIONS = [
  together(
    'exercise.save and the version trigger both accept a stale base (each alone is covered by the other)',
    functionMutation(
      'exercise.save base check',
      'private.plan_exercise_save(uuid, uuid, integer, jsonb)',
      'if latest <> p_base then',
      'if false and latest <> p_base then',
    ),
    functionMutation(
      'version trigger consecutive check',
      'private.guard_exercise_version()',
      'if new.version <> latest + 1 then',
      'if false and new.version <> latest + 1 then',
    ),
  ),
  functionMutation(
    'exercise.archive ignores the base revision',
    'private.plan_exercise_archive(uuid, uuid, integer, jsonb)',
    'if latest <> p_base then',
    'if false and latest <> p_base then',
  ),
  functionMutation(
    'programme, day and prescription commands ignore the base revision',
    'private.plan_programme_edit(uuid, uuid, integer, text, jsonb)',
    'if p.version <> p_base then',
    'if false and p.version <> p_base then',
  ),
  functionMutation(
    'archiving keeps the schedule row, so a restore would bring the schedule back',
    'private.plan_programme_edit(uuid, uuid, integer, text, jsonb)',
    'delete from public.programme_schedules where programme_id = p_id and owner_id = p_uid;',
    '',
  ),
  functionMutation(
    'one exercise id may belong to two owners',
    'private.guard_exercise_version()',
    'if exists (select 1 from public.exercises where id = new.id and owner_id is distinct',
    'if false and exists (select 1 from public.exercises where id = new.id and owner_id is distinct',
  ),
  functionMutation(
    'a cancelled occurrence may be revived',
    'private.guard_occurrence_transition()',
    "old.status = 'cancelled' and",
    "false and old.status = 'cancelled' and",
  ),
  functionMutation(
    'a session may start in the future',
    'private.guard_session_start()',
    "interval '5 minutes'",
    "interval '5 years'",
  ),
  functionMutation(
    'the late window is eight days, not seven',
    'private.apply_member_operation_sessions(jsonb)',
    'occ.local_date+7',
    'occ.local_date+8',
  ),
  functionMutation(
    'programme.save may change the archived flag',
    'private.apply_programme_save(jsonb)',
    'if coalesce((src',
    'if false and coalesce((src',
  ),
  statementMutation(
    'the programme revision policy stops checking the owner',
    'alter policy own_programme_revisions on public.programme_revisions using (true);',
    `alter policy own_programme_revisions on public.programme_revisions
       using (owner_id = (select auth.uid()) and (select private.member_active()));`,
    "select qual from pg_policies where policyname = 'own_programme_revisions';",
  ),
  statementMutation(
    'authenticated may update exercises directly again',
    'grant update on public.exercises to authenticated;',
    'revoke update on public.exercises from authenticated;',
    "select has_table_privilege('authenticated', 'public.exercises', 'update')::text;",
  ),
  statementMutation(
    'authenticated may truncate programme revisions',
    'grant truncate on public.programme_revisions to authenticated;',
    'revoke truncate on public.programme_revisions from authenticated;',
    "select has_table_privilege('authenticated', 'public.programme_revisions', 'truncate')::text;",
  ),
  statementMutation(
    'anon may run the schedule reconciliation',
    'grant execute on function private.reconcile_schedule(uuid) to anon;',
    'revoke execute on function private.reconcile_schedule(uuid) from anon;',
    "select has_function_privilege('anon', 'private.reconcile_schedule(uuid)', 'execute')::text;",
  ),
  statementMutation(
    'the programme snapshot trigger is off',
    'alter table public.programmes disable trigger snapshot_programme_revision;',
    'alter table public.programmes enable trigger snapshot_programme_revision;',
    "select tgenabled from pg_trigger where tgname = 'snapshot_programme_revision';",
  ),
];

function runSuites(dir) {
  const failed = [];
  for (const [script, ...rest] of REPLAY_SUITES) {
    const run = spawnSync(process.execPath, [script, dir, ...rest], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    if (run.status !== 0) {
      const text = `${run.stdout}${run.stderr}`.trim().split('\n').filter(Boolean);
      failed.push({ script, reason: text.slice(-4).join(' | ').slice(0, 400) });
    }
  }
  return failed;
}

function main(dir, only) {
  if (!dir) throw new Error('usage: node scripts/backend/mutate-plans.mjs <replay directory>');
  const baseline = runSuites(dir);
  if (baseline.length)
    throw new Error(`the suites are not green before any mutation: ${JSON.stringify(baseline)}`);
  process.stdout.write(`baseline: all ${REPLAY_SUITES.length} suites pass on ${REPLAY_API_URL}\n`);
  const outcome = [];
  for (const mutation of MUTATIONS.filter((one) => !only || one.name.includes(only))) {
    const original = mutation.snapshot();
    let broken;
    try {
      mutation.apply();
      broken = runSuites(dir);
    } finally {
      mutation.restoreFrom(original);
    }
    const identical = mutation.current() === original;
    const restored = identical ? runSuites(dir) : [{ script: 'restore', reason: 'not identical' }];
    const row = {
      mutation: mutation.name,
      caught: broken.length > 0,
      broken,
      restoredGreen: restored.length === 0,
    };
    outcome.push(row);
    process.stdout.write(`${JSON.stringify(row)}\n`);
  }
  const bad = outcome.filter((row) => !row.caught || !row.restoredGreen);
  process.stdout.write(
    bad.length
      ? `\n${bad.length} mutations were not caught or not restored: ${bad.map((row) => row.mutation).join('; ')}\n`
      : `\nall ${outcome.length} mutations were caught by a named suite and every suite passed again after the restore\n`,
  );
  process.exitCode = bad.length ? 1 : 0;
}

main(process.argv[2], process.argv[3]);
