import { localDateAt, type Goal, type TodayGoalProgress } from '@fitlog/domain';
import { formatCount, formatDate, formatNumber, formatWeight, tf, t } from '@/lib/i18n';
import { liftText } from './change-text';
import type { WeightUnit } from './goal-units';
import type { BaselineCandidate, StrengthMetric, StrengthOption } from './goal-model';

// How a goal's state reads, on Today and in Goals (PRD 11.2). Every figure comes from the domain status: no data is
// "Not measured", a strength goal without a post-baseline set is "Baseline only", and a changed baseline is "needs
// review". Reaching the target only suggests completion; the member confirms it.

/** A progress share as a whole percent, never rounded up to a target not reached. */
export function percentText(share: number): string {
  return tf('percentValue', { value: formatNumber(Math.floor(share * 100 + 1e-9)) });
}

/** A goal's value: a weight in the member's unit (an estimate to one decimal), reps for a reps goal. */
export function goalValue(
  goal: Pick<Goal, 'metric'>,
  value: number,
  weightUnit: 'kg' | 'lb' = 'kg',
): string {
  if (goal.metric === 'reps') return formatCount('repCount', value);
  return goal.metric === 'e1rm' ? liftText(value, weightUnit) : formatWeight(value, weightUnit);
}

/** The local day a goal's current value was measured; null while there is none. */
export function measuredOn(progress: TodayGoalProgress, timezone: string): string | null {
  if (!('current' in progress) || !progress.current) return null;
  const current = progress.current;
  return 'localDate' in current ? current.localDate : localDateAt(current.performedAt, timezone);
}

export function goalStateLine(
  goal: Pick<Goal, 'metric'>,
  progress: TodayGoalProgress,
  timezone: string,
  weightUnit: 'kg' | 'lb' = 'kg',
): string {
  const date = measuredOn(progress, timezone);
  const value =
    'current' in progress && progress.current
      ? goalValue(goal, progress.current.value, weightUnit)
      : '';
  switch (progress.state) {
    case 'manual':
      return t('goalStateManual');
    case 'not_measured':
      return t('goalStateNotMeasured');
    case 'baseline_needs_review':
      return t('goalStateNeedsReview');
    case 'baseline_only':
      return t('goalStateBaselineOnly');
    case 'in_range':
      return tf('goalStateInRange', { value, date: formatDate(date ?? '') });
    case 'outside_range':
      return tf('goalStateOutsideRange', { value, date: formatDate(date ?? '') });
    case 'progress':
      return progress.reached
        ? t('goalStateReached')
        : tf('goalStateProgress', {
            percent: percentText(progress.progress),
            value,
            date: formatDate(date ?? ''),
          });
  }
}

/** An exercise as the member picks it. How its load is counted is said only when it is not the whole weight. */
export const strengthOptionName = (o: Pick<StrengthOption, 'name' | 'loadBasis'>) =>
  o.loadBasis === 'total'
    ? o.name
    : tf('goalOption', {
        name: o.name,
        basis: t(o.loadBasis === 'per_hand' ? 'basisPerHand' : 'basisNone'),
      });

/** A starting set as the member picks it: "1 Dec 2026 · 80 kg × 8 · estimated max 101.3 kg". */
export function candidateLabel(
  c: BaselineCandidate,
  metric: StrengthMetric,
  weightUnit: WeightUnit,
): string {
  return tf(metric === 'e1rm' ? 'goalCandidateMax' : 'goalCandidate', {
    date: formatDate(c.localDate),
    set: tf('goalSetLoadReps', {
      load: formatWeight(c.loadKg, weightUnit),
      reps: formatNumber(c.reps),
    }),
    value: goalValue({ metric }, c.value, weightUnit),
  });
}
