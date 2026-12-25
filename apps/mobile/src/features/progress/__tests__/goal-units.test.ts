/** What a member types for a strength goal, as the goal keeps it (docs/25, M10). */
import { formatWeight } from '@/lib/i18n';
import { fixedLoadFrom, typedToKg, typedToMetric } from '../goal-units';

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
});
