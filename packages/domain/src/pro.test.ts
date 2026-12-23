import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AI_DAILY_LIMITS,
  ENTITLEMENT_STATES,
  isProEntitled,
  proStatusSchema,
  storeVerifyRequestSchema,
  storeVerifyResponseSchema,
  verifiedPurchaseSchema,
} from './pro.ts';

const UID = '11111111-2222-4333-8444-555555555555';
const at = '2027-01-15T10:00:00Z';
const later = '2027-02-15T10:00:00Z';

const purchase = {
  provider: 'standin',
  purchaseId: 'order-1',
  accountId: UID,
  state: 'active',
  trial: false,
  expiresAt: later,
  graceUntil: null,
  willRenew: true,
  asOf: at,
};
const status = {
  entitlement: {
    state: 'pro_active',
    entitled: true,
    source: 'store',
    expiresAt: later,
    graceUntil: null,
    willRenew: true,
    pending: false,
  },
  allowance: {
    day: '2027-01-15',
    resetsAt: '2027-01-16T00:00:00Z',
    text: { limit: 20, used: 3, remaining: 17 },
    photo: { limit: 10, used: 0, remaining: 10 },
  },
};

test('the daily allowance is 20 text and 10 photo analyses (PRD 10.3)', () => {
  assert.deepEqual(AI_DAILY_LIMITS, { text: 20, photo: 10 });
});

test('trial, Pro and grace are entitled; free, expired and revoked are not (PRD 18)', () => {
  assert.deepEqual(ENTITLEMENT_STATES, [
    'free',
    'trial_active',
    'pro_active',
    'grace',
    'expired',
    'revoked',
  ]);
  assert.deepEqual(ENTITLEMENT_STATES.filter(isProEntitled), [
    'trial_active',
    'pro_active',
    'grace',
  ]);
});

test('a status is closed: no price, product or unknown state can ride along', () => {
  assert.deepEqual(proStatusSchema.parse(status), status);
  for (const bad of [
    { ...status, price: '₹149' },
    { ...status, entitlement: { ...status.entitlement, state: 'premium' } },
    { ...status, entitlement: { ...status.entitlement, sku: 'monthly' } },
    {
      ...status,
      allowance: { ...status.allowance, text: { limit: 20, used: -1, remaining: 21 } },
    },
  ])
    assert.equal(proStatusSchema.safeParse(bad).success, false);
});

test('a verified purchase names its provider, stable identity and the store time it was read', () => {
  assert.deepEqual(verifiedPurchaseSchema.parse(purchase), purchase);
  assert.ok(verifiedPurchaseSchema.safeParse({ ...purchase, accountId: null }).success);
  for (const bad of [
    { ...purchase, provider: 'Stand In' },
    { ...purchase, purchaseId: '' },
    { ...purchase, state: 'trial_active' },
    { ...purchase, asOf: 'now' },
    { ...purchase, price: 149 },
  ])
    assert.equal(verifiedPurchaseSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('a verify request carries the store token and never an account', () => {
  const sent = { provider: 'standin', token: 'receipt' };
  assert.deepEqual(storeVerifyRequestSchema.parse(sent), sent);
  assert.equal(storeVerifyRequestSchema.safeParse({ ...sent, userId: UID }).success, false);
  assert.equal(
    storeVerifyRequestSchema.safeParse({ ...sent, token: 'x'.repeat(8193) }).success,
    false,
  );
  assert.equal(storeVerifyResponseSchema.safeParse({ outcome: 'applied', status }).success, true);
  assert.equal(storeVerifyResponseSchema.safeParse({ outcome: 'conflict', status }).success, false);
});
