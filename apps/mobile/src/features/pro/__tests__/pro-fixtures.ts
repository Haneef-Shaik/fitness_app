import {
  AI_DAILY_LIMITS,
  isProEntitled,
  type EntitlementState,
  type ProStatus,
} from '@fitlog/domain';
import type { BillingStore, StoreProduct } from '../store';

export function proStatus(
  state: EntitlementState = 'free',
  over: Partial<ProStatus['entitlement']> = {},
): ProStatus {
  const entitled = isProEntitled(state);
  return {
    entitlement: {
      state,
      entitled,
      source: state === 'free' ? null : 'store',
      expiresAt: state === 'free' ? null : '2027-01-20T10:00:00.000Z',
      graceUntil: state === 'grace' ? '2027-01-25T10:00:00.000Z' : null,
      willRenew: entitled,
      pending: false,
      ...over,
    },
    allowance: {
      day: '2026-12-24',
      resetsAt: '2026-12-25T00:00:00.000Z',
      text: { limit: AI_DAILY_LIMITS.text, used: 3, remaining: AI_DAILY_LIMITS.text - 3 },
      photo: { limit: AI_DAILY_LIMITS.photo, used: 1, remaining: AI_DAILY_LIMITS.photo - 1 },
    },
  };
}

/** A test product. Its words and price are obviously not real: the app has none of its own to compare them with. */
export const product = (over: Partial<StoreProduct> = {}): StoreProduct => ({
  id: 'stand-in-monthly',
  title: 'Stand-in Pro monthly',
  description: 'Stand-in product from the test store',
  price: 'STAND-IN 12.34',
  period: { unit: 'month', count: 1 },
  trial: null,
  ...over,
});

export function standInStore(products: readonly StoreProduct[] = [product()]) {
  return {
    provider: 'standin',
    products: jest.fn(async () => products),
    purchase: jest.fn(async () => ({ kind: 'purchased' as const, token: 'bought' })),
    owned: jest.fn(async () => [] as readonly string[]),
    finish: jest.fn(async () => {}),
    manageUrl: jest.fn(() => 'https://play.google.com/store/account/subscriptions'),
  } satisfies BillingStore;
}
