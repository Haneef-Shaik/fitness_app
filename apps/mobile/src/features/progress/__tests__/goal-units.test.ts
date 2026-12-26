/** What a member types for a strength goal, as the goal keeps it (docs/25, M10). */
import { numericGoalStatus, type Goal } from '@fitlog/domain';
import { KG_PER_LB, formatWeight } from '@/lib/i18n';
import { goalProgressFor } from '../goal-model';
import { fixedLoadFrom, targetToKg, targetToMetric, typedToKg, typedToMetric } from '../goal-units';
import { body, goal, session, TODAY } from './member-fixtures';

describe('goal units', () => {
  it.each([45, 132.5, 185, 225, 402.5])('reads back %d lb as it was typed', (lb) => {
    expect(formatWeight(typedToKg(lb, 'lb'), 'lb')).toBe(`${lb} lb`);
  });

  it('keeps kilograms and rep counts as typed', () => {
    expect(typedToKg(82.5, 'kg')).toBe(82.5);
    expect(typedToMetric('reps', 12, 'lb')).toBe(12);
    expect(typedToMetric('e1rm', 100, 'lb')).toBeCloseTo(45.359237, 9);
  });

  it('takes a weight that reads the same as a lifted one to be that weight', () => {
    expect(fixedLoadFrom(132.28, 'lb', [62.5, 60])).toBe(60);
    expect(fixedLoadFrom(60, 'kg', [62.5, 60])).toBe(60);
  });

  it('keeps a weight never lifted, and nothing typed as nothing', () => {
    expect(fixedLoadFrom(100, 'lb', [60])).toBeCloseTo(45.359237, 9);
    expect(fixedLoadFrom(null, 'lb', [60])).toBeNull();
  });

  it('never moves a weight typed in kilograms to a logged one near it', () => {
    expect(fixedLoadFrom(60, 'kg', [60.004])).toBe(60);
    expect(fixedLoadFrom(102.06, 'kg', [102.058283])).toBe(102.06);
  });
});

describe('a target typed in pounds is reached by the weight it names', () => {
  /** A load as the logger keeps it, and as a set edited later keeps it. */
  const stored = (lb: number) => [lb * KG_PER_LB, Math.round(lb * KG_PER_LB * 1e6) / 1e6];
  const POUNDS = [100, 132.5, 185, 225, 315, 402.5];
  const lift = (over: Partial<Goal>, reps: number, loadKg: number) => {
    const done = session('2026-12-03', [[reps, loadKg]]);
    const { id, version } = done.instances[0]!.exercise;
    const g = goal({
      type: 'strength',
      exerciseId: id,
      exerciseVersion: version,
      loadBasis: 'total',
      baseline: 20,
      ...over,
    });
    return goalProgressFor(g, { body: [], sessions: [done] }, TODAY);
  };

  it.each(POUNDS)('heaviest weight, %d lb', (lb) => {
    for (const loadKg of stored(lb))
      expect(
        lift({ metric: 'max_load', target: targetToMetric('max_load', lb, 'lb') }, 5, loadKg),
      ).toMatchObject({ reached: true, progress: 1 });
  });

  // 225 lb for 10 is an estimated max of 300 lb, 315 lb for 10 is 420 lb and 100 lb for 30 is 200 lb.
  it.each([
    [225, 10, 300],
    [315, 10, 420],
    [100, 30, 200],
  ])('estimated max, %d lb for %d', (lb, reps, max) => {
    for (const loadKg of stored(lb))
      expect(
        lift({ metric: 'e1rm', target: targetToMetric('e1rm', max, 'lb') }, reps, loadKg),
      ).toMatchObject({ reached: true });
  });

  it.each(POUNDS)('reps at %d lb', (lb) => {
    for (const loadKg of stored(lb))
      expect(
        lift(
          {
            metric: 'reps',
            baseline: 5,
            target: targetToMetric('reps', 8, 'lb'),
            fixedLoadKg: fixedLoadFrom(lb, 'lb', [loadKg]),
          },
          8,
          loadKg,
        ),
      ).toMatchObject({ reached: true });
  });

  it.each(POUNDS)('weight loss and gain to %d lb', (lb) => {
    for (const value of stored(lb)) {
      const current = { localDate: TODAY, value, entryId: 'a', measuredAt: `${TODAY}T02:00:00Z` };
      for (const [type, baseline, lenient] of [
        ['loss', 400, 'up'],
        ['gain', 20, 'down'],
      ] as const) {
        const g = goal({ type, baseline, target: targetToKg(lb, 'lb', lenient) });
        expect(numericGoalStatus({ ...g, type }, current)).toMatchObject({ reached: true });
      }
    }
  });

  it.each(POUNDS)('a range that starts and ends at %d lb', (lb) => {
    for (const kg of stored(lb)) {
      const g = goal({
        type: 'maintenance',
        rangeMin: targetToKg(lb, 'lb', 'down'),
        rangeMax: targetToKg(lb, 'lb', 'up'),
      });
      const records = { body: [body(TODAY, kg)], sessions: [] };
      expect(goalProgressFor(g, records, TODAY)).toMatchObject({ state: 'in_range' });
    }
  });

  it('is not reached by half a pound less, and still reads as typed', () => {
    const target = targetToMetric('max_load', 225, 'lb');
    expect(lift({ metric: 'max_load', target }, 5, 224.5 * KG_PER_LB)).toMatchObject({
      reached: false,
    });
    expect(formatWeight(target, 'lb')).toBe('225 lb');
  });

  it('stays exactly as typed in kilograms', () => {
    expect(targetToKg(82.12345678, 'kg', 'down')).toBe(82.12345678);
    expect(targetToKg(82.12345678, 'kg', 'up')).toBe(82.12345678);
    expect(targetToMetric('e1rm', 100, 'kg')).toBe(100);
  });
});
