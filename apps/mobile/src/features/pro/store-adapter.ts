import type { BillingStore } from './store';

/**
 * The deployed billing store. There is none until a provider is chosen (DEC-06, OD23-G15; OW-23 adds it here), so the
 * paywall says purchases are not available and shows no price. Nothing in the app can stand in for a store.
 */
export function billingStore(): BillingStore | null {
  return null;
}
