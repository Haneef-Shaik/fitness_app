import { spawnSync } from 'node:child_process';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import { RELINK_API_URL, RELINK_PROJECT_ID } from './replay-relink.mjs';
import { runMutation } from './mutate-plans.mjs';

// AP-2.relink guard mutation checks. Each one breaks a guard of session.relink on the disposable AP-2.relink replay (never the shared
// stack), runs the suite named for it, requires a check whose title contains `expect` to fail, restores the original, proves the
// restore is byte-identical and runs the suite again.
// usage: node scripts/backend/mutate-relink.mjs <replay directory> [parts of mutation names joined by |]
const DB = `supabase_db_${RELINK_PROJECT_ID}`;
const SUITES = { relink: 'verify-relink.mjs', schedule: 'verify-schedule.mjs' };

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

/** Rewrites one function body: every `from` must occur, so a mutation that no longer matches the source fails loudly. */
export function fn(name, suite, expect, signature, edits) {
  const pairs = Array.isArray(edits[0]) ? edits : [edits];
  return {
    name,
    suite,
    expect,
    apply: () => {
      let text = definitionOf(signature);
      for (const [from, to] of pairs) {
        if (!text.includes(from))
          throw new Error(`${name}: the text to break is not in ${signature}: ${from}`);
        text = text.split(from).join(to);
      }
      psql(`${text};`);
    },
    snapshot: () => definitionOf(signature),
    restoreFrom: (original) => void psql(`${original};`),
    current: () => definitionOf(signature),
  };
}

const RELINK = 'private.apply_session_relink(jsonb)';
const ROUTER = 'private.apply_member_operation(jsonb)';
const VALID = 'a valid relink moves the workout';
const INELIGIBLE = 'an ineligible day is refused';
const OCCUPIED = 'an occupied day is a 40001 conflict';
const MALFORMED = 'a malformed command is refused';

export const MUTATIONS = [
  fn('the router does not route session.relink', 'relink', VALID, ROUTER, [
    "elsif kind = 'session.relink' then",
    "elsif kind = 'nothing.here' then",
  ]),
  fn('the workout is found whoever owns it', 'relink', "another member's workout or day", RELINK, [
    'from public.workout_sessions where id = eid and owner_id = uid for update;',
    'from public.workout_sessions where id = eid for update;',
  ]),
  fn(
    'the target day is found whoever owns it',
    'relink',
    "another member's workout or day",
    RELINK,
    [
      'from public.schedule_occurrences where id = target and owner_id = uid for update;',
      'from public.schedule_occurrences where id = target for update;',
    ],
  ),
  fn(
    'the envelope owner is not checked against the caller',
    'relink',
    "another member's workout or day",
    RELINK,
    [
      "if (p_operation ->> 'ownerId')::uuid is distinct from uid then",
      "if (p_operation ->> 'ownerId')::uuid is distinct from (p_operation ->> 'ownerId')::uuid then",
    ],
  ),
  fn('a stale workout revision goes through', 'relink', 'a stale workout revision', RELINK, [
    'if w.revision <> base then',
    'if false then',
  ]),
  fn('a stale day revision goes through', 'relink', 'a stale workout revision', RELINK, [
    'if new_occ.revision <> target_rev then',
    'if false then',
  ]),
  fn(
    'an unfinished or deleted workout can be moved',
    'relink',
    'only a finished, undeleted workout',
    RELINK,
    ["if w.status <> 'completed' or w.deleted_at is not null then", 'if false then'],
  ),
  fn('moving to the day it is already on is allowed', 'relink', INELIGIBLE, RELINK, [
    'if new_occ.session_id = eid then',
    'if false then',
  ]),
  fn('a cancelled day takes a workout', 'relink', INELIGIBLE, RELINK, [
    "if new_occ.status = 'cancelled' then",
    'if false then',
  ]),
  fn('the window is eight days or more', 'relink', INELIGIBLE, RELINK, [
    'not between new_occ.local_date and new_occ.local_date + 7',
    'not between new_occ.local_date and new_occ.local_date + 365',
  ]),
  fn('the window has no start: a day after the workout is taken', 'relink', INELIGIBLE, RELINK, [
    'not between new_occ.local_date and new_occ.local_date + 7',
    'not between new_occ.local_date - 365 and new_occ.local_date + 7',
  ]),
  fn(
    'the window is measured in UTC, not the occurrence zone',
    'relink',
    'the window follows the occurrence zone',
    RELINK,
    [
      '(w.started_at at time zone new_occ.timezone)::date not between',
      "(w.started_at at time zone 'UTC')::date not between",
    ],
  ),
  fn('the window is measured from today, not from the workout', 'relink', VALID, RELINK, [
    '(w.started_at at time zone new_occ.timezone)::date not between',
    '(now() at time zone new_occ.timezone)::date not between',
  ]),
  fn('an occupied day is overwritten', 'relink', OCCUPIED, RELINK, [
    'if new_occ.session_id is not null then',
    'if false then',
  ]),
  fn(
    'the fixture: an occupied day is overwritten',
    'schedule',
    'AC38 fixture: relink-an-occupied-day-is-a-conflict',
    RELINK,
    ['if new_occ.session_id is not null then', 'if false then'],
  ),
  fn(
    'the fixture: a cancelled day takes a workout',
    'schedule',
    'AC38 fixture: relink-refuses-an-ineligible-day',
    RELINK,
    ["if new_occ.status = 'cancelled' then", 'if false then'],
  ),
  fn('the old day is not released', 'relink', VALID, RELINK, [
    'set session_id = null, revision = revision + 1,',
    'set session_id = session_id, revision = revision + 1,',
  ]),
  fn(
    'the old day goes back to Missed even when due today',
    'relink',
    'the old day returns to Pending',
    RELINK,
    ["else 'pending' end", "else 'missed' end"],
  ),
  fn(
    'the old day goes back to Pending even when past',
    'relink',
    'the old day returns to Pending',
    RELINK,
    [
      "when local_date < (now() at time zone timezone)::date then 'missed' else 'pending' end",
      "when local_date < (now() at time zone timezone)::date then 'pending' else 'pending' end",
    ],
  ),
  fn(
    'the fixture: the old day is left as it was',
    'schedule',
    'AC38 fixture: relink-within-a-week',
    RELINK,
    [
      'set session_id = null, revision = revision + 1,',
      'set session_id = session_id, revision = revision + 1,',
    ],
  ),
  fn('the new day is not completed', 'relink', VALID, RELINK, [
    "update public.schedule_occurrences set status = 'completed', session_id = eid, revision = revision + 1 where id = new_occ.id;",
    'update public.schedule_occurrences set session_id = eid, revision = revision + 1 where id = new_occ.id;',
  ]),
  fn('the workout keeps its old programme and day', 'relink', VALID, RELINK, [
    'programme_id = new_occ.programme_id, day_id = new_occ.day_id,',
    '',
  ]),
  fn('the workout revision is not advanced', 'relink', VALID, RELINK, [
    'revision = revision + 1 where id = eid;',
    'revision = revision where id = eid;',
  ]),
  fn('the revision before the move is not kept', 'relink', VALID, RELINK, [
    'values (uid, eid, w.revision, oid, to_jsonb(w)) on conflict (session_id, revision) do nothing;',
    'select uid, eid, w.revision, oid, to_jsonb(w) where false;',
  ]),
  fn("only the new day's week is recomputed", 'relink', VALID, RELINK, [
    'array[old_date, new_occ.local_date]',
    'array[new_occ.local_date]',
  ]),
  fn('a week starts on Sunday', 'relink', VALID, RELINK, [
    "wk_from := date_trunc('week', d)::date;",
    "wk_from := date_trunc('week', d)::date - 1;",
  ]),
  fn('an outcome is not remembered', 'relink', 'a replayed command returns', RELINK, [
    'insert into public.mutation_outcomes(id, owner_id, entity_id, kind, result, request_hash) values (oid, uid, eid, kind, result, fingerprint);',
    'perform 1;',
  ]),
  fn(
    'a reused operation id is answered whoever sends it and whatever it says',
    'relink',
    'a replayed command returns',
    RELINK,
    ['if previous.owner_id <> uid or previous.request_hash <> fingerprint then', 'if false then'],
  ),
  fn('extra payload keys are accepted', 'relink', MALFORMED, RELINK, [
    'if (select count(*) from jsonb_object_keys(payload)) <> 2 or',
    'if (select count(*) from jsonb_object_keys(payload)) < 2 or',
  ]),
  fn('a revision of zero is not refused as a payload error', 'relink', MALFORMED, RELINK, [
    'if target_rev < 1 then',
    'if false then',
  ]),
  fn('a base revision of zero is accepted into the envelope', 'relink', MALFORMED, RELINK, [
    'or base < 1 or',
    'or base < 0 or',
  ]),
  fn('a command whose dependency has not arrived runs anyway', 'relink', MALFORMED, RELINK, [
    "if not exists (select 1 from public.mutation_outcomes where id = dep::uuid and owner_id = uid) then raise exception 'Operation dependency pending' using errcode = '40001'; end if;",
    '',
  ]),
  fn(
    'nothing serialises two relinks: no advisory lock, no row locks, a pause after the reads',
    'relink',
    'concurrency: two workouts racing',
    RELINK,
    [
      ['perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));', 'perform 1;'],
      [
        'from public.workout_sessions where id = eid and owner_id = uid for update;',
        'from public.workout_sessions where id = eid and owner_id = uid;',
      ],
      [
        'from public.schedule_occurrences where id = target and owner_id = uid for update;',
        'from public.schedule_occurrences where id = target and owner_id = uid; perform pg_sleep(1);',
      ],
    ],
  ),
];

const runSuite = (dir, suite) => {
  const run = spawnSync(
    process.execPath,
    [`scripts/backend/${SUITES[suite]}`, dir, RELINK_API_URL],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  const lines = `${run.stdout}\n${run.stderr}`
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('ok - '));
  return { status: run.status, lines };
};

function main(dir, only) {
  if (!dir)
    throw new Error(
      'usage: node scripts/backend/mutate-relink.mjs <replay directory> [names joined by |]',
    );
  for (const suite of Object.keys(SUITES)) {
    const baseline = runSuite(dir, suite);
    if (baseline.status !== 0)
      throw new Error(
        `the ${suite} suite is not green before any mutation: ${baseline.lines.join(' | ')}`,
      );
  }
  process.stdout.write(`baseline: the relink and schedule suites pass on ${RELINK_API_URL}\n`);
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
