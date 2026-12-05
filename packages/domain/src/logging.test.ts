import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { platePairs, sessionSummary } from './calculations.ts';
import {
  adjustRest,
  classifyOperationFailure,
  DOUBLE_TAP_WINDOW_MS,
  isDoubleTap,
  nextInstanceAfterSet,
  OPERATION_REUSED_MESSAGE,
  restAfterCommit,
  restRemaining,
  restSecondsForCommit,
  retryDelaySeconds,
  type SetInput,
} from './logging.ts';
import type { WorkoutSession } from './models.ts';

// One fixture file drives this test and scripts/backend/verify-logging.mjs (PRD 7.2, 7.3, 20.2, 20.3, TR10).
const fixtureUrl = new URL('../fixtures/live-logging.v1.json', import.meta.url);
const deadline = z.number().nullable();
const restCase = z.strictObject({
  name: z.string(),
  deadlineInSeconds: deadline,
  action: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('commit'), restSeconds: z.number() }),
    z.strictObject({ kind: z.literal('adjust'), seconds: z.number() }),
    z.strictObject({ kind: z.literal('skip') }),
    z.strictObject({ kind: z.literal('remaining'), laterBySeconds: z.number().optional() }),
  ]),
  expect: z.union([
    z.strictObject({ deadlineInSeconds: deadline }),
    z.strictObject({ remainingSeconds: z.number() }),
  ]),
});
const plateCase = z.strictObject({
  name: z.string(),
  targetKg: z.number(),
  barKg: z.number(),
  available: z.array(z.number()),
  expect: z.union([
    z.strictObject({
      perSide: z.array(z.number()),
      remainderKg: z.number(),
      achievedKg: z.number(),
    }),
    z.strictObject({ error: z.string() }),
  ]),
});
const supersetCase = z.strictObject({
  name: z.string(),
  instances: z.array(
    z.strictObject({
      id: z.string(),
      supersetId: z.string().nullable(),
      planned: z.number(),
      restSeconds: z.number(),
      skipped: z.boolean(),
    }),
  ),
  steps: z.array(
    z.strictObject({ log: z.string(), next: z.string().nullable(), restSeconds: z.number() }),
  ),
  expect: z.strictObject({ rows: z.number() }),
});
const fixture = z
  .strictObject({
    version: z.literal(1),
    about: z.string(),
    nowMs: z.number(),
    rest: z.array(restCase),
    plates: z.array(plateCase),
    supersets: z.array(supersetCase),
    doubleTap: z.array(
      z.strictObject({
        name: z.string(),
        gapMs: z.number().nullable(),
        sameValues: z.boolean(),
        sameInstance: z.boolean(),
        expect: z.boolean(),
      }),
    ),
    failures: z.array(
      z.strictObject({
        name: z.string(),
        code: z.string().optional(),
        message: z.string().optional(),
        status: z.number().optional(),
        expect: z.enum(['conflict', 'rejected', 'retry', 'auth']),
      }),
    ),
    backoff: z.array(
      z.strictObject({ attempts: z.number(), minSeconds: z.number(), maxSeconds: z.number() }),
    ),
  })
  .parse(JSON.parse(readFileSync(fixtureUrl, 'utf8')));

const at = (seconds: number | null) =>
  seconds === null ? null : new Date(fixture.nowMs + seconds * 1000).toISOString();

for (const c of fixture.rest) {
  test(`rest timer: ${c.name}`, () => {
    const start = at(c.deadlineInSeconds);
    if (c.action.kind === 'remaining') {
      const now = fixture.nowMs + (c.action.laterBySeconds ?? 0) * 1000;
      assert.equal(
        restRemaining(start, now),
        (c.expect as { remainingSeconds: number }).remainingSeconds,
      );
      return;
    }
    const result =
      c.action.kind === 'commit'
        ? restAfterCommit(fixture.nowMs, c.action.restSeconds)
        : adjustRest(start, fixture.nowMs, c.action.kind === 'skip' ? null : c.action.seconds);
    assert.equal(result, at((c.expect as { deadlineInSeconds: number | null }).deadlineInSeconds));
  });
}
test('rest timer: a rest is never negative or fractional and refuses garbage', () => {
  assert.throws(() => restAfterCommit(fixture.nowMs, -1));
  assert.throws(() => restAfterCommit(fixture.nowMs, 1.5));
  assert.throws(() => restAfterCommit(Number.NaN, 30));
  assert.equal(restRemaining('not a date', fixture.nowMs), 0);
});

for (const c of fixture.plates) {
  test(`plate calculator: ${c.name}`, () => {
    if ('error' in c.expect) {
      assert.throws(() => platePairs(c.targetKg, c.barKg, c.available), {
        message: c.expect.error,
      });
      return;
    }
    assert.deepEqual(platePairs(c.targetKg, c.barKg, c.available), c.expect);
  });
}

function counts(c: (typeof fixture.supersets)[number], upTo: number) {
  const map = new Map(c.instances.map((i) => [i.id, 0]));
  for (const step of c.steps.slice(0, upTo)) map.set(step.log, (map.get(step.log) ?? 0) + 1);
  return map;
}
for (const c of fixture.supersets) {
  test(`superset: ${c.name}`, () => {
    c.steps.forEach((step, index) => {
      const after = counts(c, index + 1);
      const label = `step ${index + 1} (log ${step.log})`;
      assert.equal(nextInstanceAfterSet(c.instances, after, step.log), step.next, `${label}: next`);
      assert.equal(
        restSecondsForCommit(c.instances, after, step.log),
        step.restSeconds,
        `${label}: rest`,
      );
    });
    // Sets stay ordinary rows: the session summary counts one per commit, never one per round.
    const sets = c.steps.map((step, i) => ({
      id: `s${i}`,
      instanceId: step.log,
      type: 'working',
      deletedAt: null,
      reps: 5,
      loadKg: 20,
    }));
    const session = {
      startedAt: at(0),
      endedAt: at(60),
      pauses: [],
      sets,
      instances: c.instances.map((i) => ({
        id: i.id,
        exercise: { type: 'resistance', loadBasis: 'total', multiplier: 1 },
      })),
    } as unknown as WorkoutSession;
    assert.equal(sessionSummary(session, at(60) ?? '').workingSets, c.expect.rows);
    assert.equal(sets.length, c.expect.rows);
  });
}
test('superset: a manual choice of a finished exercise is still allowed to log (the rule only suggests)', () => {
  const c = fixture.supersets[0]!;
  const done = new Map(c.instances.map((i) => [i.id, i.planned]));
  assert.equal(nextInstanceAfterSet(c.instances, done, 'a'), null);
  assert.equal(restSecondsForCommit(c.instances, done, 'a'), 90);
});
test('superset: a logged id that is not an instance is refused', () => {
  const c = fixture.supersets[0]!;
  assert.throws(() => nextInstanceAfterSet(c.instances, new Map(), 'zzz'), /instance/i);
  assert.throws(() => restSecondsForCommit(c.instances, new Map(), 'zzz'), /instance/i);
});

const base: SetInput = {
  instanceId: '11111111-1111-4111-8111-111111111111',
  reps: 8,
  loadKg: 80,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  rir: null,
  type: 'working',
  notes: '',
};
for (const c of fixture.doubleTap) {
  test(`double tap: ${c.name}`, () => {
    const previous =
      c.gapMs === null ? null : { input: base, committedAtMs: fixture.nowMs - c.gapMs };
    const next: SetInput = {
      ...base,
      instanceId: c.sameInstance ? base.instanceId : '22222222-2222-4222-8222-222222222222',
      reps: c.sameValues ? base.reps : 9,
    };
    assert.equal(isDoubleTap(previous, next, fixture.nowMs), c.expect);
  });
}
test('double tap: a change in any one field makes it a different set', () => {
  const changes: Partial<SetInput>[] = [
    { reps: 9 },
    { loadKg: 82.5 },
    { durationSeconds: 30 },
    { distanceMetres: 100 },
    { rpe: 8 },
    { rir: 2 },
    { type: 'warmup' },
    { notes: 'felt heavy' },
  ];
  for (const change of changes) {
    const previous = { input: base, committedAtMs: fixture.nowMs - 100 };
    assert.equal(
      isDoubleTap(previous, { ...base, ...change }, fixture.nowMs),
      false,
      JSON.stringify(change),
    );
  }
});
test('double tap: the window is one second and a clock that went backwards is not a double tap', () => {
  assert.equal(DOUBLE_TAP_WINDOW_MS, 1000);
  assert.equal(
    isDoubleTap({ input: base, committedAtMs: fixture.nowMs + 5000 }, base, fixture.nowMs),
    false,
  );
});

for (const c of fixture.failures) {
  test(`outbox failure: ${c.name}`, () => {
    assert.equal(
      classifyOperationFailure({ code: c.code, message: c.message, status: c.status }),
      c.expect,
    );
  });
}
test('outbox failure: the reuse message is the one the server raises', () => {
  assert.equal(OPERATION_REUSED_MESSAGE, 'Operation ID reused with different input');
  assert.equal(
    classifyOperationFailure({ code: '22023', message: `${OPERATION_REUSED_MESSAGE}.` }),
    'conflict',
  );
});

for (const c of fixture.backoff) {
  test(`retry delay after ${c.attempts} attempts stays within ${c.minSeconds}-${c.maxSeconds} s`, () => {
    assert.equal(retryDelaySeconds(c.attempts, 0), c.minSeconds);
    assert.equal(retryDelaySeconds(c.attempts, 0.999999) <= c.maxSeconds, true);
    assert.equal(retryDelaySeconds(c.attempts, 0.999999) > c.maxSeconds - 0.01, true);
  });
}
test('retry delay: jitter is monotonic and a bad attempt count or random value is refused', () => {
  assert.equal(retryDelaySeconds(2, 0.2) < retryDelaySeconds(2, 0.8), true);
  assert.throws(() => retryDelaySeconds(-1, 0.5));
  assert.throws(() => retryDelaySeconds(1.5, 0.5));
  assert.throws(() => retryDelaySeconds(1, 1));
  assert.throws(() => retryDelaySeconds(1, -0.1));
});
