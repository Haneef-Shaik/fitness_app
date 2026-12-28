/** Progress (H1): each lift's record and how its latest day compares with its first in the last 90 days. */
import { liftProgress } from '../lift-progress';
import { bodyChangeOver, bodyChangeText, liftChangeText } from '../change-text';
import { body, exercise, session, TODAY } from './member-fixtures';

const units = { weightUnit: 'kg', lengthUnit: 'cm' } as const;

describe('liftProgress', () => {
  it('compares the first and the latest day by estimated max, and keeps the record apart', () => {
    const [bench] = liftProgress(
      [
        session('2026-10-17', [
          [8, 60],
          [8, 70],
        ]),
        session('2026-11-20', [[8, 90]]),
        session(TODAY, [[8, 80]]),
      ],
      TODAY,
    );
    expect(bench).toMatchObject({ name: 'Bench press', metric: 'e1rm', days: 3 });
    expect(bench!.best).toBeCloseTo(114, 5);
    expect(bench!.change!.first).toEqual({ date: '2026-10-17', value: expect.closeTo(88.667, 2) });
    expect(bench!.change!.last).toEqual({ date: TODAY, value: expect.closeTo(101.333, 2) });
  });

  it('says a lift went down when it did', () => {
    const [bench] = liftProgress(
      [session('2026-11-20', [[1, 90]]), session(TODAY, [[1, 80]])],
      TODAY,
    );
    expect(liftChangeText(bench!.change!, 'kg', TODAY)).toBe('Down 10.3 kg since 20 Nov');
    expect(liftChangeText(bench!.change!, 'lb', TODAY)).toBe('Down 22.8 lb since 20 Nov');
  });

  it('has nothing to compare after one day, even with several sets and a warm-up', () => {
    const [bench] = liftProgress(
      [
        session(TODAY, [
          [8, 80],
          [8, 70],
          [10, 40, 'warmup'],
        ]),
      ],
      TODAY,
    );
    expect(bench).toMatchObject({ days: 1, change: null });
  });

  it('leaves out days before the period, and keeps the older record', () => {
    const [bench] = liftProgress(
      [session('2026-06-01', [[1, 120]]), session(TODAY, [[1, 80]])],
      TODAY,
    );
    expect(bench).toMatchObject({ best: expect.closeTo(124, 5), days: 1, change: null });
  });

  it('uses the load at both ends when no set has an estimate', () => {
    const [bench] = liftProgress(
      [session('2026-11-20', [[40, 20]]), session(TODAY, [[40, 25]])],
      TODAY,
    );
    expect(bench).toMatchObject({ metric: 'load', best: 25 });
    expect(liftChangeText(bench!.change!, 'kg', TODAY)).toBe('Up 5 kg since 20 Nov');
  });

  it('follows the load once the sets of the period are too long for an estimate', () => {
    const [bench] = liftProgress(
      [
        session('2025-12-01', [[5, 90]]),
        session('2026-11-20', [[40, 20]]),
        session(TODAY, [[40, 25]]),
      ],
      TODAY,
    );
    expect(bench).toMatchObject({ metric: 'load', best: 90, days: 2 });
  });

  it('puts the lifts trained on most days first and leaves out a lift with no load', () => {
    const row = exercise({ id: '20000000-0000-4000-8000-000000000002', name: 'Row' });
    const plank = exercise({ id: '20000000-0000-4000-8000-000000000003', name: 'Push-up' });
    const lifts = liftProgress(
      [
        session('2026-12-01', [[8, 50]], { exercise: row }),
        session('2026-12-03', [[8, 50]], { exercise: row }),
        session(TODAY, [[8, 80]]),
        session(TODAY, [[8, 0]], { exercise: plank }),
      ],
      TODAY,
    );
    expect(lifts.map((l) => l.name)).toEqual(['Row', 'Bench press']);
    expect(liftChangeText(lifts[0]!.change!, 'kg', TODAY)).toBe('Same as on 1 Dec');
  });
});

describe('change in body weight', () => {
  it('takes the first and latest measured day of the period, in the member’s unit', () => {
    const entries = [body('2026-10-01', 90), body('2026-11-10', 80), body(TODAY, 78.8)];
    const change = bodyChangeOver(entries, 'weight', TODAY, 30)!;
    expect(change.first).toEqual({ date: '2026-11-10', value: 80 });
    expect(bodyChangeText('weight', change, units, TODAY)).toBe('Down 1.2 kg since 10 Nov');
    expect(bodyChangeText('weight', change, { ...units, weightUnit: 'lb' }, TODAY)).toBe(
      'Down 2.65 lb since 10 Nov',
    );
  });

  it('has no change after one weigh-in', () => {
    expect(bodyChangeOver([body(TODAY, 78)], 'weight', TODAY, 30)).toBeNull();
  });
});
