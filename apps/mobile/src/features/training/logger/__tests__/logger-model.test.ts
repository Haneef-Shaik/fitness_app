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
  aimText,
  afterRest,
  exerciseDone,
  nextToDo,
  resumeIndex,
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

  it('keeps a number the member changed for the next set, but not a warm-up’s', () => {
    const inst = instance(bench, prescription(bench, { loadKg: 60, repsMin: 8 }));
    const warmup = set(inst.id, 20, 15, at(1), { type: 'warmup' });
    expect(prefillFor(inst, [warmup], null)).toMatchObject({ loadKg: 60, reps: 8 });
    const heavier = set(inst.id, 62.5, 10, at(2));
    expect(prefillFor(inst, [warmup, heavier], null)).toMatchObject({ loadKg: 62.5, reps: 10 });
    // Short of the plan's reps: the new weight stays, the aim does not drop.
    const short = set(inst.id, 62.5, 6, at(3));
    expect(prefillFor(inst, [heavier, short], null)).toMatchObject({ loadKg: 62.5, reps: 8 });
  });

  it('then the matching set of the previous session, by position', () => {
    const inst = instance(bench, prescription(bench, { loadKg: null, repsMin: 8 }));
    const prior = { sets: [set(inst.id, 70, 10, at(0)), set(inst.id, 72.5, 8, at(1))] };
    // The first set went as it did last time, so the second is suggested as it was too.
    const local = [set(inst.id, 70, 8, at(2))];
    expect(prefillFor(inst, local, prior)).toMatchObject({ loadKg: 72.5, reps: 8 });
    // Heavier than last time: the member's own weight goes on.
    const heavier = [set(inst.id, 75, 8, at(2))];
    expect(prefillFor(inst, heavier, prior)).toMatchObject({ loadKg: 75, reps: 8 });
  });

  it('follows last time’s sets when the first was logged as suggested, in the other unit', () => {
    const inst = instance(bench);
    const prior = { sets: [set(inst.id, 45.359237, 8, at(0)), set(inst.id, 49.895161, 8, at(1))] };
    expect(prefillFor(inst, [set(inst.id, 45.36, 8, at(2))], prior).loadKg).toBe(49.895161);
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

describe('exerciseDone, nextToDo and aimText', () => {
  const planned = (name: string, change = {}) =>
    instance(exercise({ name }), prescription(exercise({ name }), { sets: 1, ...change }));
  const first = planned('First');
  const second = planned('Second');
  const extra = instance(exercise({ name: 'Extra' }));
  const did = (id: string) => set(id, 60, 8, '2026-12-10T10:00:00.000Z');

  it('an exercise is done at its planned sets, and unplanned work never is', () => {
    const workout = session([first, extra], [did(first.id), did(extra.id)]);
    expect(exerciseDone(workout, first)).toBe(true);
    expect(exerciseDone(workout, extra)).toBe(false);
    expect(exerciseDone(session([first], []), first)).toBe(false);
  });

  it('leads to the next exercise with work left, then back to one passed over, then nowhere', () => {
    expect(nextToDo(session([first, second], [did(first.id)]), 0)).toEqual({
      index: 1,
      name: 'Second',
    });
    expect(nextToDo(session([first, second], [did(second.id)]), 1)).toEqual({
      index: 0,
      name: 'First',
    });
    expect(nextToDo(session([first, second], [did(first.id), did(second.id)]), 1)).toBeNull();
    expect(nextToDo(session([extra, second], [did(second.id)]), 1)).toBeNull();
    expect(nextToDo(session([first, { ...second, skipped: true }], [did(first.id)]), 0)).toBeNull();
  });

  it('a warm-up comes on top of the plan: it neither finishes an exercise nor shortens what is left', () => {
    const three = planned('Three', { sets: 3 });
    const warmup = { ...did(three.id), type: 'warmup' as const };
    const workout = session([three, second], [warmup, { ...warmup, id: 'w2' }, did(three.id)]);
    expect(exerciseDone(workout, three)).toBe(false);
    expect(resumeIndex(workout)).toBe(0);
    expect(setProgress(workout)).toEqual({ done: 3, total: 6 });
  });

  it('an extra already trained is not offered again, so a finished plan says so', () => {
    const workout = session([first, extra], [did(first.id), did(extra.id)]);
    expect(nextToDo(workout, 0)).toBeNull();
    expect(upNext(workout, 0)).toBeNull();
    expect(nextToDo(session([first, extra], [did(first.id)]), 0)).toMatchObject({ index: 1 });
  });

  it('a rest that runs out leads on from the exercise just finished, not from one picked meanwhile', () => {
    const workout = session([first, second], [did(first.id)]);
    expect(afterRest(workout, 0)).toBe(1);
    expect(afterRest(workout, 1)).toBeNull();
    const two = planned('Two', { sets: 2 });
    expect(afterRest(session([two, second], [did(two.id)]), 0)).toBeNull();
  });

  it('a workout reopens on the substitute of a swapped exercise, and on the superset partner whose turn it is', () => {
    const swapped = { ...planned('Swapped', { sets: 3 }), skipped: true };
    expect(
      resumeIndex(
        session(
          [first, swapped, second],
          [
            did(first.id),
            {
              ...did(swapped.id),
              performedAt: '2026-12-10T10:05:00.000Z',
            },
          ],
        ),
      ),
    ).toBe(2);
    const a = planned('A', { sets: 2 });
    expect(resumeIndex(session([a, second], [did(a.id)]), () => second.id)).toBe(1);
    const warmup = { ...did(a.id), type: 'warmup' as const };
    expect(resumeIndex(session([a, second], [warmup]), () => second.id)).toBe(0);
  });

  it('up next passes over an exercise that is already done', () => {
    const third = planned('Third');
    const workout = session([first, second, third], [did(second.id)]);
    expect(upNext(workout, 0)).toMatchObject({ index: 2, name: 'Third' });
  });

  it('a workout reopens on the exercise of the newest set, or on the one after it once that is done', () => {
    const two = planned('Two', { sets: 2 });
    expect(resumeIndex(session([first, two], [did(two.id)]))).toBe(1);
    expect(resumeIndex(session([two, first], [did(first.id)]))).toBe(0);
    expect(resumeIndex(session([first, second], [did(first.id)]))).toBe(1);
    expect(resumeIndex(session([first], [did(first.id)]))).toBe(0);
    expect(resumeIndex(session([first, second], []))).toBe(0);
    expect(resumeIndex(session([{ ...first, skipped: true }, second], []))).toBe(1);
    const gone = { ...did(second.id), deletedAt: '2026-12-10T10:01:00.000Z' };
    expect(resumeIndex(session([first, second], [gone]))).toBe(0);
    expect(resumeIndex(undefined)).toBe(0);
  });

  it('names what the plan asks for in the exercise’s own measure, and nothing when it leaves it open', () => {
    expect(aimText(planned('A', { repsMin: 8, repsMax: 12 }))).toBe('Aim for 8 to 12 reps');
    expect(aimText(planned('A', { repsMin: 8, repsMax: 8 }))).toBe('Aim for 8 reps');
    expect(aimText(planned('A', { repsMin: 1, repsMax: 1000 }))).toBeNull();
    expect(aimText(extra)).toBeNull();
    const hold = exercise({ type: 'timed', loadBasis: 'none' });
    expect(aimText(instance(hold, prescription(hold, { durationSeconds: 30 })))).toBe(
      'Aim to hold for 30 s',
    );
    expect(aimText(instance(hold, prescription(hold, { durationSeconds: null })))).toBeNull();
    const run = exercise({ type: 'distance', loadBasis: 'none' });
    expect(aimText(instance(run, prescription(run, { distanceMetres: 400 })))).toBe(
      'Aim for 400 m',
    );
  });
});
