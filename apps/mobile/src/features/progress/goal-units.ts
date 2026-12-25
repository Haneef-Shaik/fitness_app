import { KG_PER_LB, formatWeight } from '@/lib/i18n';
import type { StrengthMetric } from './goal-model';

// Goals are kept in kilograms (reps as they are). A member who uses pounds types and reads pounds, so every figure they enter
// passes through here on its way to the goal.

export type WeightUnit = 'kg' | 'lb';

export const typedToKg = (value: number, unit: WeightUnit): number =>
  unit === 'lb' ? value * KG_PER_LB : value;

/** A strength figure as typed, in what the goal keeps: kilograms for a weight, a count for reps. */
export const typedToMetric = (metric: StrengthMetric, value: number, unit: WeightUnit): number =>
  metric === 'reps' ? value : typedToKg(value, unit);

/**
 * The weight a reps goal counts at. Only sets at exactly that weight count, so a typed weight that reads the same as one the
 * member has lifted is that weight: 132.28 lb is the 60 kg they logged before they changed to pounds.
 */
export function fixedLoadFrom(
  typed: number | null,
  unit: WeightUnit,
  lifted: readonly number[],
): number | null {
  if (typed === null) return null;
  const kg = typedToKg(typed, unit);
  const shown = formatWeight(kg, unit);
  return (
    lifted.find((load) => load === kg) ??
    lifted.find((load) => formatWeight(load, unit) === shown) ??
    kg
  );
}
