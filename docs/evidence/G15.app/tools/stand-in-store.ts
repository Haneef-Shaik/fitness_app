import type { BillingStore, StoreProduct } from './store';

// EVIDENCE ONLY. Copied over apps/mobile/src/features/pro/store-adapter.ts in a throwaway clone for the phone captures, never
// in the repository's source. One "product" per outcome, so a capture can choose it by a tap. Words and prices are marked
// STAND-IN: they are not FitLog's and not real.

const product = (id: string, title: string, trial: boolean): StoreProduct => ({
  id,
  title,
  description: 'Stand-in product from a test store',
  price: 'STAND-IN 0.00',
  period: { unit: 'month', count: 1 },
  trial: trial ? { unit: 'day', count: 7 } : null,
});

let held: readonly string[] = [];

export function billingStore(): BillingStore | null {
  return {
    provider: 'standin',
    products: async () => [
      product('ok', 'STAND-IN succeeds', true),
      product('pending', 'STAND-IN pending', false),
      product('unreachable', 'STAND-IN unconfirmed', false),
      product('shared', 'STAND-IN other account', false),
    ],
    async purchase(productId, accountId) {
      const token = productId === 'shared' ? 'standin-shared' : `standin-${productId}-${accountId}`;
      held = [token];
      return { kind: 'purchased', token };
    },
    owned: async () => held,
    finish: async () => {},
    manageUrl: () => 'https://play.google.com/store/account/subscriptions',
  };
}
