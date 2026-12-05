import { z } from 'zod';
import type { MaybeNutrients } from './food.ts';

// MB-5 targets (PRD 9.3). A target is a labelled manual entry or a labelled estimate the member reviews before Save.
// The estimate is Mifflin-St Jeor with a constant the member chooses (+5 or -161): it is never inferred from identity.
// These defaults are not a diet prescription and await suitability review (DEC-14); the server stores whatever the member
// confirms, so nothing here is authority for a stored value.

export const SEX_CONSTANTS = [5, -161] as const;
export const ACTIVITY_FACTORS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  veryActive: 1.9,
} as const;
export type ActivityLevel = keyof typeof ACTIVITY_FACTORS;
/** Default goal adjustments; editable. */
export const GOAL_ADJUSTMENTS = { maintenance: 0, loss: -0.1, gain: 0.1 } as const;
export type GoalAdjustment = keyof typeof GOAL_ADJUSTMENTS;
/** Suggested macro allocation by calories (protein / fat / carbs), converted at 4 / 9 / 4 kcal per gram. */
export const MACRO_SHARES = { protein: 0.25, fat: 0.25, carbs: 0.5 } as const;

export const tdeeInputSchema = z.strictObject({
  constant: z.union([z.literal(5), z.literal(-161)]),
  weightKg: z.number().finite().positive().max(500),
  heightCm: z.number().finite().positive().max(300),
  ageYears: z.number().int().min(18).max(120),
  activity: z.enum(['sedentary', 'light', 'moderate', 'active', 'veryActive']),
  goal: z.enum(['maintenance', 'loss', 'gain']),
  /** Overrides the default adjustment for the goal; a fraction such as -0.15. */
  adjustment: z.number().finite().min(-0.5).max(0.5).nullable(),
});
export type TdeeInput = z.infer<typeof tdeeInputSchema>;

export interface TdeeEstimate {
  bmr: number;
  tdee: number;
  adjustment: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** `10 x kg + 6.25 x cm - 5 x age + constant`. */
export function mifflinStJeor(
  input: Pick<TdeeInput, 'constant' | 'weightKg' | 'heightCm' | 'ageYears'>,
): number {
  return 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.ageYears + input.constant;
}

/** An estimate, or null when an input is missing or invalid, which sends the member to manual entry. */
export function estimateTarget(raw: unknown): TdeeEstimate | null {
  const parsed = tdeeInputSchema.safeParse(raw);
  if (!parsed.success) return null;
  const input = parsed.data;
  const bmr = mifflinStJeor(input);
  const tdee = bmr * ACTIVITY_FACTORS[input.activity];
  const adjustment = input.adjustment ?? GOAL_ADJUSTMENTS[input.goal];
  const kcal = Math.round(tdee * (1 + adjustment));
  if (!(kcal > 0)) return null;
  return {
    bmr,
    tdee,
    adjustment,
    kcal,
    protein: Math.round((kcal * MACRO_SHARES.protein) / 4),
    carbs: Math.round((kcal * MACRO_SHARES.carbs) / 4),
    fat: Math.round((kcal * MACRO_SHARES.fat) / 9),
  };
}

/** A manual target is valid when kcal is positive (or blank) and every macro is non-negative; at least one value is stated. */
export function targetStatesAnything(target: MaybeNutrients): boolean {
  return Object.values(target).some((value) => value !== null);
}
