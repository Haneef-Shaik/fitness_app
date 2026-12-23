import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, REPO_ROOT } from './local-stack.mjs';
import { AP5_API_URL, AP5_PROJECT_ID } from './replay-ap5.mjs';

// Guard mutation checks for AP-5. Each one breaks a guard on the disposable AP-5 replay (never the shared stack), runs
// verify-parity, and puts the guard back. A mutation must name the check that has to fail through `expect`.
//   node scripts/backend/mutate-ap5.mjs <replay directory>

const E1RM = 'private.epley_e1rm(text,text,text,text,integer,numeric,boolean)';
const MOVE = 'private.reschedule_occurrence(uuid,integer,date)';
const REFRESH = 'private.refresh_schedule(uuid)';
const RECONCILE = 'private.reconcile_schedule(uuid)';
const EXERCISES = 'private.import_exercises(uuid,text,jsonb,boolean)';
const WORKOUT = 'private.import_workout(uuid,text,jsonb,jsonb,jsonb,boolean)';
const MEAL = 'private.import_meal(uuid,text,jsonb,jsonb,boolean)';
const IMPORT = 'private.import_history(jsonb,boolean)';
const COMMIT = 'private.apply_set_commit(jsonb)';
const UUID = 'private.import_uuid(text)';
const RECORD = 'private.validate_member_record()';
const ZONE = 'private.is_time_zone(text)';
const fn = (name, signature, from, to, expect) => ({
  name,
  kind: 'function',
  suite: 'parity',
  signature,
  from,
  to,
  expect,
  why: name,
});

export const MUTATIONS = [
  fn('v2 estimates above 12 reps', E1RM, 'p_reps > 12', 'p_reps > 30', 'e1RM SQL vector'),
  fn(
    'a started workout moves',
    MOVE,
    "o.session_id is not null or o.status not in ('pending', 'missed')",
    'false',
    'reschedule: refused for the past',
  ),
  fn(
    'a stale move is accepted',
    MOVE,
    'o.revision is distinct from p_revision',
    'false',
    'a stale revision is refused',
  ),
  fn(
    'a move into the past is accepted',
    MOVE,
    'p_date < today or ',
    '',
    'reschedule: refused for the past',
  ),
  fn(
    'a moved workout is generated again',
    REFRESH,
    'coalesce(original_date,local_date)=dt',
    'local_date=dt',
    'a moved workout is not generated again',
  ),
  fn(
    'a moved workout is judged by the day it moved to',
    RECONCILE,
    'coalesce(o.original_date, o.local_date)',
    'o.local_date',
    'saving the schedule again keeps the move',
  ),
  fn(
    'a preview saves',
    WORKOUT,
    "if p_apply and (v_state in ('new', 'overlap')",
    "if (v_state in ('new', 'overlap')",
    'import: a preview writes nothing',
  ),
  fn(
    'a changed workout is overwritten unasked',
    WORKOUT,
    "(v_state = 'changed' and replace_rev is not null)",
    "v_state = 'changed'",
    'import: a changed workout is shown',
  ),
  fn(
    'a stale replacement is accepted',
    WORKOUT,
    'if w.revision <> replace_rev then',
    'if false then',
    'import: a changed workout is shown',
  ),
  fn(
    'a deleted workout comes back',
    WORKOUT,
    "if w.deleted_at is not null or w.status <> 'completed' then",
    'if false then',
    'import: a workout the member deleted stays deleted',
  ),
  fn(
    'another member’s exercise is usable',
    EXERCISES,
    '(owner_id is null or owner_id = p_uid)',
    'true',
    'import: only the caller',
  ),
  fn(
    'the row limit is gone',
    IMPORT,
    "rows_sent + jsonb_array_length(p_import -> 'meals') > 2000",
    "rows_sent + jsonb_array_length(p_import -> 'meals') > 200000",
    'import: a bad item refuses the whole request',
  ),
  fn(
    'a changed meal is overwritten unasked',
    MEAL,
    "v_state = 'changed' and replace_rev is not null then",
    "v_state = 'changed' then",
    'import food: once',
  ),
  fn(
    'a deleted meal comes back',
    MEAL,
    "when m.deleted_at is not null then 'deleted'",
    "when false then 'deleted'",
    'import food: once',
  ),
  fn(
    'a meal with no nutrition is saved',
    MEAL,
    'if not private.has_any_nutrient(n) then',
    'if false then',
    'a row with no nutrition',
  ),
  fn(
    'a set from an older app is stamped v2',
    COMMIT,
    "coalesce(new_set ->> 'e1rmFormula', 'epley.v1'));",
    "coalesce(new_set ->> 'e1rmFormula', 'epley.v2'));",
    'a set queued by an older app stays v1',
  ),
  fn(
    'record ids can be computed by anyone',
    UUID,
    "encode(extensions.hmac(convert_to(p_seed, 'UTF8'), secret, 'sha256'), 'hex')",
    'p_seed',
    'cannot be computed',
  ),
  fn(
    'a date-only file is compared by time',
    WORKOUT,
    "date_only boolean := p_source = 'fitnotes';",
    'date_only boolean := false;',
    'a FitNotes day already logged',
  ),
  fn(
    'a workout can be moved into the future',
    WORKOUT,
    " or v_start > now() + interval '5 minutes' then",
    ' then',
    'cannot move a workout into the future',
  ),
  fn(
    'a zone is stored as typed',
    IMPORT,
    'jsonb_object_agg(asked.zone, known.name)',
    'jsonb_object_agg(asked.zone, asked.zone)',
    'a zone in any letter case',
  ),
  fn(
    'unused exercises are made',
    IMPORT,
    "or exists (select 1 from jsonb_array_elements(p_import -> 'exercises') e where not exists (",
    "or false and exists (select 1 from jsonb_array_elements(p_import -> 'exercises') e where not exists (",
    'unused, repeated or too many',
  ),
  fn(
    'a meal takes any zone',
    RECORD,
    'if not private.is_time_zone(new.timezone) then',
    'if false then',
    'an unknown or miswritten zone',
  ),
  fn(
    'a workout takes any zone',
    RECORD,
    'if not private.is_time_zone(new.timezone) or',
    'if false or',
    'an unknown or miswritten zone',
  ),
  fn(
    'a zone the server gained since is refused',
    ZONE,
    'return exists (select 1 from pg_catalog.pg_timezone_names where name = p_name);',
    'return false;',
    'one gained since is still accepted',
  ),
  fn(
    'every saved row reads the zone files again',
    ZONE,
    'from private.time_zone_names where name = p_name',
    'from private.time_zone_names where false',
    'do not each read the zone files',
  ),
  {
    name: 'members can add a zone name',
    kind: 'ddl',
    suite: 'parity',
    apply: 'grant insert on private.time_zone_names to authenticated',
    restore: 'revoke insert on private.time_zone_names from authenticated',
    expect: 'the lookup table is closed',
    why: 'members can add a zone name',
  },
  {
    name: 'a long diary is read for every new meal',
    kind: 'ddl',
    suite: 'parity',
    apply: 'drop index public.meal_items_time_idx',
    restore: 'create index meal_items_time_idx on public.meal_items(owner_id, consumed_at)',
    expect: 'against years of meals',
    why: 'a long diary is read for every new meal',
  },
  {
    name: 'a table needs a schema the backup leaves out',
    kind: 'ddl',
    suite: 'parity',
    apply:
      'alter table private.import_secret alter column secret set default extensions.gen_random_bytes(32)',
    restore: 'alter table private.import_secret alter column secret drop default',
    expect: 'no table needs a schema the backup leaves out',
    why: 'a table needs a schema the backup leaves out',
  },
  {
    name: 'the import internals are open to members',
    kind: 'ddl',
    suite: 'parity',
    apply:
      'grant execute on function private.import_workout(uuid,text,jsonb,jsonb,jsonb,boolean) to authenticated',
    restore:
      'revoke execute on function private.import_workout(uuid,text,jsonb,jsonb,jsonb,boolean) from authenticated',
    expect: 'private functions are closed',
    why: 'the import internals are open to members',
  },
];

const runSuite = (dir) => () => {
  const run = spawnSync(process.execPath, ['scripts/backend/verify-parity.mjs', dir, AP5_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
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
  const db = localDatabase({ projectDir: dir, expectedApiUrl: AP5_API_URL });
  if (db.container !== `supabase_db_${AP5_PROJECT_ID}`)
    throw new Error('Not the AP-5 replay; refusing to mutate');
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
