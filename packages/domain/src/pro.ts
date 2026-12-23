import { z } from 'zod';
import { id, localDate, timestamp } from './models.ts';

// G15.api Pro contract (PRD 10.3, 18, 18.1). The server is the authority
// (supabase/migrations/20270112090000_g15_entitlements.sql): it derives the entitlement from what a store verifier reported
// and from expiring operator grants, and counts the AI allowance in UTC days. No price, product or SKU appears here: those
// are DEC-06 and come from the store's own product.

export const AI_DAILY_LIMITS = { text: 20, photo: 10 } as const;

export const ENTITLEMENT_STATES = [
  'free',
  'trial_active',
  'pro_active',
  'grace',
  'expired',
  'revoked',
] as const;
export const entitlementStateSchema = z.enum(ENTITLEMENT_STATES);
export type EntitlementState = z.infer<typeof entitlementStateSchema>;
export const isProEntitled = (state: EntitlementState) =>
  state === 'trial_active' || state === 'pro_active' || state === 'grace';

export const proEntitlementSchema = z.strictObject({
  state: entitlementStateSchema,
  entitled: z.boolean(),
  /** What decides the state: a store purchase or an operator's grant. Null when there is neither. */
  source: z.enum(['store', 'grant']).nullable(),
  expiresAt: timestamp.nullable(),
  graceUntil: timestamp.nullable(),
  willRenew: z.boolean(),
  /** A purchase the store has not completed yet. It gives nothing until it is verified as paid. */
  pending: z.boolean(),
});
export type ProEntitlement = z.infer<typeof proEntitlementSchema>;

const count = z.number().int().min(0);
export const aiAllowanceCountSchema = z.strictObject({
  limit: count,
  used: count,
  remaining: count,
});
export const aiAllowanceSchema = z.strictObject({
  /** The UTC day the counts belong to, and when the next one starts. */
  day: localDate,
  resetsAt: timestamp,
  text: aiAllowanceCountSchema,
  photo: aiAllowanceCountSchema,
});
export const proStatusSchema = z.strictObject({
  entitlement: proEntitlementSchema,
  allowance: aiAllowanceSchema,
});
export type ProStatus = z.infer<typeof proStatusSchema>;

/** What a store itself says about one purchase. `cancelled` is a purchase that never completed. */
export const STORE_PURCHASE_STATES = [
  'pending',
  'cancelled',
  'active',
  'grace',
  'expired',
  'revoked',
] as const;
export const storeProviderSchema = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/);
/** What the one store adapter answers (supabase/functions/_shared/store/adapter.ts, held to this by a test). */
export const verifiedPurchaseSchema = z.strictObject({
  provider: storeProviderSchema,
  /** The store's stable identity of the subscription: it survives renewals and restores. */
  purchaseId: z.string().min(1).max(300),
  /** The account the app named when buying, when the store carries it back. */
  accountId: id.nullable(),
  state: z.enum(STORE_PURCHASE_STATES),
  trial: z.boolean(),
  expiresAt: timestamp.nullable(),
  graceUntil: timestamp.nullable(),
  willRenew: z.boolean(),
  /** The store's time of this answer. An older answer never replaces a newer one. */
  asOf: timestamp,
});
export type VerifiedPurchase = z.infer<typeof verifiedPurchaseSchema>;

/** Purchase and restore send what the store gave the phone. The account is the signed-in one, never a field. */
export const storeVerifyRequestSchema = z.strictObject({
  provider: storeProviderSchema,
  token: z.string().min(1).max(8192),
});
export const storeVerifyResponseSchema = z.strictObject({
  outcome: z.enum(['applied', 'unchanged']),
  status: proStatusSchema,
});
