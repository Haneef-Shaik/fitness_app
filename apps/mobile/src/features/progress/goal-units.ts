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

/** An edited set keeps its load to this many parts of a kilogram, and a new one keeps the exact product. */
const PARTS_PER_KG = 1e6;
/** An estimated max is up to twice its load, and so is what rounding the load took from it: one part more. */
const E1RM_SLACK_PARTS = 1;

const lowered = (kg: number, slack = 0) =>
  Math.min(kg, (Math.floor(kg * PARTS_PER_KG) - slack) / PARTS_PER_KG);
const raised = (kg: number) => Math.max(kg, Math.ceil(kg * PARTS_PER_KG) / PARTS_PER_KG);

/**
 * A target weight, or one end of a range, as typed. Pounds are rounded towards the member, `down` for a weight to get up to
 * and `up` for one to get down to, so the very weight they typed reaches it however the record was rounded.
 */
export function targetToKg(value: number, unit: WeightUnit, lenient: 'down' | 'up'): number {
  if (unit === 'kg') return value;
  const kg = typedToKg(value, unit);
  return lenient === 'down' ? lowered(kg) : raised(kg);
}

/** A strength goal's target as typed: a weight to get up to, or a count of reps, which stays as it is. */
export function targetToMetric(metric: StrengthMetric, value: number, unit: WeightUnit): number {
  if (metric === 'reps' || unit === 'kg') return value;
  return lowered(typedToKg(value, unit), metric === 'e1rm' ? E1RM_SLACK_PARTS : 0);
}

/**
 * The weight a reps goal counts at. Only sets at exactly that weight count, so a typed weight that reads the same as one the
 * member has lifted is that weight: 132.28 lb is the 60 kg they logged before they changed to pounds. Kilograms are what
 * is stored, so a weight typed in them is never moved.
 */
export function fixedLoadFrom(
  typed: number | null,
  unit: WeightUnit,
  lifted: readonly number[],
): number | null {
  if (typed === null || unit === 'kg') return typed;
  const kg = typedToKg(typed, unit);
  const shown = formatWeight(kg, unit);
  return (
    lifted.find((load) => load === kg) ??
    lifted.find((load) => formatWeight(load, unit) === shown) ??
    kg
  );
}
