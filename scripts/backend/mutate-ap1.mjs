import { spawnSync } from 'node:child_process';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import { AP1_API_URL, AP1_PROJECT_ID } from './replay-ap1.mjs';
import { runMutation } from './mutate-plans.mjs';

// AP-1 guard mutation checks. Each one breaks a guard of the manage commands on the disposable AP-1 replay (never the shared
// stack), runs the manage suite, requires a check whose title contains `expect` to fail, restores the original, proves the restore is
// byte-identical and runs the suite again.
// usage: node scripts/backend/mutate-ap1.mjs <replay directory> [parts of mutation names joined by |]
const DB = `supabase_db_${AP1_PROJECT_ID}`;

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
export function fn(name, expect, signature, from, to) {
  return {
    name,
    suite: 'manage',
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

const PROGRAMME = 'private.manage_programme_delete(uuid, uuid, integer, jsonb)';
const EXERCISE = 'private.manage_exercise_delete(uuid, uuid, integer, jsonb)';
const FOOD = 'private.manage_food_delete(uuid, uuid, integer, jsonb)';
const DAY = 'private.manage_day_state(uuid, uuid, integer, text, jsonb)';
const ENTRY = 'private.apply_manage_operation(jsonb)';
const ROUTER = 'private.apply_member_operation(jsonb)';
const REFRESH = 'private.refresh_schedule(uuid)';
const RECONCILE = 'private.reconcile_schedule(uuid)';

export const MUTATIONS = [
  fn(
    'programme.delete ignores history',
    'programme.delete is refused for a programme a workout was started from',
    PROGRAMME,
    'if exists (select 1 from public.workout_sessions s',
    'if false and exists (select 1 from public.workout_sessions s',
  ),
  fn(
    'programme.delete leaves the schedule behind',
    'programme.delete removes an unused programme',
    PROGRAMME,
    'delete from public.programme_schedules where owner_id = p_uid and programme_id = p_eid;',
    '',
  ),
  fn(
    'programme.delete ignores the stale version',
    'programme.delete refuses a stale version',
    PROGRAMME,
    'if p.version <> p_base then',
    'if false then',
  ),
  fn(
    'programme.delete is not limited to the owner',
    'programme.delete refuses a stale version, a foreign programme',
    PROGRAMME,
    'where id = p_eid and owner_id = p_uid for update;',
    'where id = p_eid for update;',
  ),
  fn(
    'programme.delete accepts a payload with fields',
    'programme.delete refuses a stale version, a foreign programme, a payload with fields',
    PROGRAMME,
    "if p_payload <> '{}'::jsonb then",
    'if false then',
  ),
  fn(
    'exercise.delete ignores programmes',
    'exercise.delete is refused for an exercise a programme',
    EXERCISE,
    "if exists (select 1 from public.programmes pr, jsonb_array_elements(pr.days) d, jsonb_array_elements(d -> 'exercises') x",
    "if false and exists (select 1 from public.programmes pr, jsonb_array_elements(pr.days) d, jsonb_array_elements(d -> 'exercises') x",
  ),
  fn(
    'exercise.delete ignores workouts',
    'exercise.delete is refused for an exercise a programme',
    EXERCISE,
    'or exists (select 1 from public.workout_sessions s, jsonb_array_elements(s.instances) i',
    'or false and exists (select 1 from public.workout_sessions s, jsonb_array_elements(s.instances) i',
  ),
  fn(
    'exercise.delete deletes catalogue exercises',
    'exercise.delete is refused for a catalogue exercise',
    EXERCISE,
    "if cur.owner_id is null then raise exception 'Catalogue exercises are read-only' using errcode = '42501'; end if;",
    '',
  ),
  fn(
    'exercise.delete ignores the stale version',
    'exercise.delete is refused for a catalogue exercise, a foreign one, a stale version',
    EXERCISE,
    'if latest <> p_base then',
    'if false then',
  ),
  fn(
    'exercise.delete reaches another member',
    'exercise.delete is refused for a catalogue exercise, a foreign one',
    EXERCISE,
    '(cur.owner_id is not null and cur.owner_id <> p_uid)',
    'false',
  ),
  fn(
    'food.delete ignores meals',
    'food.delete is refused for a food in a meal',
    FOOD,
    'if exists (select 1 from public.meal_items m where m.owner_id = p_uid and m.food_id = p_eid)',
    'if false and exists (select 1 from public.meal_items m where m.owner_id = p_uid and m.food_id = p_eid)',
  ),
  fn(
    'food.delete ignores recipes',
    'food.delete is refused for a food in a meal or in a recipe',
    FOOD,
    'or exists (select 1 from public.recipes r,',
    'or false and exists (select 1 from public.recipes r,',
  ),
  fn(
    'food.delete leaves revisions behind',
    'food.delete removes an unused custom food',
    FOOD,
    'delete from public.food_revisions where food_id = p_eid;',
    '',
  ),
  fn(
    'food.delete is not limited to the owner',
    'food.delete is refused for a foreign food',
    FOOD,
    'where id = p_eid and owner_id = p_uid for update;',
    'where id = p_eid for update;',
  ),
  fn(
    'food.delete ignores the stale version',
    'food.delete is refused for a foreign food, a stale version',
    FOOD,
    'if f.version <> p_base then',
    'if false then',
  ),
  fn(
    'day.archive does not touch the schedule',
    'day.archive flags one day',
    DAY,
    'perform private.reconcile_schedule(p_eid);',
    '',
  ),
  fn(
    'day.archive allows an archived programme',
    'day.archive and day.restore refuse',
    DAY,
    'if p.archived then raise exception',
    'if false then raise exception',
  ),
  fn(
    'day.archive ignores the stale version',
    'day.archive and day.restore refuse',
    DAY,
    'if p.version <> p_base then',
    'if false then',
  ),
  fn(
    'day.archive twice is accepted',
    'day.archive flags one day',
    DAY,
    "if coalesce(day ->> 'archived', 'false') = 'true' then raise exception",
    'if false then raise exception',
  ),
  fn(
    'day.restore of a live day is accepted',
    'day.archive flags one day',
    DAY,
    "if coalesce(day ->> 'archived', 'false') <> 'true' then raise exception",
    'if false then raise exception',
  ),
  fn(
    'a refresh generates archived days',
    'day.archive flags one day',
    REFRESH,
    "or coalesce(d->>'archived','false')='true'",
    '',
  ),
  fn(
    'a reconcile keeps archived days scheduled',
    'day.archive flags one day',
    RECONCILE,
    "and coalesce(d ->> 'archived', 'false') <> 'true'",
    '',
  ),
  fn(
    'the entry point skips the idempotency lookup',
    'an operation id reused with other input',
    ENTRY,
    'if previous.owner_id <> uid or previous.request_hash <> fingerprint then raise exception',
    'if false then raise exception',
  ),
  fn(
    'the entry point accepts another owner id',
    'an envelope naming another member as owner',
    ENTRY,
    "if (p_operation ->> 'ownerId')::uuid is distinct from uid then raise exception",
    'if false then raise exception',
  ),
  fn(
    'the router no longer routes the manage kinds',
    'programme.delete removes an unused programme',
    ROUTER,
    "elsif kind in ('programme.delete', 'exercise.delete', 'food.delete', 'day.archive', 'day.restore') then",
    "elsif kind in ('nothing.here') then",
  ),
];

const runSuite = (dir) => {
  const run = spawnSync(process.execPath, ['scripts/backend/verify-manage.mjs', dir, AP1_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const lines = `${run.stdout}\n${run.stderr}`
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('ok - '));
  return { status: run.status, lines };
};

function main(dir, only) {
  if (!dir)
    throw new Error(
      'usage: node scripts/backend/mutate-ap1.mjs <replay directory> [names joined by |]',
    );
  const baseline = runSuite(dir);
  if (baseline.status !== 0)
    throw new Error(
      `the manage suite is not green before any mutation: ${baseline.lines.join(' | ')}`,
    );
  process.stdout.write(`baseline: the manage suite passes on ${AP1_API_URL}\n`);
  const rows = [];
  for (const mutation of MUTATIONS.filter(
    (one) => !only || only.split('|').some((part) => one.name.includes(part)),
  )) {
    const row = runMutation(mutation, dir, runSuite);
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
