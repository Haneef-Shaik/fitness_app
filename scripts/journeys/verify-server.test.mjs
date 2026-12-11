import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAc01, checkAc14, localDateOf } from './verify-server.mjs';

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
  deleted_at: null,
  ...patch,
});
const ac01Sets = [set('m1', 60), set('m2', 60), set('m3', 20)];

test('the start-local date is the calendar date where the session started', () => {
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
const entry = (outcome, id, kind = 'set.commit') => ({
  outcome,
  operation: { id, kind, entityId: 's1' },
});
const goodLog = [
  entry('passed', 'create', 'session.create'),
  entry('lost', 'm1'),
  entry('refused', 'm2'),
  entry('passed', 'm1'),
  entry('passed', 'm2'),
];

test('AC14 passes when a lost reply was replayed and each acknowledged set is on the server exactly once', () => {
  assert.deepEqual(checkAc14({ sessions: [live], sets: ac14Sets, proxyLog: goodLog }), []);
});

test('AC14 refuses a vacuous run and every kind of duplicate or loss', () => {
  const problems = (data) =>
    checkAc14({ sessions: [live], sets: ac14Sets, proxyLog: goodLog, ...data }).join('\n');
  assert.match(
    problems({ proxyLog: goodLog.filter((e) => e.outcome !== 'lost') }),
    /no set\.commit reply was lost/,
  );
  assert.match(
    problems({ proxyLog: goodLog.filter((e) => e.outcome !== 'refused') }),
    /never offline/,
  );
  assert.match(
    problems({ proxyLog: goodLog.filter((e, i) => i !== 3) }),
    /lost operation m1 was never replayed/,
  );
  assert.match(problems({ sets: [...ac14Sets, set('m3', 60, 5)] }), /exactly 2 sets, found 3/);
  assert.match(problems({ sets: [set('m2', 60, 5)] }), /exactly 2 sets, found 1/);
  assert.match(problems({ sets: [set('m1', 60, 5), set('m1', 60, 5)] }), /mutation id/);
  assert.match(problems({ sets: [set('m1', 60, 5), set('m2', 65, 5)] }), /5 reps at 60 kg/);
  assert.match(
    problems({ sets: [set('m1', 60, 5), set('m9', 60, 5)] }),
    /lost operation m1|m2 is not on the server/,
  );
  assert.match(problems({ sessions: [] }), /exactly one session/);
  // The --break server self-test: the same good run fails when three sets are expected.
  assert.match(problems({ expectedSets: 3 }), /exactly 3 sets, found 2/);
});
