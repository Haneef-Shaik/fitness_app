import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { epley } from './calculations.ts';
import { exerciseSchema, performedSetSchema, type PerformedSet } from './models.ts';
import { E1RM_FORMULA, exerciseRecordsWireSchema, trainingRecords } from './training.ts';

type Vector = {
  id: string;
  formula?: 'epley.v1' | 'epley.v2';
  loggingType: string;
  loadBasis: string;
  setType: string;
  reps: number;
  loadKg: number;
  deleted: boolean;
  expected: string | null;
};
const { vectors } = JSON.parse(
  readFileSync(new URL('../fixtures/e1rm-v2.v1.json', import.meta.url), 'utf8'),
) as { vectors: Vector[] };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const exercise = (loggingType: string, loadBasis: string) =>
  exerciseSchema.parse({
    id: id(1),
    version: 1,
    name: 'Bench',
    type: loggingType,
    loadBasis,
    multiplier: 1,
    equipment: 'barbell',
    primaryMuscles: ['chest'],
    secondaryMuscles: [],
    instructions: '',
    aliases: [],
    ownerId: null,
    archived: false,
  });
const set = (n: number, over: Partial<PerformedSet>): PerformedSet =>
  performedSetSchema.parse({
    id: id(100 + n),
    mutationId: id(200 + n),
    instanceId: id(2),
    reps: 8,
    loadKg: 80,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    rir: null,
    type: 'working',
    notes: '',
    performedAt: `2026-12-0${(n % 9) + 1}T10:00:00.000Z`,
    revision: 1,
    deletedAt: null,
    ...over,
  });

for (const v of vectors) {
  test(`e1RM vector ${v.id}`, () => {
    const got = epley(
      set(1, {
        reps: v.reps,
        loadKg: v.loadKg,
        type: v.setType as PerformedSet['type'],
        deletedAt: v.deleted ? '2026-12-01T11:00:00.000Z' : null,
        ...(v.formula ? { e1rmFormula: v.formula } : {}),
      }),
      exercise(v.loggingType, v.loadBasis),
    );
    if (v.expected === null) assert.equal(got, null);
    else assert.ok(Math.abs(got! - Number(v.expected)) < 1e-6, `${v.id}: ${got}`);
  });
}

test('the formula given to new sets is v2', () => {
  assert.equal(E1RM_FORMULA, 'epley.v2');
});

test('a stored set rejects an unknown formula version', () => {
  assert.throws(() => set(1, { e1rmFormula: 'epley.v3' as never }));
});

const session = (sets: PerformedSet[]) => ({
  id: id(3),
  ownerId: id(4),
  name: 'Push',
  programmeId: null,
  dayId: null,
  occurrenceId: null,
  startedAt: '2026-12-01T10:00:00.000Z',
  endedAt: '2026-12-01T11:00:00.000Z',
  timezone: 'Asia/Kolkata',
  localDate: '2026-12-01',
  status: 'completed' as const,
  revision: 1,
  instances: [
    { id: id(2), exercise: exercise('resistance', 'total'), prescription: null, skipped: false },
  ],
  sets,
  notes: '',
  pauses: [],
  restDeadline: null,
  deletedAt: null,
  syncState: 'synced' as const,
});

test('a v1 record keeps its value and names v1, beside a newer v2 set of 20 reps', () => {
  const [records] = trainingRecords([
    session([
      set(1, { reps: 20, loadKg: 80 }),
      set(2, { reps: 20, loadKg: 90, e1rmFormula: 'epley.v2' }),
    ]),
  ]);
  assert.equal(records!.e1rm!.setId, id(101));
  assert.equal(records!.e1rmFormula, 'epley.v1');
});

test('a v2 record names v2', () => {
  const [records] = trainingRecords([session([set(2, { reps: 8, e1rmFormula: 'epley.v2' })])]);
  assert.equal(records!.e1rmFormula, 'epley.v2');
});

test('with no estimate at all, the record names the newest formula among its sets', () => {
  const [v2] = trainingRecords([session([set(1, { reps: 20, e1rmFormula: 'epley.v2' })])]);
  assert.equal(v2!.e1rm, null);
  assert.equal(v2!.e1rmFormula, 'epley.v2');
});

test('the wire shape of a record accepts both formula versions and no other', () => {
  const [records] = trainingRecords([session([set(2, { reps: 8, e1rmFormula: 'epley.v2' })])]);
  const wire = {
    exerciseId: records!.exerciseId,
    exerciseVersion: 1,
    loadBasis: 'total',
    name: 'Bench',
    e1rmFormula: 'epley.v2',
    maxLoad: null,
    e1rm: null,
    volume: null,
    repsAtLoad: [],
  };
  assert.ok(exerciseRecordsWireSchema.safeParse(wire).success);
  assert.ok(exerciseRecordsWireSchema.safeParse({ ...wire, e1rmFormula: 'epley.v1' }).success);
  assert.ok(!exerciseRecordsWireSchema.safeParse({ ...wire, e1rmFormula: 'epley.v3' }).success);
});
