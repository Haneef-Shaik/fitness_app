import { bodyLatest, type BodyRecord, type Goal } from '@fitlog/domain';
import {
  formatCount,
  formatMeasure,
  formatNumber,
  formatWeight,
  tf,
  weightFromKg,
} from '@/lib/i18n';
import { typedNumber, type StrengthMetric } from './goal-model';
import { typedToKg, type WeightUnit } from './goal-units';

// What a new goal already knows: the latest weigh-in as the starting weight, and a name from the target. Both follow what the
// member enters until the member edits them; once edited, an emptied field stays empty.

/** The parts of the new-goal draft the filled-in values depend on. `…Edited` is '' or 'yes': a draft keeps strings only. */
export interface PrefillDraft {
  readonly type: string;
  readonly name: string;
  readonly nameEdited: string;
  readonly baseline: string;
  readonly baselineEdited: string;
  /** The exact kg behind `baseline` once a goal was sent, so a retry sends the same number whatever was weighed since. */
  readonly baselineKg: string;
  /** The day of the weigh-in `baselineKg` was filled in from, if it was; a draft from an older version has none. */
  readonly baselineFrom?: string;
  readonly target: string;
  readonly rangeMin: string;
  readonly rangeMax: string;
}

export interface StartingWeight {
  /** What the field shows, in the member's unit. */
  readonly text: string;
  /** The weight the goal is saved with; null when the field holds no number. */
  readonly kg: number | null;
  /** The day of the weigh-in it was filled in from; null once the member typed it. */
  readonly from: string | null;
}

const plain = (value: number) =>
  formatNumber(value, { maximumFractionDigits: 2 }, 'en').replace(/,/g, '');

/** The starting weight: what the member typed, else the latest weigh-in at its exact kilograms. */
export function startingWeight(
  draft: PrefillDraft,
  body: readonly BodyRecord[],
  unit: WeightUnit,
): StartingWeight {
  if (draft.baselineKg)
    return {
      text: draft.baseline,
      kg: Number(draft.baselineKg),
      from: draft.baselineFrom || null,
    };
  if (draft.baselineEdited || draft.baseline) {
    const typed = typedNumber(draft.baseline);
    return {
      text: draft.baseline,
      kg: typed === null ? null : typedToKg(typed, unit),
      from: null,
    };
  }
  const latest = bodyLatest(body, 'weight');
  if (!latest) return { text: '', kg: null, from: null };
  return {
    text: plain(weightFromKg(latest.value, unit)),
    kg: latest.value,
    from: latest.localDate,
  };
}

const positive = (text: string) => {
  const value = typedNumber(text);
  return value !== null && value > 0 ? value : null;
};

/** The name a body goal gets while the member has not typed one; '' until the target says enough. */
export function bodyGoalName(draft: PrefillDraft, unit: WeightUnit): string {
  if (draft.type === ('maintenance' satisfies Goal['type'])) {
    const low = positive(draft.rangeMin);
    const high = positive(draft.rangeMax);
    if (low === null || high === null || low > high) return '';
    return tf('goalNameMaintain', { low: formatNumber(low), high: formatMeasure(high, unit) });
  }
  const target = positive(draft.target);
  return target === null ? '' : tf('goalNameReach', { target: formatMeasure(target, unit) });
}

/** The name a strength goal gets while the member has not typed one, such as "Bench press: 100 kg", in the member's unit. */
export function strengthGoalName(
  draft: PrefillDraft,
  exercise: string,
  metric: StrengthMetric,
  fixedLoadKg: number | null,
  unit: WeightUnit,
): string {
  const target = positive(draft.target);
  if (target === null) return '';
  const reps = formatCount('repCount', target);
  const aim =
    metric === 'reps'
      ? fixedLoadKg
        ? tf('goalNameRepsAt', { reps, load: formatWeight(fixedLoadKg, unit) })
        : reps
      : formatMeasure(target, unit);
  return tf('goalNameStrength', { exercise, aim }).slice(0, NAME_MAX);
}
const NAME_MAX = 100;

export const goalName = (draft: PrefillDraft, suggested: string) =>
  draft.nameEdited || draft.name ? draft.name : suggested;
