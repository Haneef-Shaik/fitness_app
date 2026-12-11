import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import {
  adherence,
  epley,
  sessionSummary,
  setVolume,
  validateSetForExercise,
} from './calculations.ts';
import { CANONICAL_DECIMAL, formatDecimal } from './encoding.ts';
import {
  exerciseSchema,
  performedSetSchema,
  sessionSchema,
  type Exercise,
  type PerformedSet,
  type WorkoutSession,
} from './models.ts';
import {
  previousOccurrence,
  trainingRecords,
  trainingSummary,
  type ExerciseRecords,
  type TrainingSummary,
} from './training.ts';

// One fixture file drives this test and scripts/backend/sql/training-fixtures.sql (003 §4.13); expected values live only there.
const fixtureBytes = readFileSync(new URL('../fixtures/ac03-training.v1.json', import.meta.url));
const decimal = z.string().regex(CANONICAL_DECIMAL);
const vectorId = z.string().regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/);
const exerciseKey = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);
const instant = z.iso.datetime({ offset: true });
const corrections = z.strictObject({
  delete: z.array(vectorId),
  edit: z.array(
    z.strictObject({ set: vectorId, reps: z.number().int().min(1), loadKg: decimal.nullable() }),
  ),
});
const historySession = z.strictObject({
  id: vectorId,
  status: sessionSchema.shape.status,
  deleted: z.boolean(),
  startedAt: instant,
  endedAt: instant.nullable(),
  localDate: z.iso.date(),
  day: exerciseKey.nullable(),
  sets: z
    .array(
      z.strictObject({
        id: vectorId,
        exercise: exerciseKey,
        setType: performedSetSchema.shape.type,
        deleted: z.boolean(),
        reps: z.number().int().min(1),
        loadKg: decimal.nullable(),
      }),
    )
    .min(1),
});
const holder = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape).nullable();
const recordExpect = z.strictObject({
  exercise: exerciseKey,
  maxLoad: holder({ loadKg: decimal, set: vectorId }),
  e1rm: holder({ e1rmKg: decimal, set: vectorId }),
  volume: holder({ volumeKgReps: decimal, session: vectorId }),
  repsAtLoad: z.array(
    z.strictObject({ loadKg: decimal.nullable(), reps: z.number().int(), set: vectorId }),
  ),
});
const tally = {
  sessions: z.number().int().min(0),
  workingSets: z.number().int().min(0),
  volumeKgReps: decimal.nullable(),
};
const fixtureSchema = z.strictObject({
  fixture: z.literal('ac03-training'),
  fixtureVersion: z.literal(2),
  formula: z.literal('training.v1'),
  source: z.string().min(1),
  decimal: z.string().min(1),
  nullSemantics: z.string().min(1),
  historyRules: z.string().min(1),
  exercises: z.record(
    exerciseKey,
    z.strictObject({
      name: z.string().min(1),
      lineage: exerciseKey,
      version: z.number().int().positive(),
      type: exerciseSchema.shape.type,
      loadBasis: exerciseSchema.shape.loadBasis,
      multiplier: exerciseSchema.shape.multiplier,
      primaryMuscles: z.array(z.string().min(1)).min(1),
    }),
  ),
  // Nullable is not optional: a missing expectation fails here instead of reading as null.
  setVectors: z
    .array(
      z.strictObject({
        id: vectorId,
        exercise: exerciseKey,
        setType: performedSetSchema.shape.type,
        deleted: z.boolean(),
        reps: z.number().int().nullable(),
        loadKg: decimal.nullable(),
        durationSeconds: z.number().int().nullable(),
        distanceMetres: decimal.nullable(),
        expect: z.strictObject({ volumeKgReps: decimal.nullable(), e1rmKg: decimal.nullable() }),
      }),
    )
    .min(10),
  sessionVectors: z
    .array(
      z.strictObject({
        id: vectorId,
        description: z.string().min(1),
        sets: z.array(vectorId).min(1),
        expect: z.strictObject({
          volumeKgReps: decimal.nullable(),
          workingSets: z.number().int().min(0),
        }),
      }),
    )
    .min(1),
  histories: z.record(
    vectorId,
    z.strictObject({ description: z.string().min(1), sessions: z.array(historySession).min(1) }),
  ),
  recordVectors: z
    .array(
      z.strictObject({
        id: vectorId,
        description: z.string().min(1),
        history: vectorId,
        corrections,
        expect: z.array(recordExpect),
      }),
    )
    .min(1),
  summaryVectors: z
    .array(
      z.strictObject({
        id: vectorId,
        description: z.string().min(1),
        history: vectorId,
        corrections,
        from: z.iso.date(),
        to: z.iso.date(),
        expect: z.strictObject({
          ...tally,
          exercises: z.array(z.strictObject({ exercise: exerciseKey, ...tally })),
          muscles: z.array(z.strictObject({ muscle: z.string().min(1), ...tally })),
        }),
      }),
    )
    .min(1),
  previousVectors: z
    .array(
      z.strictObject({
        id: vectorId,
        description: z.string().min(1),
        history: vectorId,
        before: instant,
        excludeSession: vectorId.nullable(),
        day: exerciseKey.nullable(),
        exercise: exerciseKey.nullable(),
        muscle: z.string().min(1).nullable(),
        expect: z.strictObject({ session: vectorId.nullable() }),
      }),
    )
    .min(1),
  adherenceVectors: z
    .array(
      z.strictObject({
        id: vectorId,
        description: z.string().min(1),
        today: z.iso.date(),
        from: z.iso.date(),
        to: z.iso.date(),
        occurrences: z.array(
          z.strictObject({
            date: z.iso.date(),
            status: z.enum(['pending', 'completed', 'missed', 'cancelled']),
          }),
        ),
        expect: z
          .strictObject({
            completed: z.number().int().min(0),
            due: z.number().int().min(1),
            percent: decimal,
          })
          .nullable(),
      }),
    )
    .min(1),
});
type Fixture = z.infer<typeof fixtureSchema>;
type SetVector = Fixture['setVectors'][number];
type HistorySession = Fixture['histories'][string]['sessions'][number];
type Corrections = z.infer<typeof corrections>;
const fixture = fixtureSchema.parse(JSON.parse(fixtureBytes.toString('utf8')));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Names stand for ids, and ids compare in code-unit order of the names (historyRules), so the UUIDs keep that order. */
function orderedIds(names: Iterable<string>, base: number): Map<string, string> {
  const sorted = [...new Set(names)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return new Map(sorted.map((name, i) => [name, uuid(base + i)]));
}
const lineageIds = orderedIds(
  Object.values(fixture.exercises).map((e) => e.lineage),
  100,
);
const idOf = (ids: Map<string, string>, name: string) => {
  const id = ids.get(name);
  assert.ok(id, `unknown name ${name}`);
  return id;
};
const exerciseKeys = Object.keys(fixture.exercises);
const exercises = new Map<string, Exercise>(
  Object.entries(fixture.exercises).map(([key, e]) => [
    key,
    exerciseSchema.parse({
      id: idOf(lineageIds, e.lineage),
      version: e.version,
      name: e.name,
      type: e.type,
      loadBasis: e.loadBasis,
      multiplier: e.multiplier,
      equipment: 'Fixture',
      primaryMuscles: e.primaryMuscles,
      secondaryMuscles: [],
      instructions: '',
      aliases: [],
      ownerId: null,
      archived: false,
    }),
  ]),
);
const vectors = new Map(fixture.setVectors.map((v) => [v.id, v]));
const exerciseFor = (key: string): Exercise => {
  const e = exercises.get(key);
  assert.ok(e, `unknown exercise ${key}`);
  return e;
};
const keyOfExercise = (id: string, version: number) => {
  const key = exerciseKeys.find(
    (k) => exerciseFor(k).id === id && exerciseFor(k).version === version,
  );
  assert.ok(key, `no fixture exercise has id ${id} version ${version}`);
  return key;
};
const vectorFor = (id: string): SetVector => {
  const v = vectors.get(id);
  assert.ok(v, `unknown set vector ${id}`);
  return v;
};
const instanceId = (key: string) => uuid(200 + exerciseKeys.indexOf(key));
const decimalOrNull = (value: number | null) => (value === null ? null : formatDecimal(value));

function performedSet(v: SetVector, n: number): PerformedSet {
  return performedSetSchema.parse({
    id: uuid(1000 + n),
    mutationId: uuid(2000 + n),
    instanceId: instanceId(v.exercise),
    reps: v.reps,
    loadKg: v.loadKg === null ? null : Number(v.loadKg),
    durationSeconds: v.durationSeconds,
    distanceMetres: v.distanceMetres === null ? null : Number(v.distanceMetres),
    rpe: null,
    rir: null,
    type: v.setType,
    notes: '',
    performedAt: '2026-10-12T06:00:00Z',
    revision: 1,
    deletedAt: v.deleted ? '2026-10-12T06:20:00Z' : null,
  });
}
function completedSession(name: string, refs: string[]): WorkoutSession {
  const sets = refs.map(vectorFor);
  return sessionSchema.parse({
    id: uuid(3000),
    ownerId: uuid(3001),
    name,
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    startedAt: '2026-10-12T05:30:00Z',
    endedAt: '2026-10-12T06:30:00Z',
    timezone: 'Asia/Kolkata',
    localDate: '2026-10-12',
    status: 'completed',
    revision: 1,
    instances: [...new Set(sets.map((v) => v.exercise))].map((key) => ({
      id: instanceId(key),
      exercise: exerciseFor(key),
      prescription: null,
      skipped: false,
    })),
    sets: sets.map(performedSet),
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'synced',
  });
}

/** A history as the app holds it, after the vector's corrections; plus the name maps to read results back. */
function history(name: string, fix: Corrections = { delete: [], edit: [] }) {
  const h = fixture.histories[name];
  assert.ok(h, `unknown history ${name}`);
  const sessionIds = orderedIds(
    h.sessions.map((s) => s.id),
    4000,
  );
  const setIds = orderedIds(
    h.sessions.flatMap((s) => s.sets.map((x) => x.id)),
    5000,
  );
  const dayIds = orderedIds(
    h.sessions.flatMap((s) => (s.day ? [s.day] : [])),
    6000,
  );
  const known = new Set(setIds.keys());
  for (const ref of [...fix.delete, ...fix.edit.map((e) => e.set)])
    assert.ok(known.has(ref), `${name}: correction names unknown set ${ref}`);
  const build = (s: HistorySession): WorkoutSession =>
    sessionSchema.parse({
      id: idOf(sessionIds, s.id),
      ownerId: uuid(3001),
      name: s.id,
      programmeId: s.day ? uuid(3002) : null,
      dayId: s.day ? idOf(dayIds, s.day) : null,
      occurrenceId: null,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      timezone: 'UTC',
      localDate: s.localDate,
      status: s.status,
      revision: 1,
      instances: [...new Set(s.sets.map((x) => x.exercise))].map((key) => ({
        id: instanceId(key),
        exercise: exerciseFor(key),
        prescription: null,
        skipped: false,
      })),
      sets: s.sets.map((x, i) => {
        const edit = fix.edit.find((e) => e.set === x.id);
        const value = edit
          ? { reps: edit.reps, loadKg: edit.loadKg }
          : { reps: x.reps, loadKg: x.loadKg };
        const performedAt = new Date(Date.parse(s.startedAt) + (i + 1) * 60_000).toISOString();
        return {
          id: idOf(setIds, x.id),
          mutationId: uuid(7000 + i),
          instanceId: instanceId(x.exercise),
          reps: value.reps,
          loadKg: value.loadKg === null ? null : Number(value.loadKg),
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: x.setType,
          notes: '',
          performedAt,
          revision: 1,
          deletedAt: x.deleted || fix.delete.includes(x.id) ? performedAt : null,
        };
      }),
      notes: '',
      pauses: [],
      restDeadline: null,
      deletedAt: s.deleted ? (s.endedAt ?? s.startedAt) : null,
      syncState: 'synced',
    });
  const nameOf = (ids: Map<string, string>) => {
    const back = new Map([...ids].map(([k, v]) => [v, k]));
    return (id: string) => {
      const n = back.get(id);
      assert.ok(n, `unknown id ${id}`);
      return n;
    };
  };
  return {
    sessions: h.sessions.map(build),
    sessionIds,
    dayIds,
    sessionName: nameOf(sessionIds),
    setName: nameOf(setIds),
  };
}

test('training.v1 set vectors match setVolume and epley', () => {
  const failures: string[] = [];
  for (const [n, v] of fixture.setVectors.entries()) {
    const exercise = exerciseFor(v.exercise);
    const set = performedSet(v, n);
    assert.doesNotThrow(
      () => validateSetForExercise(set, exercise),
      `${v.id}: the input must be a set the app can save`,
    );
    const volume = decimalOrNull(setVolume(set, exercise));
    const e1rm = decimalOrNull(epley(set, exercise));
    if (volume !== v.expect.volumeKgReps)
      failures.push(`${v.id} volumeKgReps: expected ${v.expect.volumeKgReps}, got ${volume}`);
    if (e1rm !== v.expect.e1rmKg)
      failures.push(`${v.id} e1rmKg: expected ${v.expect.e1rmKg}, got ${e1rm}`);
  }
  assert.deepEqual(failures, []);
});
test('training.v1 session vectors match sessionSummary (AC03, and null when nothing is eligible)', () => {
  const failures: string[] = [];
  for (const v of fixture.sessionVectors) {
    const summary = sessionSummary(completedSession(v.id, v.sets));
    const volume = decimalOrNull(summary.volume);
    if (volume !== v.expect.volumeKgReps)
      failures.push(`${v.id} volumeKgReps: expected ${v.expect.volumeKgReps}, got ${volume}`);
    if (summary.workingSets !== v.expect.workingSets)
      failures.push(
        `${v.id} workingSets: expected ${v.expect.workingSets}, got ${summary.workingSets}`,
      );
  }
  assert.deepEqual(failures, []);
});

/** A record list in the fixture's terms: exercise keys and set and session names, values as canonical decimals. */
function recordsAsFixture(records: ExerciseRecords[], h: ReturnType<typeof history>) {
  return records
    .map((r) => ({
      exercise: keyOfExercise(r.exerciseId, r.exerciseVersion),
      maxLoad: r.maxLoad && {
        loadKg: formatDecimal(r.maxLoad.loadKg),
        set: h.setName(r.maxLoad.setId),
      },
      e1rm: r.e1rm && { e1rmKg: formatDecimal(r.e1rm.e1rmKg), set: h.setName(r.e1rm.setId) },
      volume: r.volume && {
        volumeKgReps: formatDecimal(r.volume.volumeKgReps),
        session: h.sessionName(r.volume.sessionId),
      },
      repsAtLoad: r.repsAtLoad.map((x) => ({
        loadKg: decimalOrNull(x.loadKg),
        reps: x.reps,
        set: h.setName(x.setId),
      })),
    }))
    .sort((a, b) => (a.exercise < b.exercise ? -1 : 1));
}
const byKey = <T extends { exercise: string }>(list: T[]) =>
  [...list].sort((a, b) => (a.exercise < b.exercise ? -1 : 1));
test('training.v1 record vectors match trainingRecords (PRs, versioned e1RM; AC17 next-best after delete and edit)', () => {
  for (const v of fixture.recordVectors) {
    const h = history(v.history, v.corrections);
    const records = trainingRecords(h.sessions);
    for (const r of records)
      assert.equal(
        r.e1rmFormula,
        'epley.v1',
        `${v.id}: every record names its e1RM formula version`,
      );
    assert.deepEqual(recordsAsFixture(records, h), byKey(v.expect), v.id);
  }
});
function summaryAsFixture(s: TrainingSummary) {
  return {
    sessions: s.sessions,
    workingSets: s.workingSets,
    volumeKgReps: decimalOrNull(s.volumeKgReps),
    exercises: byKey(
      s.exercises.map((e) => ({
        exercise: keyOfExercise(e.exerciseId, e.exerciseVersion),
        sessions: e.sessions,
        workingSets: e.workingSets,
        volumeKgReps: decimalOrNull(e.volumeKgReps),
      })),
    ),
    muscles: s.muscles.map((m) => ({
      muscle: m.muscle,
      sessions: m.sessions,
      workingSets: m.workingSets,
      volumeKgReps: decimalOrNull(m.volumeKgReps),
    })),
  };
}
test('training.v1 summary vectors match trainingSummary (volume, frequency, muscle allocation; AC03; AC17 recompute)', () => {
  for (const v of fixture.summaryVectors) {
    const h = history(v.history, v.corrections);
    const summary = trainingSummary(h.sessions, { from: v.from, to: v.to });
    assert.deepEqual(
      summaryAsFixture(summary),
      { ...v.expect, exercises: byKey(v.expect.exercises) },
      v.id,
    );
  }
});
test('training.v1 previous vectors match previousOccurrence (AC02)', () => {
  for (const v of fixture.previousVectors) {
    const h = history(v.history);
    const found = previousOccurrence(h.sessions, {
      before: v.before,
      excludeSessionId: v.excludeSession === null ? null : idOf(h.sessionIds, v.excludeSession),
      dayId: v.day === null ? null : idOf(h.dayIds, v.day),
      exerciseId: v.exercise === null ? null : exerciseFor(v.exercise).id,
      muscle: v.muscle,
    });
    assert.equal(found === null ? null : h.sessionName(found.id), v.expect.session, v.id);
  }
});
test('training.v1 adherence vectors match adherence', () => {
  for (const v of fixture.adherenceVectors) {
    const got = adherence(v.occurrences, v.today, { from: v.from, to: v.to });
    assert.deepEqual(
      got && { completed: got.completed, due: got.due, percent: formatDecimal(got.percent) },
      v.expect,
      v.id,
    );
  }
});

test('training.v1 fixture covers the PRD 8.1 and 8.2 cases with explicit nulls', (t) => {
  t.diagnostic(`fixture sha256 ${createHash('sha256').update(fixtureBytes).digest('hex')}`);
  const sets = fixture.setVectors;
  const sessions = fixture.sessionVectors;
  assert.equal(vectors.size, sets.length, 'set vector ids are unique');
  const allIds = [
    ...sessions,
    ...fixture.recordVectors,
    ...fixture.summaryVectors,
    ...fixture.previousVectors,
    ...fixture.adherenceVectors,
  ].map((v) => v.id);
  assert.equal(new Set(allIds).size, allIds.length, 'vector ids are unique');
  for (const s of sessions) s.sets.forEach(vectorFor);
  for (const [name, h] of Object.entries(fixture.histories)) {
    const ids = [
      ...h.sessions.map((s) => s.id),
      ...h.sessions.flatMap((s) => s.sets.map((x) => x.id)),
    ];
    assert.equal(new Set(ids).size, ids.length, `${name}: session and set names are unique`);
    for (const s of h.sessions)
      for (const x of s.sets)
        assert.ok(
          ['resistance', 'bodyweight'].includes(exerciseFor(x.exercise).type),
          `${name}: history sets are resistance or bodyweight`,
        );
  }
  const lineages = Object.values(fixture.exercises).map((e) => `${e.lineage}@${e.version}`);
  assert.equal(
    new Set(lineages).size,
    lineages.length,
    'each exercise is a distinct lineage and version',
  );
  // The AC claims need their own vectors, so a fixture without them fails even when every other vector passes.
  const required: [string, boolean][] = [
    ['set ac03-working-80x8', vectors.has('ac03-working-80x8')],
    ...['ac03-session', 'no-eligible-session'].map((id): [string, boolean] => [
      `session ${id}`,
      sessions.some((s) => s.id === id),
    ]),
    ...[
      'records-bench-history',
      'ac17-delete-strongest-e1rm',
      'ac17-delete-two-strongest',
      'ac17-edit-strongest',
      'records-edge-history',
    ].map((id): [string, boolean] => [
      `records ${id}`,
      fixture.recordVectors.some((s) => s.id === id),
    ]),
    ...[
      'ac03-day-summary',
      'ac17-month-summary-after-delete',
      'ac17-month-summary-after-edit',
      'nothing-counted-summary',
    ].map((id): [string, boolean] => [
      `summary ${id}`,
      fixture.summaryVectors.some((s) => s.id === id),
    ]),
    ...[
      'ac02-previous-plan-day',
      'ac02-last-chest-without-date',
      'ac02-draft-excluded-by-status',
      'ac02-strictly-before-same-instant',
      'ac02-no-match',
      'ac02-identical-start-tie-break',
      'ac02-muscle-trimmed-any-case',
    ].map((id): [string, boolean] => [
      `previous ${id}`,
      fixture.previousVectors.some((s) => s.id === id),
    ]),
    ...['adherence-through-today', 'adherence-not-scheduled'].map((id): [string, boolean] => [
      `adherence ${id}`,
      fixture.adherenceVectors.some((s) => s.id === id),
    ]),
  ];
  assert.deepEqual(
    required.filter(([, ok]) => !ok).map(([label]) => label),
    [],
    'missing required vectors',
  );
  const of = (v: SetVector) => exerciseFor(v.exercise);
  const covered: [string, boolean][] = [
    ...performedSetSchema.shape.type.options.map((type): [string, boolean] => [
      `set type ${type}`,
      sets.some((v) => v.setType === type),
    ]),
    ...exerciseSchema.shape.type.options.map((type): [string, boolean] => [
      `exercise type ${type}`,
      sets.some((v) => of(v).type === type),
    ]),
    ...exerciseSchema.shape.loadBasis.options.map((basis): [string, boolean] => [
      `load basis ${basis}`,
      sets.some((v) => of(v).loadBasis === basis),
    ]),
    ['a deleted set', sets.some((v) => v.deleted)],
    [
      'a counted volume with multiplier 2',
      sets.some((v) => of(v).multiplier === 2 && v.expect.volumeKgReps !== null),
    ],
    ['an e1RM at 1 rep', sets.some((v) => v.reps === 1 && v.expect.e1rmKg !== null)],
    ['an e1RM at 30 reps', sets.some((v) => v.reps === 30 && v.expect.e1rmKg !== null)],
    [
      'a counted set above 30 reps with no e1RM',
      sets.some((v) => v.reps === 31 && v.expect.e1rmKg === null && v.expect.volumeKgReps !== null),
    ],
    ['a set with no load', sets.some((v) => v.loadKg === null)],
    [
      'null and non-null volumes',
      sets.some((v) => v.expect.volumeKgReps === null) &&
        sets.some((v) => v.expect.volumeKgReps !== null),
    ],
    [
      'null and non-null e1RMs',
      sets.some((v) => v.expect.e1rmKg === null) && sets.some((v) => v.expect.e1rmKg !== null),
    ],
    [
      'an eligible zero volume, distinct from null',
      sets.some((v) => v.expect.volumeKgReps === '0'),
    ],
    ['a session with a null volume', sessions.some((s) => s.expect.volumeKgReps === null)],
    [
      'two versions of one exercise',
      new Set(Object.values(fixture.exercises).map((e) => e.lineage)).size < exerciseKeys.length,
    ],
    [
      'every session status in a history',
      sessionSchema.shape.status.options.every((st) =>
        Object.values(fixture.histories).some((h) => h.sessions.some((s) => s.status === st)),
      ),
    ],
    [
      'a deleted history session',
      Object.values(fixture.histories).some((h) => h.sessions.some((s) => s.deleted)),
    ],
    [
      'an assisted set in a history',
      Object.values(fixture.histories).some((h) =>
        h.sessions.some((s) =>
          s.sets.some((x) => exerciseFor(x.exercise).loadBasis === 'assistance'),
        ),
      ),
    ],
    [
      'a fractional record load',
      fixture.recordVectors.some((r) =>
        r.expect.some((e) => e.maxLoad !== null && !Number.isInteger(Number(e.maxLoad.loadKg))),
      ),
    ],
    [
      'a record with no holder',
      fixture.recordVectors.some((r) =>
        r.expect.some((e) => e.maxLoad === null && e.e1rm === null && e.volume === null),
      ),
    ],
    [
      'an unloaded rep record',
      fixture.recordVectors.some((r) =>
        r.expect.some((e) => e.repsAtLoad.some((x) => x.loadKg === null)),
      ),
    ],
    [
      'a summary with a null volume',
      fixture.summaryVectors.some((s) => s.expect.volumeKgReps === null),
    ],
    [
      'a muscle with a null volume',
      fixture.summaryVectors.some((s) => s.expect.muscles.some((m) => m.volumeKgReps === null)),
    ],
    [
      'a previous query by day, exercise and muscle',
      ['day', 'exercise', 'muscle'].every((k) =>
        fixture.previousVectors.some((p) => p[k as 'day'] !== null),
      ),
    ],
    [
      'a previous query with no match',
      fixture.previousVectors.some((p) => p.expect.session === null),
    ],
    [
      'every occurrence status',
      ['pending', 'completed', 'missed', 'cancelled'].every((st) =>
        fixture.adherenceVectors.some((a) => a.occurrences.some((o) => o.status === st)),
      ),
    ],
    ['a null adherence', fixture.adherenceVectors.some((a) => a.expect === null)],
  ];
  assert.deepEqual(
    covered.filter(([, ok]) => !ok).map(([label]) => label),
    [],
    'missing coverage',
  );
});

test('formatDecimal trims zeros, keeps integers and never returns negative zero', () => {
  const cases: [number, number, string][] = [
    [1920, 6, '1920'],
    [100.5, 6, '100.5'],
    [100, 0, '100'],
    [0, 6, '0'],
    [-0, 6, '0'],
    [-0.0000001, 6, '0'],
    [-0.0000004, 6, '0'],
    [-0.4, 0, '0'],
    [-2.5, 6, '-2.5'],
    [0.000001, 6, '0.000001'],
    [2 / 3, 6, '0.666667'],
    [1 / 3, 6, '0.333333'],
  ];
  for (const [value, scale, expected] of cases) {
    const got = formatDecimal(value, scale);
    assert.equal(got, expected, `formatDecimal(${Object.is(value, -0) ? '-0' : value}, ${scale})`);
    assert.match(got, CANONICAL_DECIMAL);
  }
});
test('formatDecimal refuses non-finite values and invalid scales', () => {
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e21])
    assert.throws(() => formatDecimal(value), /finite/, `value ${value}`);
  for (const scale of [-1, 1.5, 21])
    assert.throws(() => formatDecimal(1, scale), /Scale/, `scale ${scale}`);
});
test('formatDecimal rounds the binary double, not the decimal (known limit, 003 §4.13)', () => {
  // SQL round(1.005, 2) is 1.01, but the double nearest 1.005 is below it. The server value is authoritative; fixtures avoid such ties.
  assert.equal(formatDecimal(1.005, 2), '1');
});
