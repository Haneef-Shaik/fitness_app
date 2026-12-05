import { spawnSync } from 'node:child_process';
import { REPO_ROOT, invokedDirectly } from './local-stack.mjs';
import { REPLAY_API_URL, REPLAY_PROJECT_ID, REPLAY_SUITES } from './replay-plans.mjs';

// MB-2 mutation checks. Each one breaks a guard on the disposable replay (never the shared stack), runs the suite that owns
// it, requires a check whose title contains `expect` to fail (a failure elsewhere, a timeout or a hiccup does not count),
// restores the original, proves the restore is identical and runs the same suite again.
// usage: node scripts/backend/mutate-plans.mjs <replay directory> [text in the mutation name, to run only those]
const DB = `supabase_db_${REPLAY_PROJECT_ID}`;
const SUITE_SCRIPTS = {
  plans: 'verify-plans.mjs',
  schedule: 'verify-schedule.mjs',
  snapshots: 'verify-snapshots.mjs',
  guards: 'verify-plans-guards.mjs',
};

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
function fn(name, suite, expect, signature, from, to) {
  return {
    name,
    suite,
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

/** Breaks a policy, grant or trigger with SQL; `probe` reads the state back so the restore can be compared. */
function sql(name, suite, expect, breakSql, fixSql, probe) {
  return {
    name,
    suite,
    expect,
    apply: () => void psql(breakSql),
    snapshot: () => psql(probe),
    restoreFrom: () => void psql(fixSql),
    current: () => psql(probe),
  };
}

/** Breaks several guards at once, for a rule that two guards hold (a defence in depth: either alone keeps the rule). */
function together(name, suite, expect, ...parts) {
  return {
    name,
    suite,
    expect,
    apply: () => parts.forEach((part) => part.apply()),
    snapshot: () => JSON.stringify(parts.map((part) => part.snapshot())),
    restoreFrom: (original) =>
      JSON.parse(original).forEach((one, index) => parts[index].restoreFrom(one)),
    current: () => JSON.stringify(parts.map((part) => part.current())),
  };
}

const EDIT = 'private.plan_programme_edit(uuid, uuid, integer, text, jsonb)';
const CORE = 'private.apply_member_operation_core(jsonb)';
const PLAN_OP = 'private.apply_plan_operation(jsonb)';
const PRESCRIPTION = 'private.plan_prescription(uuid, jsonb, jsonb)';
const OCCURRENCE_GUARD = 'private.guard_occurrence_transition()';
const OPTIONS = 'public.occurrence_options_v1(timestamptz)';

export const MUTATIONS = [
  together(
    'exercise.save and the version trigger both accept a stale base (each alone is covered by the other)',
    'plans',
    'a stale base revision on an exercise edit',
    fn(
      'exercise.save base check',
      'plans',
      '',
      'private.plan_exercise_save(uuid, uuid, integer, jsonb)',
      'if latest <> p_base then',
      'if false and latest <> p_base then',
    ),
    fn(
      'version trigger consecutive check',
      'plans',
      '',
      'private.guard_exercise_version()',
      'if new.version <> latest + 1 then',
      'if false and new.version <> latest + 1 then',
    ),
  ),
  fn(
    'exercise.archive ignores the base revision',
    'plans',
    'a stale archive conflicts',
    'private.plan_exercise_archive(uuid, uuid, integer, jsonb)',
    'if latest <> p_base then',
    'if false and latest <> p_base then',
  ),
  fn(
    'programme, day and prescription commands ignore the base revision',
    'plans',
    'every programme command refuses a stale base revision',
    EDIT,
    'if p.version <> p_base then',
    'if false and p.version <> p_base then',
  ),
  fn(
    'programme commands refuse only a base below the version, not one ahead of it',
    'plans',
    'a base revision ahead of the programme',
    EDIT,
    'if p.version <> p_base then',
    'if p.version > p_base then',
  ),
  fn(
    'programme.create accepts a base revision',
    'plans',
    'a base revision ahead of the programme',
    EDIT,
    "if p_base <> 0 or jsonb_typeof(src) is distinct from 'object'",
    "if jsonb_typeof(src) is distinct from 'object'",
  ),
  fn(
    'archiving keeps the schedule row, so a restore would bring the schedule back',
    'schedule',
    'scheduling covers a rolling year',
    EDIT,
    'delete from public.programme_schedules where programme_id = p_id and owner_id = p_uid;',
    '',
  ),
  fn(
    'archiving cancels past occurrences too',
    'schedule',
    'an archived programme offers no occurrence to start',
    EDIT,
    'and o.local_date >= (now() at time zone o.timezone)::date;\n    delete from',
    ';\n    delete from',
  ),
  fn(
    'one exercise id may belong to two owners',
    'plans',
    'the direct insert path',
    'private.guard_exercise_version()',
    'if exists (select 1 from public.exercises where id = new.id and owner_id is distinct',
    'if false and exists (select 1 from public.exercises where id = new.id and owner_id is distinct',
  ),
  fn(
    'a stored exercise version may be changed',
    'plans',
    'a stored exercise version and a programme revision cannot be changed',
    'private.guard_exercise_version()',
    'if old.owner_id is not null and (to_jsonb(new)',
    'if false and old.owner_id is not null and (to_jsonb(new)',
  ),
  fn(
    'a programme revision may be rewritten',
    'plans',
    'a stored exercise version and a programme revision cannot be changed',
    'private.guard_programme_revision()',
    "raise exception 'Programme revisions are append-only' using errcode = '42501';",
    'return new;',
  ),
  fn(
    'a cancelled occurrence may be revived',
    'schedule',
    'a cancelled occurrence cannot be revived',
    OCCURRENCE_GUARD,
    "old.status = 'cancelled' and",
    "false and old.status = 'cancelled' and",
  ),
  fn(
    'a workout may hold a cancelled occurrence',
    'schedule',
    'a cancelled occurrence cannot be revived',
    OCCURRENCE_GUARD,
    "if new.status = 'cancelled' and new.session_id is not null then",
    "if false and new.status = 'cancelled' and new.session_id is not null then",
  ),
  fn(
    'an occurrence may complete with no session',
    'schedule',
    'a cancelled occurrence cannot be revived',
    OCCURRENCE_GUARD,
    "if new.status = 'completed' and new.session_id is null then",
    "if false and new.status = 'completed' and new.session_id is null then",
  ),
  sql(
    'two completed sessions may share an occurrence (the unique index is gone)',
    'schedule',
    'a second completed session cannot link',
    'drop index public.one_completed_occurrence;',
    "create unique index one_completed_occurrence on public.workout_sessions (occurrence_id) where occurrence_id is not null and status = 'completed' and deleted_at is null;",
    "select coalesce(string_agg(indexdef, ';'), 'none') from pg_indexes where indexname = 'one_completed_occurrence';",
  ),
  fn(
    'a session may start in the future',
    'schedule',
    'future',
    'private.guard_session_start()',
    "interval '5 minutes'",
    "interval '5 years'",
  ),
  fn(
    'the late window is eight days, not seven',
    'schedule',
    'AC38 fixture: window-seven-days',
    CORE,
    'occ.local_date+7',
    'occ.local_date+8',
  ),
  fn(
    'the start options reach eight days back',
    'schedule',
    'the options for a start are',
    OPTIONS,
    'o.local_date >= (p_at at time zone o.timezone)::date - 7',
    'o.local_date >= (p_at at time zone o.timezone)::date - 8',
  ),
  fn(
    'the start options offer future occurrences',
    'schedule',
    'the options for a start are',
    OPTIONS,
    'o.local_date <= (p_at at time zone o.timezone)::date and',
    'true and',
  ),
  fn(
    'an archived programme still offers occurrences',
    'schedule',
    'an archived programme offers no occurrence to start',
    OPTIONS,
    'and not p.archived',
    '',
  ),
  fn(
    'an emptied day stays scheduled',
    'schedule',
    'a day emptied of exercises stops being scheduled',
    'private.reconcile_schedule(uuid)',
    "and jsonb_array_length(d -> 'exercises') > 0",
    'and true',
  ),
  fn(
    'prescription edits do not reconcile the schedule',
    'schedule',
    'a day emptied of exercises stops being scheduled',
    EDIT,
    ", 'prescription.save', 'prescription.remove') then perform private.reconcile_schedule",
    ') then perform private.reconcile_schedule',
  ),
  fn(
    'a recurrence edit cancels history and reserved days too',
    'schedule',
    'recurrence edits change only future pending occurrences',
    'private.reconcile_schedule(uuid)',
    'and o.local_date >= (now() at time zone o.timezone)::date\n',
    '\n',
  ),
  fn(
    'late completion is judged on the session zone, not the occurrence zone',
    'schedule',
    'a late completion is judged on the start date in the occurrence zone',
    'private.occurrence_json(public.schedule_occurrences)',
    '(s.started_at at time zone o.timezone)::date > o.local_date',
    's.local_date > o.local_date',
  ),
  fn(
    'programme.save may change the archived flag',
    'plans',
    'programme.save still saves a whole programme but cannot archive',
    'private.apply_programme_save(jsonb)',
    'if coalesce((src',
    'if false and coalesce((src',
  ),
  fn(
    'a prescription stores the client snapshot of its exercise',
    'plans',
    'a prescription snapshots the exercise on the server',
    PRESCRIPTION,
    "'exercise', snapshot,",
    "'exercise', coalesce(p_payload -> 'exercise', snapshot),",
  ),
  together(
    "a prescription may name another member's private exercise (the command and the older programme trigger both stop checking the owner)",
    'plans',
    'a prescription must name an exercise the member can use',
    fn(
      'prescription owner filter',
      'plans',
      '',
      PRESCRIPTION,
      'and (owner_id is null or owner_id = p_uid)',
      'and true',
    ),
    fn(
      'programme trigger owner filter',
      'plans',
      '',
      'private.validate_member_record()',
      "version=(ex->>'version')::integer and (owner_id is null or owner_id=new.owner_id)",
      "version=(ex->>'version')::integer and true",
    ),
  ),
  fn(
    'a prescription id may repeat in another day',
    'plans',
    'a prescription id is used once',
    EDIT,
    'if pidx < 0 and exists (select 1 from jsonb_array_elements(v_days) d',
    'if false and pidx < 0 and exists (select 1 from jsonb_array_elements(v_days) d',
  ),
  fn(
    'a command may name another owner in its envelope',
    'plans',
    'unknown operation kinds and malformed envelopes',
    PLAN_OP,
    "if (p_operation ->> 'ownerId')::uuid is distinct from uid then",
    "if false and (p_operation ->> 'ownerId')::uuid is distinct from uid then",
  ),
  fn(
    'a reused operation id with other input returns the old outcome',
    'plans',
    'replaying a create returns the original outcome',
    PLAN_OP,
    'previous.request_hash <> fingerprint',
    'false',
  ),
  fn(
    "another member's operation id is replayed",
    'plans',
    'replaying an applied edit returns its outcome',
    PLAN_OP,
    'if previous.owner_id <> uid or',
    'if false and previous.owner_id <> uid or',
  ),
  sql(
    'the programme revision policy stops checking the owner',
    'plans',
    'another member and an anonymous caller read none of the plan tables',
    'alter policy own_programme_revisions on public.programme_revisions using (true);',
    `alter policy own_programme_revisions on public.programme_revisions
       using (owner_id = (select auth.uid()) and (select private.member_active()));`,
    "select qual from pg_policies where policyname = 'own_programme_revisions';",
  ),
  sql(
    'authenticated may update exercises directly again',
    'plans',
    'direct archive writes are closed',
    'grant update on public.exercises to authenticated;',
    'revoke update on public.exercises from authenticated;',
    "select has_table_privilege('authenticated', 'public.exercises', 'update')::text;",
  ),
  sql(
    'authenticated may insert schedule occurrences (the grant and an insert policy are both open)',
    'plans',
    'direct writes to programmes, revisions, schedules and outcomes are closed',
    `grant insert on public.schedule_occurrences to authenticated;
     create policy mutation_probe_insert on public.schedule_occurrences for insert to authenticated with check (owner_id = (select auth.uid()));`,
    `drop policy mutation_probe_insert on public.schedule_occurrences;
     revoke insert on public.schedule_occurrences from authenticated;`,
    `select has_table_privilege('authenticated', 'public.schedule_occurrences', 'insert')::text
       || (select count(*)::text from pg_policies where policyname = 'mutation_probe_insert');`,
  ),
  sql(
    'authenticated may truncate programme revisions',
    'guards',
    'TRUNCATE',
    'grant truncate on public.programme_revisions to authenticated;',
    'revoke truncate on public.programme_revisions from authenticated;',
    "select has_table_privilege('authenticated', 'public.programme_revisions', 'truncate')::text;",
  ),
  sql(
    'anon may run the schedule reconciliation',
    'guards',
    'executable by anon or PUBLIC',
    'grant execute on function private.reconcile_schedule(uuid) to anon;',
    'revoke execute on function private.reconcile_schedule(uuid) from anon;',
    "select has_function_privilege('anon', 'private.reconcile_schedule(uuid)', 'execute')::text;",
  ),
  sql(
    'the programme snapshot trigger is off',
    'snapshots',
    'AC15 training part',
    'alter table public.programmes disable trigger snapshot_programme_revision;',
    'alter table public.programmes enable trigger snapshot_programme_revision;',
    "select tgenabled from pg_trigger where tgname = 'snapshot_programme_revision';",
  ),
];

/** The non-passing lines of a suite run: the failed check titles and their reasons. */
const failingLines = (run) =>
  `${run.stdout}\n${run.stderr}`
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('ok - '));

function runSuite(dir, suite) {
  const entry = REPLAY_SUITES.find(([script]) => script.endsWith(SUITE_SCRIPTS[suite]));
  if (!entry) throw new Error(`no suite named ${suite}`);
  const [script, ...rest] = entry;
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
    broken = run(dir, mutation.suite);
  } catch (error) {
    problem = String(error.message ?? error).slice(0, 300);
  } finally {
    mutation.restoreFrom(original);
  }
  const restoredExactly = mutation.current() === original;
  const caught =
    !problem && broken.status !== 0 && broken.lines.some((line) => line.includes(mutation.expect));
  const after = restoredExactly && !problem ? run(dir, mutation.suite) : { status: 1 };
  return {
    mutation: mutation.name,
    suite: mutation.suite,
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
      'usage: node scripts/backend/mutate-plans.mjs <replay directory> [names to run: parts of mutation names joined by |]',
    );
  for (const suite of Object.keys(SUITE_SCRIPTS)) {
    const baseline = runSuite(dir, suite);
    if (baseline.status !== 0)
      throw new Error(
        `the ${suite} suite is not green before any mutation: ${baseline.lines.join(' | ')}`,
      );
  }
  process.stdout.write(`baseline: all ${REPLAY_SUITES.length} suites pass on ${REPLAY_API_URL}\n`);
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
