// EVIDENCE ONLY. Copied by replay.mjs --stand-in over the replay's copy of supabase/functions/_shared/store/adapter.ts, never
// over the repository's. It stands in for a store so the phone can show the states that need one. The token says what "the
// store" answers; it names no product and no price.

export interface VerifiedPurchase {
  readonly provider: string;
  readonly purchaseId: string;
  readonly accountId: string | null;
  readonly state: 'pending' | 'cancelled' | 'active' | 'grace' | 'expired' | 'revoked';
  readonly trial: boolean;
  readonly expiresAt: string | null;
  readonly graceUntil: string | null;
  readonly willRenew: boolean;
  readonly asOf: string;
}
export interface StoreNotification {
  readonly eventId: string;
  readonly purchaseRef: string;
}
export interface StoreAdapter {
  readonly provider: string;
  readNotification(request: {
    readonly headers: Headers;
    readonly body: string;
  }): Promise<StoreNotification | null>;
  verifyToken(token: string): Promise<VerifiedPurchase | null>;
  fetchByReference(reference: string): Promise<VerifiedPurchase | null>;
}

const DAY = 86_400_000;

export function storeAdapterFromEnv(
  _env: (name: string) => string | undefined,
): StoreAdapter | null {
  return {
    provider: 'standin',
    readNotification: async () => null,
    fetchByReference: async () => null,
    async verifyToken(token) {
      if (!token.startsWith('standin-')) return null;
      if (token.startsWith('standin-unreachable')) throw new Error('stand-in: unreachable');
      const pending = token.startsWith('standin-pending');
      return {
        provider: 'standin',
        purchaseId: token,
        accountId: null,
        state: pending ? 'pending' : 'active',
        trial: false,
        expiresAt: pending ? null : new Date(Date.now() + 30 * DAY).toISOString(),
        graceUntil: null,
        willRenew: !pending,
        asOf: new Date().toISOString(),
      };
    },
  };
}
