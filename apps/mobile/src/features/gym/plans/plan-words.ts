import { addDays, membershipEndExclusive } from '@fitlog/domain';
import type { GymPlan } from '@/data/gym-api';
import { formatCount, formatNumber, t, tf } from '@/lib/i18n';
import { inr } from '../hooks';

type Length = Pick<GymPlan, 'duration_value' | 'duration_unit'>;

/** "1 month", "3 months", "10 days". */
export function planLength(plan: Length): string {
  if (plan.duration_unit === 'days') return formatCount('dayCount', plan.duration_value);
  return plan.duration_value === 1
    ? t('ownPlanMonth')
    : tf('ownPlanMonths', { count: formatNumber(plan.duration_value) });
}

export function pauseText(days: number): string {
  return days > 0
    ? tf('ownPlanFreeze', { days: formatCount('dayCount', days) })
    : t('ownPlanNoFreeze');
}

/** A plan as something to choose: its name, what it costs and how long it lasts. */
export const planOption = (plan: Length & Pick<GymPlan, 'name' | 'fee_paise'>): string =>
  tf('deskPlanOption', {
    name: plan.name,
    price: inr(plan.fee_paise),
    length: planLength(plan),
  });

/** The first day a membership started on a date no longer covers, or null while the date cannot be read. */
export function planEnd(plan: Length, startsOn: string): string | null {
  try {
    return plan.duration_unit === 'days'
      ? addDays(startsOn, plan.duration_value)
      : membershipEndExclusive(startsOn, plan.duration_value);
  } catch {
    return null;
  }
}
