import {
  proposeProgression,
  type ProgressionKind,
  type ProgressionReason,
  type ProgressionState,
  type ProgressionTarget,
  type SessionInstance,
  type WorkoutSession,
} from '@fitlog/domain';
import {
  formatCount,
  formatMeasureNumber,
  formatNumber,
  t,
  tf,
  withUnit,
  type CopyKey,
} from '@/lib/i18n';
import { liveSetsOf, loadText, type WeightUnit } from './logger-model';

/**
 * AP-3: what the logger does with a workout's targets. Each change returns a new workout and touches only the exercise's
 * own fields (the store sends it as session.update): a performed set and the plan are never written.
 */

const onInstance = (
  workout: WorkoutSession,
  instanceId: string,
  change: (i: SessionInstance) => SessionInstance,
): WorkoutSession => ({
  ...workout,
  instances: workout.instances.map((i) => (i.id === instanceId ? change(i) : i)),
});

/** The sets that count towards a rule: a warm-up or a drop set does not. */
export const workingSets = (workout: WorkoutSession, instanceId: string) =>
  liveSetsOf(workout, instanceId).filter((s) => s.type === 'working' || s.type === 'failure');

/** An answer can be given, or changed, until the first working set of the exercise. */
export const canAnswer = (workout: WorkoutSession, instanceId: string) =>
  workingSets(workout, instanceId).length === 0;

export function answerTarget(
  workout: WorkoutSession,
  instanceId: string,
  decision: ProgressionState['decision'],
): WorkoutSession {
  if (!canAnswer(workout, instanceId)) return workout;
  return onInstance(workout, instanceId, (i) =>
    i.progression ? { ...i, progression: { ...i.progression, decision } } : i,
  );
}

/** The member's smallest step, kept on this workout's copy of the prescription, and the target worked out again. */
export function confirmStep(
  workout: WorkoutSession,
  instanceId: string,
  step: number,
  unit: WeightUnit,
  history: readonly WorkoutSession[],
): WorkoutSession {
  if (!canAnswer(workout, instanceId)) return workout;
  return onInstance(workout, instanceId, (i) => {
    const rule = i.prescription?.progression;
    if (!i.prescription || !rule) return i;
    // An increment written in the other unit means nothing in this one: one step is added instead.
    const increment = rule.incrementUnit === unit ? rule.increment : null;
    const prescription = {
      ...i.prescription,
      progression: { ...rule, step, incrementUnit: unit, increment },
    };
    const progression = proposeProgression(history, prescription, i.exercise, workout.startedAt);
    return progression ? { ...i, prescription, progression } : i;
  });
}

export function markTopSet(
  workout: WorkoutSession,
  instanceId: string,
  setId: string | null,
): WorkoutSession {
  // Only a working set can be the all-out set: a warm-up logged while the mark was waiting is not it.
  if (setId !== null && !workingSets(workout, instanceId).some((s) => s.id === setId))
    return workout;
  return onInstance(workout, instanceId, (i) =>
    i.progression ? { ...i, progression: { ...i.progression, amrapSetId: setId } } : i,
  );
}

/** Steps gyms commonly have, offered when the member has not said theirs. */
export const stepChoices = (unit: WeightUnit): readonly number[] =>
  unit === 'lb' ? [2.5, 5, 10] : [1, 2.5, 5];

export function targetText(target: ProgressionTarget, unit: WeightUnit): string {
  const { loadKg, reps, durationSeconds } = target;
  if (durationSeconds !== null) return withUnit(formatMeasureNumber(durationSeconds, 's'), 's');
  if (loadKg === null)
    return reps === null ? t('progressionNoNumber') : formatCount('repCount', reps);
  return reps === null
    ? loadText(loadKg, unit)
    : tf('progressionLoadReps', { load: loadText(loadKg, unit), reps: formatNumber(reps) });
}

export const ruleKey: Readonly<Record<ProgressionKind, CopyKey>> = {
  linear: 'progressionRuleLinear',
  double: 'progressionRuleDouble',
  amrap: 'progressionRuleAmrap',
  timed: 'progressionRuleTimed',
  bodyweight: 'progressionRuleBodyweight',
};
export const actionKey: Readonly<Record<ProgressionState['action'], CopyKey>> = {
  start: 'progressionStart',
  increase: 'progressionIncrease',
  hold: 'progressionHold',
  deload: 'progressionDeload',
};
const reasonKey: Readonly<Record<ProgressionReason, CopyKey>> = {
  no_history: 'progressionWhyNoHistory',
  met_all: 'progressionWhyMetAll',
  add_reps: 'progressionWhyAddReps',
  below_minimum: 'progressionWhyBelow',
  missed_sets: 'progressionWhyMissed',
  load_short: 'progressionWhyLoadShort',
  mixed_loads: 'progressionWhyMixed',
  no_load: 'progressionWhyNoLoad',
  no_top_set: 'progressionWhyNoTop',
  top_short: 'progressionWhyTopShort',
  confirm_step: 'progressionWhyConfirmStep',
  increment_unsupported: 'progressionWhyStepTooBig',
  at_maximum: 'progressionWhyMaximum',
  no_target_time: 'progressionWhyNoTime',
  assistance: 'progressionWhyAssistance',
  not_applicable: 'progressionWhyNotApplicable',
  stall: 'progressionWhyStall',
  deload_floor: 'progressionWhyFloor',
};

export function reasonText(state: ProgressionState, unit: WeightUnit): string {
  return tf(reasonKey[state.reason], {
    base: state.base ? targetText(state.base, unit) : t('progressionNoNumber'),
  });
}

/** A target with no number in it cannot be taken. */
export const hasNumber = ({ loadKg, reps, durationSeconds }: ProgressionTarget) =>
  loadKg !== null || reps !== null || durationSeconds !== null;
