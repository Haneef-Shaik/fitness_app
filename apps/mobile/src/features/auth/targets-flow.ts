import {
  QUALIFIED_REVIEWS,
  TARGET_ESTIMATE_RULE,
  estimateTarget,
  hasQualifiedReview,
  targetStatesAnything,
  type GoalAdjustment,
  type ActivityLevel,
  type QualifiedReview,
  type Operation,
  type SetupAnswers,
  type TdeeEstimate,
} from '@fitlog/domain';
import { targetDraft, targetSaveOperation } from '@/features/food/food-commands';

// A-08 target review (SC-5, PRD 9.3, DEC-14). Manual targets always work. A labelled estimate is offered only when two
// things hold: the build sets EXPO_PUBLIC_TARGET_ESTIMATES=1, and a qualified review of the current estimate rule is on
// record (packages/domain/src/suggestions.ts). Neither alone is enough, and a screen never decides it.
export function estimatesAllowed(
  flag: string | undefined,
  reviews: readonly QualifiedReview[] = QUALIFIED_REVIEWS,
): boolean {
  return flag === '1' && hasQualifiedReview('target_estimate', TARGET_ESTIMATE_RULE, reviews);
}
export const TARGET_ESTIMATES_ENABLED = estimatesAllowed(process.env.EXPO_PUBLIC_TARGET_ESTIMATES);

type SetupGoal = NonNullable<SetupAnswers['goal']>['goal'];
type SetupActivity = NonNullable<NonNullable<SetupAnswers['body']>['activity']>;
export type EquationConstant = 5 | -161;

export interface TargetInputs {
  /** The member's own pick of the equation constant; never inferred from identity (PRD 9.3). */
  readonly constant: EquationConstant | null;
  readonly weightKg: number | null;
  readonly heightCm: number | null;
  readonly ageYears: number | null;
  readonly activity: SetupActivity | null;
  readonly goal: SetupGoal | null;
}
export type MissingInput = 'constant' | 'weight' | 'height' | 'age' | 'activity';

/**
 * The setup step has three activity answers and the formula has five factors. The mapping below is a placeholder that
 * the DEC-14 review must confirm or replace (it is why the body step needs the five levels, see the handoff).
 */
const ACTIVITY_LEVEL: Readonly<Record<SetupActivity, ActivityLevel>> = {
  low: 'sedentary',
  moderate: 'moderate',
  high: 'active',
};
const GOAL_ADJUSTMENT: Readonly<Record<SetupGoal, GoalAdjustment>> = {
  fat_loss: 'loss',
  muscle: 'gain',
  strength: 'maintenance',
  fitness: 'maintenance',
  consistency: 'maintenance',
};

export type TargetOffer =
  /** The flag is off: type your own numbers. */
  | { readonly kind: 'manual' }
  /** The flag is on but an input is missing: type your own numbers, or add what is named. */
  | { readonly kind: 'needs_input'; readonly missing: readonly MissingInput[] }
  /** The flag is on and the inputs give no usable figure. */
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'estimate'; readonly estimate: TdeeEstimate };

export function targetOffer(
  inputs: TargetInputs,
  enabled: boolean = TARGET_ESTIMATES_ENABLED,
): TargetOffer {
  if (!enabled) return { kind: 'manual' };
  const missing: MissingInput[] = [];
  if (inputs.constant === null) missing.push('constant');
  if (inputs.weightKg === null) missing.push('weight');
  if (inputs.heightCm === null) missing.push('height');
  if (inputs.ageYears === null) missing.push('age');
  if (inputs.activity === null) missing.push('activity');
  if (missing.length) return { kind: 'needs_input', missing };
  const estimate = estimateTarget({
    constant: inputs.constant,
    weightKg: inputs.weightKg,
    heightCm: inputs.heightCm,
    ageYears: inputs.ageYears,
    activity: ACTIVITY_LEVEL[inputs.activity as SetupActivity],
    goal: inputs.goal ? GOAL_ADJUSTMENT[inputs.goal] : 'maintenance',
    adjustment: null,
  });
  return estimate ? { kind: 'estimate', estimate } : { kind: 'unavailable' };
}

export interface TargetValues {
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fibre: string;
}

export const blankTargetValues = (): TargetValues => ({
  kcal: '',
  protein: '',
  carbs: '',
  fat: '',
  fibre: '',
});

/** The form fields an estimate fills in. They stay editable, and fibre has no automatic target (PRD 9.3). */
export function targetValuesFromEstimate(estimate: TdeeEstimate): TargetValues {
  return {
    kcal: String(estimate.kcal),
    protein: String(estimate.protein),
    carbs: String(estimate.carbs),
    fat: String(estimate.fat),
    fibre: '',
  };
}

/** A saved target is labelled an estimate only while its calories are still the estimate's. */
export function targetMethodFor(
  values: TargetValues,
  estimate: TdeeEstimate | null,
): 'manual' | 'estimate' {
  return estimate !== null && values.kcal.trim() === String(estimate.kcal) ? 'estimate' : 'manual';
}

/** The target.save command for the typed (or estimate-filled) values. Throws when nothing is stated or a value is invalid. */
export function targetOperationFor(
  ownerId: string,
  ids: { readonly id: string; readonly operation: string },
  effectiveDate: string,
  values: TargetValues,
  method: 'manual' | 'estimate',
): Operation {
  const draft = targetDraft(ids.id, effectiveDate, values, method);
  if (
    !targetStatesAnything({
      kcal: draft.kcal,
      protein: draft.protein,
      carbs: draft.carbs,
      fat: draft.fat,
      fibre: draft.fibre,
    })
  )
    throw new Error('A target needs at least one value');
  return targetSaveOperation(ownerId, ids.operation, draft, { replace: false });
}

export const manualTargetOperation = (
  ownerId: string,
  ids: { readonly id: string; readonly operation: string },
  effectiveDate: string,
  values: TargetValues,
): Operation => targetOperationFor(ownerId, ids, effectiveDate, values, 'manual');
