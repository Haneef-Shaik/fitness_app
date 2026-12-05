import { t } from '@/lib/i18n';

const METHODS = ['cash', 'upi', 'bank', 'card_external', 'other'] as const;

/** A payment method in plain words; a value this build does not know reads as Other, never as the database word. */
export function paymentMethodLabel(method: string): string {
  const known = METHODS.find((candidate) => candidate === method);
  return t(known ?? 'other');
}
