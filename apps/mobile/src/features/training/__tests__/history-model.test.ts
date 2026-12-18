import {
  compareSessions,
  completedSessions,
  emptyFilter,
  filterOptions,
  filterSessions,
  isFiltered,
  monthGrid,
  repeatPlan,
  shiftMonth,
} from '../history/history-model';
import { exercise, session } from '@/features/progress/__tests__/member-fixtures';

const squat = exercise({
  id: '20000000-0000-4000-8000-000000000002',
  name: 'Squat',
  primaryMuscles: ['Quads'],
  secondaryMuscles: ['Glutes'],
});
const bench = exercise();

describe('completedSessions', () => {
  it('keeps completed, undeleted sessions, newest first, with the greater id first on identical starts', () => {
    const a = session('2026-12-01', [[8, 60]]);
    const b = session('2026-12-03', [[8, 60]]);
    const c = { ...session('2026-12-02', [[8, 60]]), deletedAt: '2026-12-04T00:00:00Z' };
    const d = { ...session('2026-12-02', [[8, 60]]), status: 'in_progress' as const };
    const e = { ...session('2026-12-02', [[8, 60]]), status: 'discarded' as const };
    expect(completedSessions([a, c, d, e, b]).map((s) => s.id)).toEqual([b.id, a.id]);
    const tie1 = {
      ...session('2026-12-05', [[5, 50]]),
      id: '00000000-0000-4000-8000-0000000000a1',
    };
    const tie2 = {
      ...session('2026-12-05', [[5, 50]]),
      id: '00000000-0000-4000-8000-0000000000a2',
    };
    expect(completedSessions([tie1, tie2]).map((s) => s.id)).toEqual([tie2.id, tie1.id]);
  });
});

describe('filterSessions (PRD 8.1: OR within a filter, AND across, inclusive dates)', () => {
  const chest = session('2026-12-01', [[8, 60]], { exercise: bench, dayId: 'day-a' as never });
  const legs = session('2026-12-03', [[5, 100]], { exercise: squat, dayId: 'day-b' as never });
  const all = completedSessions([chest, legs]);
  it('has no filter by default', () => {
    expect(isFiltered(emptyFilter)).toBe(false);
    expect(filterSessions(all, emptyFilter)).toHaveLength(2);
  });
  it('includes both ends of the date range', () => {
    expect(filterSessions(all, { ...emptyFilter, from: '2026-12-01', to: '2026-12-01' })).toEqual([
      chest,
    ]);
    expect(filterSessions(all, { ...emptyFilter, from: '2026-12-02', to: '2026-12-03' })).toEqual([
      legs,
    ]);
  });
  it('ORs within exercises and ANDs across filters', () => {
    const both = { ...emptyFilter, exerciseIds: [bench.id, squat.id] };
    expect(filterSessions(all, both)).toHaveLength(2);
    expect(filterSessions(all, { ...both, to: '2026-12-02' })).toEqual([chest]);
  });
  it('matches the snapshotted primary muscle, and the secondary only when asked', () => {
    expect(filterSessions(all, { ...emptyFilter, muscles: ['Glutes'] })).toEqual([]);
    expect(
      filterSessions(all, { ...emptyFilter, muscles: ['Glutes'], includeSecondary: true }),
    ).toEqual([legs]);
    expect(filterSessions(all, { ...emptyFilter, muscles: ['chest'] })).toEqual([chest]);
  });
  it('filters by plan day', () => {
    expect(filterSessions(all, { ...emptyFilter, dayIds: ['day-b'] })).toEqual([legs]);
  });
  it('lists the options the sessions offer', () => {
    const options = filterOptions(all);
    expect(options.exercises.map((e) => e.name)).toEqual(['Bench press', 'Squat']);
    expect(options.muscles).toEqual(['Chest', 'Quads', 'Triceps']);
  });
});

describe('monthGrid', () => {
  it('lays a month out in Monday-first weeks and counts sessions per local day', () => {
    const grid = monthGrid(
      completedSessions([
        session('2026-12-01', [[8, 60]]),
        session('2026-12-01', [[8, 60]]),
        session('2026-12-31', [[8, 60]]),
      ]),
      '2026-12',
    );
    expect(grid.every((week) => week.length === 7)).toBe(true);
    const cells = grid.flat();
    expect(cells[0]).toMatchObject({ date: '2026-11-30', inMonth: false });
    expect(cells.find((c) => c.date === '2026-12-01')).toMatchObject({
      inMonth: true,
      sessions: 2,
    });
    expect(cells.find((c) => c.date === '2026-12-31')?.sessions).toBe(1);
    expect(cells.at(-1)).toMatchObject({ date: '2027-01-03', inMonth: false });
  });
  it('moves between months across a year', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
});

describe('compareSessions (PRD 8.1)', () => {
  const before = session(
    '2026-12-01',
    [
      [8, 60],
      [8, 60],
    ],
    { exercise: bench },
  );
  const after = session(
    '2026-12-08',
    [
      [8, 62.5],
      [6, 62.5],
      [4, 62.5],
    ],
    { exercise: bench },
  );
  it('aligns the same exercise and shows per-set deltas and the volume change', () => {
    const result = compareSessions(before, after);
    const row = result.exercises[0]!;
    expect(row.status).toBe('both');
    expect(row.sets.map((s) => [s.repsDelta, s.loadDelta])).toEqual([
      [0, 2.5],
      [-2, 2.5],
      [null, null],
    ]);
    expect(row.sets[2]!.before).toBeNull();
    expect(result.volumeBefore).toBe(960);
    expect(result.volumeAfter).toBe(62.5 * 18);
    expect(result.volumeDelta).toBe(62.5 * 18 - 960);
  });
  it('lists unmatched exercises on either side', () => {
    const legs = session('2026-12-08', [[5, 100]], { exercise: squat });
    const rows = compareSessions(before, legs).exercises;
    expect(rows.map((r) => r.status).sort()).toEqual(['only-after', 'only-before']);
  });
  it('makes no percentage when the earlier volume is zero, and compares no loads across load bases', () => {
    const none = session('2026-12-01', [[8, 0]], { exercise: bench });
    expect(compareSessions(none, after).volumePercent).toBeNull();
    const perHand = session('2026-12-08', [[8, 30]], {
      exercise: { ...bench, loadBasis: 'per_hand', multiplier: 2 },
    });
    const row = compareSessions(before, perHand).exercises.find((r) => r.status === 'both');
    expect(row).toBeUndefined();
  });
  it('pairs a repeated exercise by order of appearance', () => {
    const first = session('2026-12-01', [[8, 60]], { exercise: bench });
    const twice = {
      ...first,
      instances: [...first.instances, { ...first.instances[0]!, id: 'second-instance' }],
      sets: [
        ...first.sets,
        { ...first.sets[0]!, id: 's2', mutationId: 'm2', instanceId: 'second-instance', reps: 10 },
      ],
    };
    const rows = compareSessions(twice, twice).exercises;
    expect(rows.map((r) => r.occurrence)).toEqual([1, 2]);
    expect(rows[1]!.sets[0]!.before?.reps).toBe(10);
  });
});

describe('repeatPlan (a previous session copied as pending prescriptions)', () => {
  it('shows each set with its source session date and the load and rep deltas against the one before', () => {
    const previous = session(
      '2026-12-01',
      [
        [8, 60, 'warmup'],
        [8, 60],
        [6, 62.5],
      ],
      { exercise: bench },
    );
    const plan = repeatPlan(previous);
    expect(plan.exercises).toHaveLength(1);
    const e = plan.exercises[0]!;
    expect(e.sets.map((s) => [s.reps, s.loadKg, s.source.localDate, s.source.setNumber])).toEqual([
      [8, 60, '2026-12-01', 1],
      [8, 60, '2026-12-01', 2],
      [6, 62.5, '2026-12-01', 3],
    ]);
    expect(e.sets.map((s) => s.deltaLoadKg)).toEqual([null, 0, 2.5]);
    expect(e.prescription).toMatchObject({ sets: 2, repsMin: 6, repsMax: 8, loadKg: 62.5 });
  });
  it('leaves out deleted sets and skipped exercises, and invents nothing for a set with no load', () => {
    const previous = session(
      '2026-12-01',
      [
        [8, null],
        [10, 40],
      ],
      { exercise: bench },
    );
    const deleted = {
      ...previous,
      sets: [{ ...previous.sets[0]!, deletedAt: '2026-12-02T00:00:00Z' }, previous.sets[1]!],
    };
    const e = repeatPlan(deleted).exercises[0]!;
    expect(e.sets).toHaveLength(1);
    const skipped = { ...previous, instances: [{ ...previous.instances[0]!, skipped: true }] };
    expect(repeatPlan(skipped).exercises).toHaveLength(0);
    const unloaded = repeatPlan(previous).exercises[0]!;
    expect(unloaded.sets[0]!.loadKg).toBeNull();
    expect(unloaded.sets[1]!.deltaLoadKg).toBeNull();
  });
});
