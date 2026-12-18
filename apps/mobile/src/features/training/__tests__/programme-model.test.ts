import {
  addDay,
  addExercise,
  duplicateProgramme,
  isSchedulable,
  moveDay,
  movePrescription,
  prescriptionProblem,
  removeDay,
  removePrescription,
  setSuperset,
  updateDay,
  updatePrescription,
  weekdayLabelKeys,
} from '../programmes/programme-model';
import { exercise, programme } from './train-fixtures';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-0000000100${String(++n).padStart(2, '0')}`;
const bench = exercise();
const squat = exercise({ id: '20000000-0000-4000-8000-000000000002', name: 'Squat' });
const base = () =>
  programme({ days: [{ id: 'd1', name: 'Push', notes: '', weekdays: [1], exercises: [] }] });

describe('programme edits are immutable', () => {
  it('adds a day, a renamed day and an exercise without touching the original', () => {
    const p = base();
    const q = addExercise(updateDay(addDay(p, 'd2'), 'd1', { name: 'Chest' }), 'd1', 'x1', bench);
    expect(p.days).toHaveLength(1);
    expect(p.days[0]!.name).toBe('Push');
    expect(q.days.map((d) => d.name)).toEqual(['Chest', '']);
    expect(q.days[0]!.exercises[0]).toMatchObject({
      id: 'x1',
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 90,
      loadKg: null,
    });
  });
  it('allows the same exercise twice in a day', () => {
    const q = addExercise(addExercise(base(), 'd1', 'x1', bench), 'd1', 'x2', bench);
    expect(q.days[0]!.exercises.map((e) => e.exercise.id)).toEqual([bench.id, bench.id]);
  });
  it('moves days and prescriptions, stopping at the ends', () => {
    const two = addDay(base(), 'd2');
    expect(moveDay(two, 'd2', -1).days.map((d) => d.id)).toEqual(['d2', 'd1']);
    expect(moveDay(two, 'd1', -1).days.map((d) => d.id)).toEqual(['d1', 'd2']);
    const ex = addExercise(addExercise(base(), 'd1', 'x1', bench), 'd1', 'x2', squat);
    expect(movePrescription(ex, 'd1', 'x2', -1).days[0]!.exercises.map((e) => e.id)).toEqual([
      'x2',
      'x1',
    ]);
    expect(movePrescription(ex, 'd1', 'x2', 1)).toEqual(ex);
  });
  it('removes a day and an exercise', () => {
    const ex = addExercise(addDay(base(), 'd2'), 'd1', 'x1', bench);
    expect(removeDay(ex, 'd2').days).toHaveLength(1);
    expect(removePrescription(ex, 'd1', 'x1').days[0]!.exercises).toEqual([]);
  });
  it('groups an exercise with the next one as a superset, and ungroups it', () => {
    const ex = addExercise(addExercise(base(), 'd1', 'x1', bench), 'd1', 'x2', squat);
    const grouped = setSuperset(ex, 'd1', 'x1', true, 'ss1');
    expect(grouped.days[0]!.exercises.map((e) => e.supersetId)).toEqual(['ss1', 'ss1']);
    expect(
      setSuperset(grouped, 'd1', 'x1', false, 'ss2').days[0]!.exercises.map((e) => e.supersetId),
    ).toEqual([null, null]);
    expect(setSuperset(ex, 'd1', 'x2', true, 'ss1')).toEqual(ex);
  });
});

describe('prescriptionProblem (PRD 6.2 ranges)', () => {
  const ok = addExercise(base(), 'd1', 'x1', bench).days[0]!.exercises[0]!;
  it('accepts the default and the edges', () => {
    expect(prescriptionProblem(ok)).toBeNull();
    expect(
      prescriptionProblem({ ...ok, sets: 50, repsMin: 1, repsMax: 1000, restSeconds: 3600 }),
    ).toBeNull();
    expect(prescriptionProblem({ ...ok, restSeconds: 0, loadKg: null })).toBeNull();
  });
  it('names the first problem as a copy key', () => {
    expect(prescriptionProblem({ ...ok, sets: 0 })).toBe('trainRxSets');
    expect(prescriptionProblem({ ...ok, sets: 51 })).toBe('trainRxSets');
    expect(prescriptionProblem({ ...ok, repsMin: 0 })).toBe('trainRxReps');
    expect(prescriptionProblem({ ...ok, repsMax: 1001 })).toBe('trainRxReps');
    expect(prescriptionProblem({ ...ok, repsMin: 10, repsMax: 8 })).toBe('trainRxRepsOrder');
    expect(prescriptionProblem({ ...ok, restSeconds: 3601 })).toBe('trainRxRest');
    expect(prescriptionProblem({ ...ok, restSeconds: -1 })).toBe('trainRxRest');
    expect(prescriptionProblem({ ...ok, loadKg: 2001 })).toBe('trainRxLoad');
    expect(prescriptionProblem({ ...ok, sets: Number.NaN })).toBe('trainRxSets');
  });
  it('updates a prescription by value', () => {
    const p = addExercise(base(), 'd1', 'x1', bench);
    expect(updatePrescription(p, 'd1', 'x1', { sets: 5 }).days[0]!.exercises[0]!.sets).toBe(5);
    expect(p.days[0]!.exercises[0]!.sets).toBe(3);
  });
});

describe('scheduling and duplicating', () => {
  it('needs at least one exercise to schedule; an incomplete plan is still a valid draft', () => {
    expect(isSchedulable(base())).toBe(false);
    expect(isSchedulable(addExercise(base(), 'd1', 'x1', bench))).toBe(true);
  });
  it('deep-copies a programme with fresh ids, as a draft that is not current', () => {
    const p = addExercise(base(), 'd1', 'x1', bench);
    const copy = duplicateProgramme({ ...p, current: true }, uuid, 'Copy');
    expect(copy.id).not.toBe(p.id);
    expect(copy.days[0]!.id).not.toBe('d1');
    expect(copy.days[0]!.exercises[0]!.id).not.toBe('x1');
    expect(copy).toMatchObject({
      name: 'Push pull legs Copy',
      current: false,
      archived: false,
      version: 1,
    });
  });
  it('has a copy key for each weekday, Sunday first as the data counts them', () => {
    expect(weekdayLabelKeys).toEqual(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
  });
});
