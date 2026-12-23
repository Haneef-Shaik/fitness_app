// The one place a store is asked anything (G15.api; PRD 18, 21.1). Purchase, restore and the store's notifications all go
// through this adapter, so the database only ever hears what a store itself verified. The answer's shape is the contract's
// `verifiedPurchaseSchema` (packages/domain/src/pro.ts).
//
// No billing provider is chosen yet (DEC-06, OD23-G15): OW-23 adds the real adapter here. Until then there is none, and
// store-v1 says so. Nothing in this folder can stand in for a store.

export interface VerifiedPurchase {
  readonly provider: string;
  /** The store's stable identity of the subscription: it survives renewals and restores. */
  readonly purchaseId: string;
  /** The account the app named when buying, when the store carries it back. */
  readonly accountId: string | null;
  readonly state: 'pending' | 'cancelled' | 'active' | 'grace' | 'expired' | 'revoked';
  readonly trial: boolean;
  readonly expiresAt: string | null;
  readonly graceUntil: string | null;
  readonly willRenew: boolean;
  /**
   * Orders answers about one purchase: an older one never replaces a newer one. It is the store's own time of this state where
   * it gives one, else the moment the read was SENT, never received, or a slow "active" would overwrite a later refund.
   */
  readonly asOf: string;
}

export interface StoreNotification {
  /** The store's own ID of this delivery: a second delivery of it changes nothing. */
  readonly eventId: string;
  /** What `fetchByReference` takes to read the purchase the notification is about. */
  readonly purchaseRef: string;
}

export interface StoreAdapter {
  readonly provider: string;
  /** Null when the notification is not signed by the store. It only says which purchase to read again. */
  readNotification(request: {
    readonly headers: Headers;
    readonly body: string;
  }): Promise<StoreNotification | null>;
  /*
   * Both reads answer the store's current state, null when it does not know the purchase, and throw when it cannot be asked.
   * The adapter checks that the purchase is this app's, for a product it sells, in the environment it serves.
   */
  /**
   * For a member: `token` must be proof that the caller holds the purchase (the receipt or purchase token the store gave the
   * buying app). Never an order or transaction number, which anyone who saw a receipt has.
   */
  verifyToken(token: string): Promise<VerifiedPurchase | null>;
  /** For a signed notification only, with the reference it named. */
  fetchByReference(reference: string): Promise<VerifiedPurchase | null>;
}

/** The deployed adapter. There is none until a provider is chosen, whatever the environment says. */
export function storeAdapterFromEnv(
  _env: (name: string) => string | undefined,
): StoreAdapter | null {
  return null;
}
