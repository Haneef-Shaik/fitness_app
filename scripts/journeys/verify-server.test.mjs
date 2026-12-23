import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkAc01,
  checkAc14,
  checkAc38,
  checkBody,
  checkD17,
  checkLargeText,
  checkPermissions,
  checkSwitchUser,
  checkBarcode,
  checkFood,
  checkConflict,
  checkSnapshots,
  checkTraining,
  localDateOf,
} from './verify-server.mjs';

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

// ---- QA-3 member scenarios

const ws = (id, patch) => ({
  id,
  name: 'Chest day',
  status: 'completed',
  started_at: `2026-12-1${id}T12:30:00+00:00`,
  ended_at: `2026-12-1${id}T13:30:00+00:00`,
  local_date: `2026-12-1${id}`,
  timezone: 'Asia/Kolkata',
  deleted_at: null,
  ...patch,
});
const ps = (id, session, reps, load, patch = {}) => ({
  id,
  session_id: session,
  reps,
  load_kg: load,
  set_type: 'working',
  deleted_at: null,
  ...patch,
});
const trainingServer = () => ({
  sessions: [ws('1'), ws('2'), ws('3', { status: 'in_progress', ended_at: null })],
  sets: [
    ps('a', '1', 10, 50),
    ps('b', '1', 5, 100, { deleted_at: '2026-12-19T01:00:00Z' }),
    ps('c', '2', 10, 40, { set_type: 'warmup' }),
    ps('d', '2', 8, 80),
    ps('e', '2', 8, 80),
    ps('f', '2', 8, 80),
    ps('g', '3', 5, 60),
  ],
  proxyLog: [
    {
      outcome: 'passed',
      status: 200,
      operation: { kind: 'session.correct', entityId: '1', id: 'op1' },
    },
  ],
});

test('training: the strongest set removed, times kept, the other workouts as seeded, passes', () => {
  assert.deepEqual(checkTraining(trainingServer()), []);
});

test('training: an erased or still-live strongest set, a moved time, a changed workout or no accepted edit fail', () => {
  const erased = trainingServer();
  erased.sets = erased.sets.filter((row) => row.id !== 'b');
  assert.match(checkTraining(erased).join('\n'), /5x100 should be deleted/);
  const live = trainingServer();
  live.sets[1].deleted_at = null;
  assert.match(checkTraining(live).join('\n'), /should keep only 10x50/);
  const moved = trainingServer();
  moved.sessions[0].ended_at = '2026-12-11T14:30:00+00:00';
  assert.match(checkTraining(moved).join('\n'), /start and end moved/);
  const changed = trainingServer();
  changed.sets.pop();
  assert.match(checkTraining(changed).join('\n'), /draft changed/);
  const edited = trainingServer();
  edited.sets[3].reps = 7;
  assert.match(checkTraining(edited).join('\n'), /AC03 workout changed/);
  const silent = trainingServer();
  silent.proxyLog = [];
  assert.match(checkTraining(silent).join('\n'), /never sent an accepted edit/);
  const fewer = trainingServer();
  fewer.sessions.pop();
  assert.match(checkTraining(fewer).join('\n'), /three workouts/);
});

const body = (id, kg, date, patch = {}) => ({
  id,
  weight_kg: kg,
  measured_at: `${date}T02:00:00+00:00`,
  local_date: date,
  timezone: 'Asia/Kolkata',
  deleted_at: null,
  ...patch,
});
const bodyServer = () => ({
  bodyEntries: [
    body('w1', '80', '2026-12-14'),
    body('w2', '80.6', '2026-12-14'),
    body('w3', '79', '2026-12-16'),
    body('w4', '78', '2026-12-18', { deleted_at: '2026-12-19T01:00:00Z' }),
  ],
  goals: [
    { name: 'Cut to 75', metric: 'weight', baseline: '80', target: '75', status: 'active' },
    { name: 'Bench strength', metric: 'max_load', baseline: '80', target: '100', status: 'active' },
  ],
  profiles: [{ weight_unit: 'lb' }],
  proxyLog: [
    { outcome: 'passed', status: 200, operation: { kind: 'body.delete', entityId: 'w4', id: 'o' } },
  ],
});

test('body: the 78 deleted but kept, the others as seeded, both goals, pounds, passes', () => {
  assert.deepEqual(checkBody(bodyServer()), []);
});

test('body: an erased entry, a converted weight, a lost goal, a wrong unit or no delete operation fail', () => {
  const erased = bodyServer();
  erased.bodyEntries.pop();
  assert.match(checkBody(erased).join('\n'), /expected weights/);
  const converted = bodyServer();
  converted.bodyEntries[2].weight_kg = '174.2';
  assert.match(checkBody(converted).join('\n'), /expected weights/);
  const noGoal = bodyServer();
  noGoal.goals.pop();
  assert.match(checkBody(noGoal).join('\n'), /two seeded goals/);
  const unit = bodyServer();
  unit.profiles = [{ weight_unit: 'kg' }];
  assert.match(checkBody(unit).join('\n'), /expected lb/);
  const silent = bodyServer();
  silent.proxyLog = [];
  assert.match(checkBody(silent).join('\n'), /never sent an accepted body.delete/);
  const dates = bodyServer();
  dates.bodyEntries[1].local_date = '2026-12-15';
  assert.match(checkBody(dates).join('\n'), /measured-local date/);
});

const meal = (id, kcal, protein, label) => ({ id, label, kcal, protein, deleted_at: null });
const foodServer = () => ({
  mealItems: [
    meal('m1', '500', null, 'Journey toast'),
    meal('m2', '300', '20', 'Journey dal'),
    meal('m3', '2000', null, 'Quick add'),
  ],
  proxyLog: [
    { outcome: 'passed', status: 200, operation: { kind: 'meal.log', entityId: 'm3', id: 'op' } },
  ],
});

test('food: the stated and unstated macros kept as seeded, and the manual meal sent once, passes', () => {
  assert.deepEqual(checkFood(foodServer()), []);
});

test('food: an unknown macro stored as zero, a missing or twice-sent manual meal fail', () => {
  const zero = foodServer();
  zero.mealItems[0].protein = '0';
  assert.match(checkFood(zero).join('\n'), /expected meals/);
  const missing = foodServer();
  missing.mealItems.pop();
  assert.match(checkFood(missing).join('\n'), /expected meals/);
  const twice = foodServer();
  twice.proxyLog.push({
    outcome: 'passed',
    status: 200,
    operation: { kind: 'meal.log', entityId: 'm3', id: 'op2' },
  });
  assert.match(checkFood(twice).join('\n'), /more than one operation id/);
  const silent = foodServer();
  silent.proxyLog = [];
  assert.match(checkFood(silent).join('\n'), /never sent an accepted meal.log/);
});

// ---- AP-7 barcode on the phone

const scanned = 'Open Food Facts (ODbL) · barcode 8901262010320 · https://example.invalid/p';
const sent = (kind, entityId) => ({
  outcome: 'passed',
  status: 200,
  operation: { kind, entityId, id: `${kind}-${entityId}` },
});
const barcodeServer = () => ({
  foods: [
    { id: 'f1', name: 'Amul Butter', source: scanned },
    { id: 'f2', name: 'AP7 shop ladoo', source: 'Pack label · barcode 2000000000008' },
  ],
  mealItems: [
    { id: 'm1', kcal: '724', food_id: 'f1', deleted_at: null },
    { id: 'm2', kcal: '200', food_id: 'f2', deleted_at: null },
  ],
  proxyLog: [
    sent('food.save', 'f1'),
    sent('meal.log', 'm1'),
    sent('food.save', 'f2'),
    sent('meal.log', 'm2'),
  ],
});

test('barcode: the scanned product and the typed-in one are each the member’s food, logged once, passes', () => {
  assert.deepEqual(checkBarcode(barcodeServer()), []);
});

test('barcode: a missing, doubled, unlinked, unattributed or never-sent item fails', () => {
  const broken = (change) => {
    const server = barcodeServer();
    change(server);
    return checkBarcode(server).join('\n');
  };
  assert.match(
    broken((s) => s.mealItems.pop()),
    /expected one meal/,
  );
  assert.match(
    broken((s) => s.mealItems.push({ ...s.mealItems[0], id: 'm3' })),
    /expected one meal/,
  );
  assert.match(
    broken((s) => (s.mealItems[0].food_id = null)),
    /expected one meal/,
  );
  assert.match(
    broken((s) => (s.mealItems[1].kcal = null)),
    /no calories/,
  );
  assert.match(
    broken((s) => (s.foods[0].source = 'barcode 8901262010320')),
    /Open Food Facts/,
  );
  assert.match(
    broken((s) => s.foods.push({ ...s.foods[0], id: 'f3' })),
    /expected one food/,
  );
  assert.match(
    broken((s) => s.foods.pop()),
    /expected one food/,
  );
  assert.match(
    broken((s) => (s.proxyLog = s.proxyLog.slice(1))),
    /accepted food.save/,
  );
  assert.match(
    broken((s) => (s.proxyLog = s.proxyLog.slice(0, 3))),
    /accepted meal.log/,
  );
});

// ---- D17 on the phone

const d17Server = () => ({
  sessions: [ws('1', { status: 'in_progress', ended_at: null })],
  sets: [set('m1', 60, 5, { session_id: '1' }), set('m2', 60, 5, { session_id: '1' })],
  actions: [
    { at: '2026-12-19T10:00:00.000Z', action: 'account disabled' },
    { at: '2026-12-19T10:05:00.000Z', action: 'account active' },
  ],
  proxyLog: [
    {
      at: '2026-12-19T09:50:00.000Z',
      outcome: 'passed',
      status: 200,
      operation: { kind: 'set.commit', id: 'm1' },
    },
    {
      at: '2026-12-19T09:55:00.000Z',
      outcome: 'refused',
      operation: { kind: 'set.commit', id: 'm2' },
    },
    {
      at: '2026-12-19T10:06:00.000Z',
      outcome: 'passed',
      status: 200,
      operation: { kind: 'set.commit', id: 'm2' },
    },
  ],
});

test('D17: nothing sent while disabled, the synced and the parked set each once, passes', () => {
  assert.deepEqual(checkD17(d17Server()), []);
});

test('D17: a set sent while disabled, a parked set that never arrived, a duplicate or a missing disable fail', () => {
  const sent = d17Server();
  sent.proxyLog.splice(2, 0, {
    at: '2026-12-19T10:02:00.000Z',
    outcome: 'passed',
    status: 400,
    operation: { kind: 'set.commit', id: 'm2' },
  });
  assert.match(checkD17(sent).join('\n'), /while the account was disabled/);
  const lost = d17Server();
  lost.proxyLog.pop();
  lost.sets.pop();
  assert.match(checkD17(lost).join('\n'), /expected sets 5x60, 5x60/);
  const noParked = d17Server();
  noParked.proxyLog.pop();
  assert.match(checkD17(noParked).join('\n'), /first reach the server after/);
  const twice = d17Server();
  twice.sets.push(set('m2', 60, 5, { session_id: '1', id: 'dup' }));
  assert.match(checkD17(twice).join('\n'), /share a mutation id/);
  assert.match(checkD17({ ...d17Server(), actions: [] }).join('\n'), /never disabled/);
});

// ---- AC29 on the phone: a second member on the same phone

const switchServer = () => ({
  server: {
    sessions: [ws('1', { status: 'in_progress', ended_at: null })],
    sets: [set('m1', 60, 5, { session_id: '1' }), set('m2', 60, 5, { session_id: '1' })],
  },
  other: { sessions: [], sets: [], bodyEntries: [], mealItems: [] },
  proxyLog: [
    { outcome: 'passed', status: 200, operation: { kind: 'set.commit', id: 'm1' } },
    { outcome: 'passed', status: 200, operation: { kind: 'set.commit', id: 'm2' } },
  ],
});

test('AC29: the first member holds its two sets once, the second holds nothing, no foreign operation, passes', () => {
  assert.deepEqual(checkSwitchUser(switchServer()), []);
});

test('AC29: data on the second account, a foreign set operation or a missing set fail', () => {
  const crossed = switchServer();
  crossed.other.sets = [set('m2', 60, 5, { session_id: 'x' })];
  assert.match(checkSwitchUser(crossed).join('\n'), /second member holds 1 sets/);
  const meals = switchServer();
  meals.other.mealItems = [meal('m1', '500', null, 'x')];
  assert.match(checkSwitchUser(meals).join('\n'), /1 meals/);
  const foreign = switchServer();
  foreign.proxyLog.push({
    outcome: 'passed',
    status: 200,
    operation: { kind: 'set.commit', id: 'zzz' },
  });
  assert.match(checkSwitchUser(foreign).join('\n'), /not the first member's two/);
  const lost = switchServer();
  lost.server.sets.pop();
  assert.match(checkSwitchUser(lost).join('\n'), /expected sets 5x60, 5x60/);
});

test('large text: one 5 x 60 set in an open workout passes; two sets, another figure or a finished workout fail', () => {
  const ok = {
    sessions: [ws('1', { status: 'in_progress' })],
    sets: [set('m1', 60, 5, { session_id: '1' })],
  };
  assert.deepEqual(checkLargeText(ok), []);
  assert.match(
    checkLargeText({ ...ok, sets: [...ok.sets, set('m2', 60, 5, { session_id: '1' })] }).join('\n'),
    /expected sets 5x60/,
  );
  assert.match(
    checkLargeText({ ...ok, sets: [set('m1', 0, 5, { session_id: '1' })] }).join('\n'),
    /found 5x0/,
  );
  assert.match(
    checkLargeText({ ...ok, sessions: [ws('1')] }).join('\n'),
    /completed, expected in_progress|is completed/,
  );
});

// AC29: the phone removed the strongest set (5 x 100) of the old workout offline, and the second client had changed it to 6 x 100.
const conflictServer = (strongest) => ({
  sessions: [ws('1'), ws('2'), ws('3', { status: 'in_progress', ended_at: null })],
  sets: [
    ps('a', '1', 10, 50),
    strongest,
    ps('c', '2', 10, 40, { set_type: 'warmup' }),
    ps('d', '2', 8, 80),
    ps('e', '2', 8, 80),
    ps('f', '2', 8, 80),
    ps('g', '3', 5, 60),
  ],
});

test("conflict: keeping the server leaves the second client's 6 x 100 live, applying as a correction deletes it, nothing else moves", () => {
  const edited = ps('b', '1', 6, 100);
  const removed = ps('b', '1', 6, 100, { deleted_at: '2026-12-19T01:00:00Z' });
  assert.deepEqual(checkConflict({ ...conflictServer(edited), choice: 'server' }), []);
  assert.deepEqual(checkConflict({ ...conflictServer(removed), choice: 'correction' }), []);
});

test('conflict: the wrong end state for the choice, an overwritten edit, a lost set or a changed workout each fail', () => {
  const edited = ps('b', '1', 6, 100);
  const removed = ps('b', '1', 6, 100, { deleted_at: '2026-12-19T01:00:00Z' });
  assert.match(
    checkConflict({ ...conflictServer(removed), choice: 'server' }).join('\n'),
    /kept the server.*deleted/,
  );
  assert.match(
    checkConflict({ ...conflictServer(edited), choice: 'correction' }).join('\n'),
    /correction.*still live/,
  );
  const silent = ps('b', '1', 5, 100);
  assert.match(
    checkConflict({ ...conflictServer(silent), choice: 'server' }).join('\n'),
    /second client's edit.*6 x 100|6x100/,
  );
  const lost = conflictServer(edited);
  lost.sets = lost.sets.filter((row) => row.id !== 'a');
  assert.match(checkConflict({ ...lost, choice: 'server' }).join('\n'), /10x50/);
  const changed = conflictServer(edited);
  changed.sets.push(ps('z', '3', 5, 60));
  assert.match(checkConflict({ ...changed, choice: 'server' }).join('\n'), /draft/);
  assert.throws(() => checkConflict({ ...conflictServer(edited), choice: 'other' }), /choice/);
});

// AC15: the phone renamed the custom exercise and raised the custom food from 120 to 200 kcal; the old workout and the diary kept version 1.
const snapshotsServer = () => ({
  sessions: [
    ws('1', {
      instances: [{ exercise: { name: 'Journey cable press', version: 1 } }],
    }),
  ],
  sets: [ps('a', '1', 10, 30)],
  exercises: [
    { id: 'x', version: 1, name: 'Journey cable press' },
    { id: 'x', version: 2, name: 'Journey cable press 2' },
  ],
  foods: [
    { id: 'f', version: 1, nutrients: { kcal: 120 } },
    { id: 'f', version: 2, nutrients: { kcal: 200 } },
  ],
  mealItems: [{ id: 'm', kcal: 120, food_id: 'f', food_version: 1, deleted_at: null }],
});

test('snapshots: new versions saved, the old workout and the logged meal keep version 1, passes', () => {
  assert.deepEqual(checkSnapshots(snapshotsServer()), []);
});

test('snapshots: an edit that was not saved, or that changed the past, fails', () => {
  const noEdit = snapshotsServer();
  noEdit.exercises = noEdit.exercises.slice(0, 1);
  assert.match(checkSnapshots(noEdit).join('\n'), /exercise.*version 2/);
  const foodUnsaved = snapshotsServer();
  foodUnsaved.foods = foodUnsaved.foods.slice(0, 1);
  assert.match(checkSnapshots(foodUnsaved).join('\n'), /food.*version 2/);
  const renamedPast = snapshotsServer();
  renamedPast.sessions[0].instances[0].exercise.name = 'Journey cable press 2';
  assert.match(checkSnapshots(renamedPast).join('\n'), /old workout.*exercise/);
  const meal = snapshotsServer();
  meal.mealItems[0].kcal = 200;
  assert.match(checkSnapshots(meal).join('\n'), /meal.*120/);
  const load = snapshotsServer();
  load.sets = [ps('a', '1', 10, 35)];
  assert.match(checkSnapshots(load).join('\n'), /10x30/);
});

test('permissions: with notifications denied one workout with its one 5 x 60 set and one 400 kcal meal were still logged', () => {
  const good = {
    sessions: [ws('1', { status: 'in_progress', ended_at: null })],
    sets: [ps('a', '1', 5, 60)],
    mealItems: [{ id: 'm', kcal: 400, deleted_at: null }],
  };
  assert.deepEqual(checkPermissions(good), []);
  assert.match(checkPermissions({ ...good, sets: [] }).join('\n'), /5x60/);
  assert.match(checkPermissions({ ...good, mealItems: [] }).join('\n'), /400 kcal meal/);
  assert.match(checkPermissions({ ...good, sessions: [] }).join('\n'), /one workout/);
});

// QA-3.rest review: each branch of the AC15, AC31 and AC29 checks fails on its own fixture.
test('snapshots: every branch fails on its own fixture and a deleted meal does not count', () => {
  const sameName = snapshotsServer();
  sameName.exercises[1].name = 'Journey cable press';
  assert.match(checkSnapshots(sameName).join('\n'), /still has the old name/);
  const heldV2 = snapshotsServer();
  heldV2.sessions[0].instances[0].exercise.version = 2;
  assert.match(checkSnapshots(heldV2).join('\n'), /old workout.*exercise/);
  const noWorkout = snapshotsServer();
  noWorkout.sessions = [];
  assert.deepEqual(checkSnapshots(noWorkout), ['expected one workout, found 0']);
  const twoMeals = snapshotsServer();
  twoMeals.mealItems.push({ id: 'n', kcal: 120, food_id: 'f', food_version: 1, deleted_at: null });
  assert.match(checkSnapshots(twoMeals).join('\n'), /expected one meal, found 2/);
  const newFoodVersion = snapshotsServer();
  newFoodVersion.mealItems[0].food_version = 2;
  assert.match(checkSnapshots(newFoodVersion).join('\n'), /food version 1/);
  const wrongKcal = snapshotsServer();
  wrongKcal.foods[1].nutrients.kcal = 250;
  assert.match(checkSnapshots(wrongKcal).join('\n'), /200 kcal/);
  const deletedOnly = snapshotsServer();
  deletedOnly.mealItems[0].deleted_at = '2026-12-19T01:00:00Z';
  assert.match(checkSnapshots(deletedOnly).join('\n'), /expected one meal, found 0/);
  const deletedExtra = snapshotsServer();
  deletedExtra.mealItems.push({
    id: 'n',
    kcal: 5,
    food_version: 1,
    deleted_at: '2026-12-19T01:00:00Z',
  });
  assert.deepEqual(checkSnapshots(deletedExtra), []);
});

test('permissions: a second meal, another figure, a second workout, a doubled set or a deleted row each fail or are ignored as they should', () => {
  const good = {
    sessions: [ws('1', { status: 'in_progress', ended_at: null })],
    sets: [ps('a', '1', 5, 60)],
    mealItems: [{ id: 'm', kcal: 400, deleted_at: null }],
  };
  const extraMeal = {
    ...good,
    mealItems: [...good.mealItems, { id: 'n', kcal: 250, deleted_at: null }],
  };
  assert.match(checkPermissions(extraMeal).join('\n'), /exactly one 400 kcal meal, found 2/);
  const otherKcal = { ...good, mealItems: [{ id: 'm', kcal: 500, deleted_at: null }] };
  assert.match(checkPermissions(otherKcal).join('\n'), /400 kcal meal/);
  const twoWorkouts = { ...good, sessions: [...good.sessions, ws('2')] };
  assert.match(checkPermissions(twoWorkouts).join('\n'), /expected one workout, found 2/);
  const doubled = { ...good, sets: [...good.sets, ps('b', '1', 5, 60)] };
  assert.match(checkPermissions(doubled).join('\n'), /5x60/);
  const deleted = {
    sessions: [...good.sessions, ws('2', { deleted_at: '2026-12-19T01:00:00Z' })],
    sets: [...good.sets, ps('b', '1', 9, 9, { deleted_at: '2026-12-19T01:00:00Z' })],
    mealItems: [...good.mealItems, { id: 'n', kcal: 1, deleted_at: '2026-12-19T01:00:00Z' }],
  };
  assert.deepEqual(checkPermissions(deleted), []);
});

test('conflict: a changed AC03 workout, a fourth workout, a deleted or doubled 10 x 50 and two 100 kg sets each fail; the order of the rows does not matter', () => {
  const edited = ps('b', '1', 6, 100);
  const base = () => conflictServer(edited);
  const ac03 = base();
  ac03.sets = ac03.sets.filter((row) => row.id !== 'd');
  assert.match(checkConflict({ ...ac03, choice: 'server' }).join('\n'), /AC03 workout changed/);
  const four = base();
  four.sessions.push(ws('4'));
  assert.match(
    checkConflict({ ...four, choice: 'server' }).join('\n'),
    /expected three workouts, found 4/,
  );
  const deleted = base();
  deleted.sets[0] = ps('a', '1', 10, 50, { deleted_at: '2026-12-19T01:00:00Z' });
  assert.match(checkConflict({ ...deleted, choice: 'server' }).join('\n'), /10x50/);
  const doubled = base();
  doubled.sets.push(ps('a2', '1', 10, 50));
  assert.match(checkConflict({ ...doubled, choice: 'server' }).join('\n'), /10x50/);
  const two = base();
  two.sets.push(ps('b2', '1', 5, 100));
  assert.match(checkConflict({ ...two, choice: 'server' }).join('\n'), /one 100 kg set.*found 2/);
  const shuffled = base();
  shuffled.sessions.reverse();
  assert.deepEqual(checkConflict({ ...shuffled, choice: 'server' }), []);
});
