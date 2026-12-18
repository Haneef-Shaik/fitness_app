import { setCurrentLocale } from '@/lib/i18n';
import {
  clockText,
  liveSetsOf,
  prefillFor,
  restState,
  restTotal,
  setProgress,
  setValueText,
  syncLine,
  upNext,
} from '../logger-model';
import { exercise, instance, prescription, session, set } from './logger-fixtures';

const bench = exercise();
const plank = exercise({
  id: '00000000-0000-4000-8000-00000000e003',
  name: 'Plank',
  type: 'timed',
  loadBasis: 'none',
});
const at = (second: number) => new Date(Date.UTC(2026, 11, 10, 10, 0, second)).toISOString();

afterEach(() => setCurrentLocale('en'));

describe('clockText', () => {
  it('shows minutes and seconds, then hours, through the catalog', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(84)).toBe('1:24');
    expect(clockText(3725)).toBe('1:02:05');
    expect(clockText(-5)).toBe('0:00');
    expect(clockText(59.9)).toBe('0:59');
  });
});

describe('setValueText', () => {
  it('names load and reps in the member unit, and timed work in seconds', () => {
    const inst = instance(bench);
    expect(setValueText(set(inst.id, 80, 8, at(0)), bench, 'kg')).toBe('80 kg × 8');
    expect(setValueText(set(inst.id, 45.36, 5, at(0)), bench, 'lb')).toBe('100 lb × 5');
    expect(
      setValueText(
        set(inst.id, null, 12, at(0)),
        exercise({ type: 'bodyweight', loadBasis: 'none' }),
        'kg',
      ),
    ).toBe('12 reps');
    expect(
      setValueText(
        set(inst.id, null, 1, at(0)),
        exercise({ type: 'bodyweight', loadBasis: 'none' }),
        'kg',
      ),
    ).toBe('1 rep');
    expect(
      setValueText(set(inst.id, null, null, at(0), { durationSeconds: 45 }), plank, 'kg'),
    ).toBe('45 s');
  });
});

describe('prefillFor (PRD 7.2 priority)', () => {
  it('takes the prescription first', () => {
    const inst = instance(bench, prescription(bench, { loadKg: 60, repsMin: 8 }));
    expect(prefillFor(inst, [], { sets: [set(inst.id, 70, 5, at(0))] })).toMatchObject({
      loadKg: 60,
      reps: 8,
    });
  });

  it('then the matching set of the previous session, by position', () => {
    const inst = instance(bench, prescription(bench, { loadKg: null, repsMin: 8 }));
    const prior = { sets: [set(inst.id, 70, 10, at(0)), set(inst.id, 72.5, 8, at(1))] };
    const local = [set(inst.id, 75, 6, at(2))];
    expect(prefillFor(inst, local, prior)).toMatchObject({ loadKg: 72.5, reps: 8 });
  });

  it('then the preceding set of this workout, then nothing', () => {
    const inst = instance(bench);
    const local = [set(inst.id, 75, 6, at(2))];
    expect(prefillFor(inst, local, { sets: [set(inst.id, 70, 10, at(0))] })).toMatchObject({
      loadKg: 75,
      reps: 6,
    });
    expect(prefillFor(inst, [], null)).toEqual({
      loadKg: null,
      reps: null,
      durationSeconds: null,
      distanceMetres: null,
    });
  });
});

describe('syncLine', () => {
  const pending = session([], [], { status: 'in_progress', syncState: 'pending' });
  const synced = { ...pending, syncState: 'synced' as const };
  const conflicted = { ...pending, syncState: 'conflict' as const };
  const base = { offline: false, syncing: false, justSaved: false, review: false };

  it('puts a review first, whatever else is true', () => {
    expect(syncLine(conflicted, { ...base, offline: true, justSaved: true })).toBe('review');
    expect(syncLine(pending, { ...base, review: true })).toBe('review');
  });

  it('says offline while work waits and the server cannot be reached', () => {
    expect(syncLine(pending, { ...base, offline: true })).toBe('offline');
    expect(syncLine(pending, { ...base, offline: true, justSaved: true })).toBe('offline');
  });

  it('says durable right after a commit, pending after, syncing during a send, synced after', () => {
    expect(syncLine(pending, { ...base, justSaved: true })).toBe('durable');
    expect(syncLine(pending, base)).toBe('pending');
    expect(syncLine(pending, { ...base, syncing: true })).toBe('syncing');
    expect(syncLine(synced, base)).toBe('synced');
    expect(syncLine(synced, { ...base, offline: true })).toBe('synced');
  });
});

describe('restState', () => {
  it('reads the durable deadline and the rest the last set started', () => {
    const inst = instance(bench);
    const workout = session([inst], [set(inst.id, 80, 8, at(0))], {
      status: 'in_progress',
      restDeadline: at(120),
    });
    expect(restState(workout, Date.parse(at(36)))).toEqual({ remaining: 84, total: 120 });
    expect(restState(workout, Date.parse(at(121)))).toBeNull();
    expect(restState({ ...workout, restDeadline: null }, Date.parse(at(1)))).toBeNull();
    // The rest is over the moment the deadline is reached, and one second short of it is still a second to go.
    expect(restState(workout, Date.parse(at(120)))).toBeNull();
    expect(restState(workout, Date.parse(at(119)))).toEqual({ remaining: 1, total: 120 });
  });

  it('restTotal is the length of the rest the last set started, whatever the clock says', () => {
    const inst = instance(bench);
    const workout = session([inst], [set(inst.id, 80, 8, at(0))], {
      status: 'in_progress',
      restDeadline: at(135),
    });
    expect(restTotal(workout)).toBe(135);
    expect(restTotal({ ...workout, restDeadline: null })).toBeNull();
    expect(restTotal({ ...workout, sets: [] })).toBeNull();
    // A set the member deleted did not start this rest.
    const removed = { ...set(inst.id, 80, 8, at(100)), deletedAt: at(110) };
    expect(restTotal({ ...workout, sets: [...workout.sets, removed] })).toBe(135);
  });
});

describe('liveSetsOf', () => {
  it('lists the live sets in the order they were performed, whatever order the sync left them in', () => {
    const a = instance(bench);
    const second = set(a.id, 62.5, 8, at(30));
    const first = set(a.id, 60, 8, at(0));
    const removed = { ...set(a.id, 50, 8, at(10)), deletedAt: at(20) };
    const workout = session([a], [second, removed, first], { status: 'in_progress' });
    expect(liveSetsOf(workout, a.id).map((s) => s.loadKg)).toEqual([60, 62.5]);
  });
});

describe('setProgress and upNext', () => {
  it('counts planned sets, and logged sets beyond the plan', () => {
    const a = instance(bench, prescription(bench, { sets: 3 }));
    const b = instance(plank);
    const workout = session(
      [a, b],
      [
        set(a.id, 80, 8, at(0)),
        set(b.id, null, null, at(1), { durationSeconds: 30 }),
        set(b.id, null, null, at(2), { durationSeconds: 30 }),
      ],
      { status: 'in_progress' },
    );
    expect(setProgress(workout)).toEqual({ done: 3, total: 5 });
  });

  it('names the next exercise that is not skipped, with its planned sets', () => {
    const a = instance(bench);
    const skipped = { ...instance(plank), skipped: true };
    const c = instance(
      exercise({ id: '00000000-0000-4000-8000-00000000e004', name: 'Incline press' }),
      prescription(bench, { sets: 3 }),
    );
    const workout = session([a, skipped, c], [], { status: 'in_progress' });
    expect(upNext(workout, 0)).toEqual({ index: 2, name: 'Incline press', sets: 3 });
    expect(upNext(workout, 2)).toBeNull();
  });
});
