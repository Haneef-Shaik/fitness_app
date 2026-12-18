import {
  activeDays,
  addDay,
  addExercise,
  duplicateDay,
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

describe('AP-1 moving days past an archived one', () => {
  const days = (ids: string[], archivedIds: string[] = []) =>
    programme({
      days: ids.map((id) => ({
        id,
        name: id,
        notes: '',
        weekdays: [],
        exercises: [],
        ...(archivedIds.includes(id) ? { archived: true } : {}),
      })),
    });
  it('swaps with the next shown day, not with a hidden archived one', () => {
    const q = moveDay(days(['a', 'x', 'b'], ['x']), 'a', 1);
    expect(q.days.map((d) => d.id)).toEqual(['b', 'x', 'a']);
    expect(moveDay(days(['a', 'x', 'b'], ['x']), 'b', -1).days.map((d) => d.id)).toEqual([
      'b',
      'x',
      'a',
    ]);
  });
  it('does nothing at the ends or for an unknown day', () => {
    expect(moveDay(days(['a', 'b']), 'a', -1).days.map((d) => d.id)).toEqual(['a', 'b']);
    expect(moveDay(days(['a', 'b']), 'b', 1).days.map((d) => d.id)).toEqual(['a', 'b']);
    expect(moveDay(days(['a', 'b']), 'zz', 1).days.map((d) => d.id)).toEqual(['a', 'b']);
  });
});

describe('AP-1 plan day management', () => {
  const rx = (id: string) => ({
    id,
    exercise: bench,
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    loadKg: null,
    durationSeconds: null,
    distanceMetres: null,
    restSeconds: 90,
    supersetId: 'ss',
  });
  const two = () =>
    programme({
      days: [
        { id: 'd1', name: 'Push', notes: 'n', weekdays: [1, 4], exercises: [rx('x1'), rx('x2')] },
        { id: 'd2', name: 'Pull', notes: '', weekdays: [2], exercises: [], archived: true },
      ],
    });
  it('duplicates a day next to the original with fresh ids, no weekdays and the given name, leaving the original alone', () => {
    const p = two();
    const q = duplicateDay(p, 'd1', uuid, 'Push (copy)');
    expect(p.days).toHaveLength(2);
    expect(q.days.map((d) => d.name)).toEqual(['Push', 'Push (copy)', 'Pull']);
    const copy = q.days[1]!;
    expect(copy.id).not.toBe('d1');
    expect(copy.weekdays).toEqual([]);
    expect(copy.notes).toBe('n');
    expect(copy.exercises.map((e) => e.id)).not.toContain('x1');
    expect(copy.exercises).toHaveLength(2);
    expect(new Set(copy.exercises.map((e) => e.supersetId)).size).toBe(1);
    expect(copy.exercises[0]!.supersetId).not.toBe('ss');
  });
  it('a copy of an archived day is a live day', () => {
    const q = duplicateDay(two(), 'd2', uuid, 'Pull (copy)');
    expect(q.days[2]).not.toHaveProperty('archived');
  });
  it('returns the programme unchanged for an unknown day', () => {
    const p = two();
    expect(duplicateDay(p, 'nope', uuid, 'x')).toBe(p);
  });
  it('lists the days that are not archived, and only those count for scheduling', () => {
    expect(activeDays(two()).map((d) => d.id)).toEqual(['d1']);
    const onlyArchived = programme({
      days: [{ id: 'd', name: 'A', notes: '', weekdays: [], exercises: [rx('x')], archived: true }],
    });
    expect(isSchedulable(onlyArchived)).toBe(false);
    expect(isSchedulable(two())).toBe(true);
  });
});
