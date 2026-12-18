import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAc01, checkAc14, checkAc38, localDateOf } from './verify-server.mjs';

const session = (patch = {}) => ({
  id: 's1',
  name: 'Chest day',
  status: 'completed',
  started_at: '2026-12-12T04:00:00+00:00',
  local_date: '2026-12-12',
  timezone: 'Asia/Kolkata',
  deleted_at: null,
  ...patch,
});
const set = (mutation, load, reps = 8, patch = {}) => ({
  id: `set-${mutation}`,
  session_id: 's1',
  mutation_id: mutation,
  reps,
  load_kg: load,
  instance_id: load === 20 ? 'dumbbell' : 'barbell',
  deleted_at: null,
  ...patch,
});
const ac01Sets = [set('m1', 60), set('m2', 60), set('m3', 20)];

test('the start-local date is the calendar date where the session started', () => {
  assert.throws(() => localDateOf('2026-12-12T04:00:00Z', undefined), /time zone/);
  assert.equal(localDateOf('2026-12-12T18:29:59Z', 'Asia/Kolkata'), '2026-12-12');
  assert.equal(localDateOf('2026-12-12T18:30:00Z', 'Asia/Kolkata'), '2026-12-13');
  assert.equal(localDateOf('2026-12-13T02:00:00Z', 'America/New_York'), '2026-12-12');
});

test('AC01 passes for one completed Chest day on its start-local date with exactly the logged sets', () => {
  assert.deepEqual(checkAc01({ sessions: [session()], sets: ac01Sets }), []);
});

test('AC01 names every way the server copy can be wrong', () => {
  const problems = (data) => checkAc01(data).join('\n');
  assert.match(problems({ sessions: [], sets: [] }), /exactly one session, found 0/);
  assert.match(
    problems({ sessions: [session(), session({ id: 's2' })], sets: ac01Sets }),
    /exactly one session, found 2/,
  );
  assert.match(
    problems({ sessions: [session({ status: 'in_progress' })], sets: ac01Sets }),
    /completed/,
  );
  assert.match(problems({ sessions: [session({ name: 'Leg day' })], sets: ac01Sets }), /Chest day/);
  assert.match(
    problems({ sessions: [session({ local_date: '2026-12-11' })], sets: ac01Sets }),
    /start-local date 2026-12-12/,
  );
  // A pending prescribed set that was invented, a lost one, a changed value, or a duplicate row.
  assert.match(
    problems({ sessions: [session()], sets: [...ac01Sets, set('m4', 20)] }),
    /expected sets/,
  );
  assert.match(problems({ sessions: [session()], sets: ac01Sets.slice(1) }), /expected sets/);
  assert.match(
    problems({ sessions: [session()], sets: [set('m1', 60), set('m2', 60), set('m3', 25)] }),
    /expected sets/,
  );
  assert.match(
    problems({ sessions: [session()], sets: [set('m1', 60), set('m1', 60), set('m3', 20)] }),
    /mutation id/,
  );
  assert.match(
    problems({
      sessions: [session()],
      sets: [set('m1', 60, 8, { session_id: 'other' }), ...ac01Sets.slice(1)],
    }),
    /another session/,
  );
});

test("AC01 judges the date in the session's own zone, not in UTC or the host's", () => {
  const late = { started_at: '2026-12-12T19:00:00Z', timezone: 'Asia/Kolkata' };
  assert.deepEqual(
    checkAc01({ sessions: [session({ ...late, local_date: '2026-12-13' })], sets: ac01Sets }),
    [],
  );
  assert.match(
    checkAc01({
      sessions: [session({ ...late, local_date: '2026-12-12' })],
      sets: ac01Sets,
    }).join(),
    /start-local date 2026-12-13/,
  );
});

test('AC01 holds each set on its own exercise', () => {
  const moved = [set('m1', 60), set('m2', 60, 8, { instance_id: 'dumbbell' }), set('m3', 20)];
  assert.match(checkAc01({ sessions: [session()], sets: moved }).join(), /on two exercises/);
});

test('AC01 ignores deleted rows', () => {
  assert.deepEqual(
    checkAc01({
      sessions: [session(), session({ id: 'gone', deleted_at: '2026-12-12T05:00:00Z' })],
      sets: [...ac01Sets, set('m9', 99, 8, { deleted_at: '2026-12-12T05:00:00Z' })],
    }),
    [],
  );
});

const live = session({ name: 'Empty workout', status: 'in_progress' });
const ac14Sets = [set('m1', 60, 5), set('m2', 60, 5)];
const entry = (outcome, id, status, kind = 'set.commit') => ({
  outcome,
  ...(status ? { status } : {}),
  operation: { id, kind, entityId: 's1' },
});
const refused = (id) => entry('refused', id);
// The shape of a real run: the double tap's one operation is committed twice with both replies lost, the app is
// killed, the queued m1 is refused while offline (m2, logged offline, waits behind it), then both are delivered.
const goodLog = [
  entry('passed', 'create', 200, 'session.create'),
  entry('lost', 'm1', 200),
  entry('lost', 'm1', 200),
  refused('m1'),
  { outcome: 'refused', path: '/auth/v1/user' },
  entry('passed', 'm1', 200),
  entry('passed', 'm2', 200),
];
const ac14 = (data = {}) =>
  checkAc14({ sessions: [live], sets: ac14Sets, proxyLog: goodLog, ...data }).join('\n');
const without = (...indexes) => goodLog.filter((e, i) => !indexes.includes(i));
const replace = (index, value) => goodLog.map((e, i) => (i === index ? value : e));

test('AC14 passes when a lost reply was replayed and each acknowledged set is on the server exactly once', () => {
  assert.equal(ac14(), '');
});

test('AC14 refuses a vacuous run: no committed lost reply, no offline period, no replay', () => {
  assert.match(ac14({ proxyLog: without(1, 2) }), /no set\.commit reply was lost/);
  // A "lost" reply the server answered with an error committed nothing.
  assert.match(
    ac14({ proxyLog: [goodLog[0], entry('lost', 'm1', 409), ...goodLog.slice(3)] }),
    /no set\.commit reply was lost after the server committed it/,
  );
  assert.match(ac14({ proxyLog: without(3, 4) }), /never offline/);
  assert.match(ac14({ proxyLog: without(5) }), /operation m1 was never replayed/);
  // A replay the server refused is not a replay.
  assert.match(ac14({ proxyLog: replace(5, entry('passed', 'm1', 500)) }), /m1 was never replayed/);
  // A delivery logged before the loss does not count as its replay.
  assert.match(
    ac14({ proxyLog: [entry('passed', 'm1', 200), ...without(5)] }),
    /m1 was never replayed/,
  );
});

test('AC14 ties one set to the double tap and one to the offline kill', () => {
  // The double tap sent two operations: a duplicate, even if the offline set was then lost.
  assert.match(
    ac14({ proxyLog: [...goodLog.slice(0, 3), entry('lost', 'm3', 200), ...goodLog.slice(3)] }),
    /double tap must send exactly one set operation, it sent 2/,
  );
  // Nothing was logged offline: the kill-after-feedback set never existed.
  assert.match(ac14({ proxyLog: without(6) }), /exactly one set must be logged offline, 0/);
  assert.match(
    ac14({
      proxyLog: [...goodLog, entry('passed', 'm4', 200)],
      sets: [...ac14Sets, set('m4', 60, 5)],
    }),
    /exactly one set must be logged offline, 2/,
  );
  assert.match(ac14({ proxyLog: replace(6, entry('passed', 'm2', 500)) }), /m2 was never replayed/);
});

test('AC14 refuses every kind of duplicate or loss on the server', () => {
  assert.match(ac14({ sets: [...ac14Sets, set('m3', 60, 5)] }), /exactly 2 sets, found 3/);
  assert.match(ac14({ sets: [set('m2', 60, 5)] }), /exactly 2 sets, found 1/);
  assert.match(ac14({ sets: [set('m1', 60, 5), set('m1', 60, 5)] }), /mutation id/);
  assert.match(ac14({ sets: [set('m1', 60, 5), set('m2', 65, 5)] }), /5 reps at 60 kg/);
  assert.match(
    ac14({ sets: [set('m1', 60, 5), set('m9', 60, 5)] }),
    /acknowledged set m2 has 0 rows on the server/,
  );
  assert.match(ac14({ sessions: [] }), /exactly one session/);
  assert.match(ac14({ proxyLog: [] }), /never offline/);
  // The --break server self-test: the same good run fails when three sets are expected.
  assert.match(ac14({ expectedSets: 3 }), /exactly 3 sets, found 2/);
});

// AC38: the workout (dated on the later day) now counts toward the earlier, free day the member picked.
const day = (id, date, patch = {}) => ({
  id,
  local_date: date,
  status: 'missed',
  session_id: null,
  revision: 2,
  ...patch,
});
const relinked = (patch = {}) => ({
  sessions: [
    session({ id: 'w1', local_date: '2026-12-17', occurrence_id: 'early', ...patch.session }),
  ],
  occurrences: patch.occurrences ?? [
    day('early', '2026-12-14', { status: 'completed', session_id: 'w1' }),
    day('late', '2026-12-17'),
  ],
  proxyLog: patch.proxyLog ?? [
    {
      operation: { kind: 'session.relink', entityId: 'w1', id: 'op1' },
      outcome: 'passed',
      status: 200,
    },
  ],
});

test('AC38 passes when the workout moved to the earlier day, the later day is Missed and free, and one relink was accepted', () => {
  assert.deepEqual(checkAc38(relinked()), []);
});

test('AC38 names every way the move can be wrong', () => {
  const problems = (patch) => checkAc38(relinked(patch)).join('\n');
  assert.match(
    checkAc38({ sessions: [], occurrences: [], proxyLog: [] }).join(),
    /exactly one workout, found 0/,
  );
  assert.match(problems({ session: { occurrence_id: 'late' } }), /not the earlier day 2026-12-14/);
  assert.match(
    problems({
      occurrences: [
        day('early', '2026-12-14'),
        day('late', '2026-12-17', { status: 'completed', session_id: 'w1' }),
      ],
      session: { occurrence_id: 'late' },
    }),
    /earlier day is missed/,
  );
  assert.match(
    problems({
      occurrences: [
        day('early', '2026-12-14', { status: 'completed', session_id: 'w1' }),
        day('late', '2026-12-17', { status: 'completed', session_id: 'w1' }),
      ],
    }),
    /later day is completed/,
  );
  assert.match(problems({ session: { local_date: '2026-12-14' } }), /date moved to 2026-12-14/);
  assert.match(problems({ session: { status: 'in_progress' } }), /expected completed/);
  assert.match(
    problems({ occurrences: [day('early', '2026-12-14')] }),
    /exactly two planned days, found 1/,
  );
  assert.match(problems({ proxyLog: [] }), /sent 0 and 0 were accepted/);
  const relink = (outcome, status, entityId = 'w1') => ({
    operation: { kind: 'session.relink', entityId, id: 'x' },
    outcome,
    status,
  });
  assert.match(
    problems({ proxyLog: [relink('passed', 200), relink('passed', 200)] }),
    /sent 2 and 2 were accepted/,
  );
  assert.match(problems({ proxyLog: [relink('passed', 500)] }), /sent 1 and 0 were accepted/);
  assert.match(
    problems({ proxyLog: [relink('passed', 200, 'other')] }),
    /sent 0/,
    "another workout's relink does not count",
  );
  assert.match(
    problems({
      proxyLog: [
        {
          operation: { kind: 'set.commit', entityId: 'w1', id: 'x' },
          outcome: 'passed',
          status: 200,
        },
      ],
    }),
    /sent 0 and 0/,
  );
});
