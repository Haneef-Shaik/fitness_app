import { localDateAt, type ProStatus } from '@fitlog/domain';
import type { ProErrorCode } from '@/data/pro';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import type { PurchaseMark } from './purchase';
import type { StorePeriod, StoreProduct } from './store';

/** What /pro shows. The server's status comes first; what the phone still has to confirm comes before any offer to buy. */
export type ProView =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unreadable'; readonly error: ProErrorCode }
  | { readonly kind: 'manage'; readonly status: ProStatus }
  | { readonly kind: 'verifying' | 'pending' | 'conflict' | 'refused' }
  | { readonly kind: 'offer'; readonly ended: 'expired' | 'revoked' | null };

export function proViewOf({
  status,
  error,
  mark,
}: {
  status: ProStatus | null;
  error: ProErrorCode | null;
  mark: PurchaseMark;
}): ProView {
  if (!status) return error ? { kind: 'unreadable', error } : { kind: 'loading' };
  const { entitled, pending, state } = status.entitlement;
  if (entitled) return { kind: 'manage', status };
  if (mark === 'conflict' || mark === 'refused' || mark === 'verifying') return { kind: mark };
  if (pending || mark === 'pending') return { kind: 'pending' };
  return { kind: 'offer', ended: state === 'expired' || state === 'revoked' ? state : null };
}

const PER: Record<StorePeriod['unit'], [CopyKey, CopyKey]> = {
  day: ['proPerDay', 'proEveryDays'],
  week: ['proPerWeek', 'proEveryWeeks'],
  month: ['proPerMonth', 'proEveryMonths'],
  year: ['proPerYear', 'proEveryYears'],
};
const TRIAL: Record<StorePeriod['unit'], [CopyKey, CopyKey]> = {
  day: ['proTrialDay', 'proTrialDays'],
  week: ['proTrialWeek', 'proTrialWeeks'],
  month: ['proTrialMonth', 'proTrialMonths'],
  year: ['proTrialYear', 'proTrialYears'],
};

export function periodLabel({ unit, count }: StorePeriod): string {
  const [one, many] = PER[unit];
  return count === 1 ? t(one) : tf(many, { count: String(count) });
}

export function trialLabel({ unit, count }: StorePeriod): string {
  const [one, many] = TRIAL[unit];
  return tf(count === 1 ? one : many, { count: String(count) });
}

/** The store's own price with its billing period. */
export const priceLine = (product: StoreProduct) =>
  tf('proPrice', { price: product.price, period: periodLabel(product.period) });

export const dayOf = (instant: string, timeZone: string) =>
  formatDate(localDateAt(new Date(instant), timeZone));
