import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_API_URL } from './config.mjs';
import { seedBody, seedFood, seedSnapshots, seedTraining, shortDate } from './seed-scenarios.mjs';

const keys = {
  apiUrl: JOURNEY_API_URL,
  publishableKey: 'sb_publishable_p',
  secretKey: 'sb_secret_s',
};
const account = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.invalid',
  password: 'pw',
};
const NOW = new Date('2026-12-19T06:00:00Z');

/** A fake replay: records every operation and answers the reads the seeds make. */
function fakeReplay() {
  const operations = [];
  const send = async (url, init) => {
    const path = url.slice(JOURNEY_API_URL.length);
    const body = init.body ? JSON.parse(init.body) : null;
    const json = (value) => ({ ok: true, status: 200, text: async () => JSON.stringify(value) });
    if (path.startsWith('/auth/v1/token')) return json({ access_token: 'member-token' });
    if (path.startsWith('/rest/v1/performed_sets?'))
      return json([{ id: 'baseline-set', performed_at: '2026-12-08T01:31:00Z' }]);
    if (path.endsWith('apply_operation_v1')) {
      operations.push(body.p_operation);
      return json({ revision: operations.length });
    }
    throw new Error(`unexpected ${path}`);
  };
  return { operations, send };
}

test('the short date is the one the app prints, with no zero padding', () => {
  assert.equal(shortDate('2026-12-09'), '9 Dec 2026');
  assert.equal(shortDate('2026-09-30'), '30 Sep 2026');
});

test('training: an old session with its strongest set, the AC03 session, and an unfinished draft', async () => {
  const { operations, send } = fakeReplay();
  const seeded = await seedTraining(keys, account, { now: NOW, send });
  const creates = operations.filter((o) => o.kind === 'session.create');
  assert.deepEqual(
    creates.map((o) => o.payload.session.localDate),
    ['2026-11-09', '2026-12-16', '2026-12-19'],
    'forty days ago, three days ago, today',
  );
  const sets = (session) =>
    operations
      .filter((o) => o.kind === 'set.commit' && o.entityId === session.entityId)
      .map((o) => `${o.payload.set.type}:${o.payload.set.reps}x${o.payload.set.loadKg}`);
  assert.deepEqual(sets(creates[1]), [
    'warmup:10x40',
    'working:8x80',
    'working:8x80',
    'working:8x80',
  ]);
  assert.deepEqual(sets(creates[0]), ['working:10x50', 'working:5x100']);
  assert.deepEqual(sets(creates[2]), ['working:5x60']);
  const finished = operations.filter((o) => o.kind === 'session.finish').map((o) => o.entityId);
  assert.deepEqual(
    finished,
    [creates[0].entityId, creates[1].entityId],
    'the draft is never finished',
  );
  assert.deepEqual(seeded.flowEnv, {
    OLD_DATE: '9 Nov 2026',
    OLD_DAY: '9 November',
    AC03_DATE: '16 Dec 2026',
    AC03_DAY: '16 December',
  });
});

test('training: every set carries its own mutation id (the id the operation was sent with)', async () => {
  const { operations, send } = fakeReplay();
  await seedTraining(keys, account, { now: NOW, send });
  for (const o of operations.filter((x) => x.kind === 'set.commit'))
    assert.equal(o.payload.set.mutationId, o.id);
});

test('body: the AC19 weights, the 80 to 75 goal, and the AC42 strength fixture with its baseline set', async () => {
  const { operations, send } = fakeReplay();
  const seeded = await seedBody(keys, account, { now: NOW, send });
  const weights = operations.filter((o) => o.kind === 'body.save');
  assert.deepEqual(
    weights.map((o) => [o.payload.measuredAt.slice(0, 10), o.payload.weightKg]),
    [
      ['2026-12-14', 80],
      ['2026-12-14', 80.6],
      ['2026-12-16', 79],
      ['2026-12-18', 78],
    ],
  );
  const goals = operations.filter((o) => o.kind === 'goal.save').map((o) => o.payload);
  assert.deepEqual(
    goals.map((g) => [g.name, g.baseline, g.target]),
    [
      ['Cut to 75', 80, 75],
      ['Bench strength', 80, 100],
    ],
  );
  assert.equal(goals[1].baselineSetId, 'baseline-set');
  assert.equal(goals[1].startDate, '2026-12-09');
  assert.equal(goals[1].deadline, '2026-12-16');
  const lifts = operations
    .filter((o) => o.kind === 'set.commit')
    .map((o) => `${o.payload.set.type}:${o.payload.set.reps}x${o.payload.set.loadKg}`);
  assert.deepEqual(lifts, [
    'working:3x100',
    'working:6x80',
    'warmup:1x95',
    'working:5x90',
    'working:2x100',
  ]);
  assert.deepEqual(seeded.flowEnv, {
    LATEST_DATE: '18 Dec 2026',
    LATEST_ID: seeded.weights.at(-1).id,
    PREV_DATE: '16 Dec 2026',
  });
});

test('food: one meal with no protein stated, one with protein, against a 2,300 kcal target; nothing in the future', async () => {
  const { operations, send } = fakeReplay();
  await seedFood(keys, account, { now: NOW, send });
  const [target, ...meals] = operations;
  assert.equal(target.kind, 'target.save');
  assert.equal(target.payload.target.kcal, 2300);
  assert.deepEqual(
    meals.map((o) => [
      o.payload.meal.label,
      o.payload.meal.nutrients.kcal,
      o.payload.meal.nutrients.protein,
    ]),
    [
      ['Journey toast', 500, null],
      ['Journey dal', 300, 20],
    ],
  );
  for (const o of meals) assert.ok(Date.parse(o.payload.meal.consumedAt) < NOW.getTime());
});

test('seeding refuses any address but the journey replay', async () => {
  await assert.rejects(
    () =>
      seedFood({ ...keys, apiUrl: 'http://127.0.0.1:55321' }, account, { send: async () => ({}) }),
    /Seeding only on/,
  );
});

test('snapshots: a custom exercise used in a finished workout, and a custom food logged today, in that order', async () => {
  const { operations, send } = fakeReplay();
  const seeded = await seedSnapshots(keys, account, { now: NOW, send });
  assert.deepEqual(
    operations.map((o) => o.kind),
    ['exercise.save', 'session.create', 'set.commit', 'session.finish', 'food.save', 'meal.log'],
  );
  const [saved, created, committed, , food, meal] = operations;
  assert.equal(saved.payload.exercise.name, 'Journey cable press');
  const instance = created.payload.session.instances[0];
  assert.equal(instance.exercise.id, saved.payload.exercise.id, 'the session holds that exercise');
  assert.equal(instance.exercise.version, 1);
  assert.equal(committed.payload.set.reps, 10);
  assert.equal(committed.payload.set.loadKg, 30);
  assert.equal(meal.payload.meal.source, 'food');
  assert.equal(meal.payload.meal.foodId, food.payload.food.id);
  assert.equal(meal.payload.meal.localDate, '2026-12-19');
  // the figures checkSnapshots expects: 120 kcal per 100 g, logged as 100 g, and no food version pinned yet
  assert.equal(food.payload.food.nutrients.kcal, 120);
  assert.equal(food.payload.food.referenceQuantity, 100);
  assert.deepEqual(meal.payload.meal.amount, { kind: 'reference', quantity: 100, unit: 'g' });
  assert.equal(meal.payload.meal.foodVersion, null);
  assert.equal(seeded.flowEnv.SESSION_DATE, '16 Dec 2026');
  assert.equal(seeded.flowEnv.EXERCISE, 'Journey cable press');
  assert.equal(seeded.flowEnv.FOOD, 'Journey oats');
});
