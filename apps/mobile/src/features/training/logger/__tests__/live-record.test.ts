/**
 * SC-1, "rewards appear only for real events" (PRD 8.2): a live record is computed from the member's
 * own completed history plus the earlier sets of this workout. Warm-ups, equal loads and assisted work
 * never celebrate; the first performance is a quiet "First record"; a live record is provisional.
 */
import { trainingRecords } from '@fitlog/domain';
import { completedRecords, liveRecord, sessionsWithExercise } from '../live-record';
import { exercise, instance, session, set } from './logger-fixtures';

const bench = exercise();
const at = (minute: number) => `2026-12-10T10:${String(minute).padStart(2, '0')}:00.000Z`;

function history(loadKg: number, reps: number) {
  const inst = instance(bench);
  return session([inst], [set(inst.id, loadKg, reps, '2026-12-01T10:05:00.000Z')]);
}

function live(sets: { loadKg: number | null; reps: number; type?: 'warmup' | 'working' }[]) {
  const inst = instance(bench);
  const performed = sets.map((s, i) =>
    set(inst.id, s.loadKg, s.reps, at(i + 1), { type: s.type ?? 'working' }),
  );
  const workout = session([inst], performed, {
    status: 'in_progress',
    endedAt: null,
    startedAt: at(0),
    syncState: 'pending',
  });
  return { workout, last: performed.at(-1)!.id };
}

describe('liveRecord', () => {
  it('celebrates a heavier load than any completed set, with the earlier best as Before', () => {
    const { workout, last } = live([{ loadKg: 80, reps: 8 }]);
    const record = liveRecord([history(77.5, 8)], workout, last);
    expect(record).toMatchObject({
      kind: 'maxLoad',
      celebrate: true,
      provisional: true,
      loadKg: 80,
      reps: 8,
      before: { loadKg: 77.5, reps: 8 },
    });
    expect(record?.e1rmKg).toBeCloseTo(101.333, 3);
    // 80 × (1 + 8/30) − 77.5 × (1 + 8/30)
    expect(record?.e1rmDeltaKg).toBeCloseTo(101.3333 - 98.1667, 3);
  });

  it('a heavier load with fewer reps never shows a negative e1RM gain, and its bars compare loads', () => {
    const { workout, last } = live([{ loadKg: 102.5, reps: 3 }]);
    const record = liveRecord([history(100, 10)], workout, last);
    expect(record).toMatchObject({ kind: 'maxLoad', celebrate: true, e1rmDeltaKg: null });
    expect(record?.beforeShare).toBeCloseTo(100 / 102.5, 6);
  });

  it('an e1RM record compares e1RMs in its bars', () => {
    const { workout, last } = live([{ loadKg: 75, reps: 12 }]);
    const record = liveRecord([history(80, 5)], workout, last);
    expect(record?.beforeShare).toBeCloseTo((80 * (1 + 5 / 30)) / (75 * (1 + 12 / 30)), 6);
  });

  it('celebrates a better e1RM at a lower load', () => {
    const { workout, last } = live([{ loadKg: 75, reps: 12 }]);
    const record = liveRecord([history(80, 5)], workout, last);
    expect(record).toMatchObject({
      kind: 'e1rm',
      celebrate: true,
      before: { loadKg: 80, reps: 5 },
    });
  });

  it('gives nothing for an equal load and equal e1RM: equality is not a new record', () => {
    const { workout, last } = live([{ loadKg: 80, reps: 8 }]);
    expect(liveRecord([history(80, 8)], workout, last)).toBeNull();
  });

  it('a warm-up as the first performance earns no First record', () => {
    const { workout, last } = live([{ loadKg: 40, reps: 10, type: 'warmup' }]);
    expect(liveRecord([], workout, last)).toBeNull();
  });

  it('a warm-up with more reps at a known load earns no rep record', () => {
    const { workout, last } = live([{ loadKg: 80, reps: 12, type: 'warmup' }]);
    expect(liveRecord([history(80, 8)], workout, last)).toBeNull();
  });

  it('gives nothing for a warm-up, however heavy', () => {
    const { workout, last } = live([{ loadKg: 200, reps: 1, type: 'warmup' }]);
    expect(liveRecord([history(80, 8)], workout, last)).toBeNull();
  });

  it('counts the earlier sets of this workout, so a repeat of a new best is not a second record', () => {
    const { workout, last } = live([
      { loadKg: 85, reps: 5 },
      { loadKg: 85, reps: 5 },
    ]);
    expect(liveRecord([history(80, 8)], workout, last)).toBeNull();
    const first = workout.sets[0]!.id;
    expect(liveRecord([history(80, 8)], workout, first)).toMatchObject({ kind: 'maxLoad' });
  });

  it('marks the first performance of an exercise as a quiet First record, with no celebration', () => {
    const { workout, last } = live([{ loadKg: 60, reps: 10 }]);
    expect(liveRecord([], workout, last)).toMatchObject({
      kind: 'first',
      celebrate: false,
      before: null,
    });
  });

  it('gives a quiet rep record for more reps at the same load', () => {
    const { workout, last } = live([{ loadKg: 60, reps: 12 }]);
    const record = liveRecord([history(100, 3), history(60, 10)], workout, last);
    expect(record).toMatchObject({ kind: 'reps', celebrate: false, before: { reps: 10 } });
  });

  it('ignores a discarded or deleted workout as history', () => {
    const { workout, last } = live([{ loadKg: 80, reps: 8 }]);
    const deleted = { ...history(100, 8), deletedAt: '2026-12-02T00:00:00.000Z' };
    const discarded = { ...history(100, 8), status: 'discarded' as const };
    expect(liveRecord([deleted, discarded, history(70, 8)], workout, last)).toMatchObject({
      kind: 'maxLoad',
      before: { loadKg: 70 },
    });
  });

  it('never celebrates assisted work or a missing set', () => {
    const assisted = exercise({
      id: '00000000-0000-4000-8000-00000000e002',
      loadBasis: 'assistance',
      type: 'bodyweight',
    });
    const inst = instance(assisted);
    const performed = set(inst.id, 30, 8, at(1));
    const workout = session([inst], [performed], { status: 'in_progress', endedAt: null });
    expect(liveRecord([], workout, performed.id)).toBeNull();
    expect(liveRecord([], workout, 'not-a-set')).toBeNull();
  });

  it('is no longer provisional once the workout is completed', () => {
    const { workout, last } = live([{ loadKg: 80, reps: 8 }]);
    const done = { ...workout, status: 'completed' as const, endedAt: at(30) };
    expect(liveRecord([history(77.5, 8)], done, last)).toMatchObject({ provisional: false });
  });
});

describe('completedRecords', () => {
  it('lists the exercises whose load, e1RM or volume record this workout holds', () => {
    const { workout } = live([{ loadKg: 80, reps: 8 }]);
    const done = { ...workout, status: 'completed' as const, endedAt: at(30) };
    expect(completedRecords([history(77.5, 8), done], done)).toEqual(['Bench press']);
    expect(completedRecords([history(100, 10), done], done)).toEqual([]);
  });

  it('holds nothing for a workout that is not completed', () => {
    const { workout } = live([{ loadKg: 80, reps: 8 }]);
    expect(completedRecords([workout], workout)).toEqual([]);
  });
});

describe('the history a live record or the pace reads (SC-1.perf)', () => {
  const squat = exercise({ id: '00000000-0000-4000-8000-00000000e002', name: 'Squat' });
  const benchV2 = exercise({ version: 2 });
  const other = () => {
    const inst = instance(squat);
    return session([inst], [set(inst.id, 140, 5, '2026-12-02T10:05:00.000Z')]);
  };

  it('keeps only the sessions that did this exercise version', () => {
    const mine = history(80, 5);
    const newer = session([instance(benchV2)], []);
    expect(sessionsWithExercise([mine, other(), newer], bench)).toEqual([mine]);
  });

  it('gives the exercise the same records as the whole history does (so the unrelated sessions need not be scanned)', () => {
    const mixed = [history(80, 5), other(), other(), history(60, 12)];
    const records = (list: ReturnType<typeof history>[]) =>
      trainingRecords(list).find((r) => r.exerciseId === bench.id && r.exerciseVersion === 1);
    expect(records(sessionsWithExercise(mixed, bench))).toEqual(records(mixed));
  });

  it('a live record never reads the sets of a session that did another exercise', () => {
    const { workout, last } = live([{ loadKg: 80, reps: 8 }]);
    const unrelated = other();
    Object.defineProperty(unrelated, 'sets', {
      get() {
        throw new Error('scanned a session of another exercise');
      },
    });
    expect(liveRecord([history(77.5, 8), unrelated], workout, last)).toMatchObject({
      kind: 'maxLoad',
    });
  });

  it('the records a finished workout holds are the same without scanning sessions of other exercises', () => {
    const inst = instance(bench);
    const done = session([inst], [set(inst.id, 90, 5, '2026-12-10T10:05:00.000Z')], {
      status: 'completed',
    });
    const unrelated = other();
    Object.defineProperty(unrelated, 'sets', {
      get() {
        throw new Error('scanned a session of another exercise');
      },
    });
    expect(completedRecords([history(80, 5), unrelated], done)).toEqual([bench.name]);
  });
});
