// G15.app: what the app needs from a billing store, and nothing more (PRD 18; DEC-06 is open, so no provider or store SDK is
// chosen, OD23-G15). Every price and product word on the paywall comes from the store's own product. OW-23 implements this.

export interface StorePeriod {
  readonly unit: 'day' | 'week' | 'month' | 'year';
  readonly count: number;
}

export interface StoreProduct {
  readonly id: string;
  /** The store's own title and description, shown as they are. */
  readonly title: string;
  readonly description: string;
  /** The store's localized price for one billing period, already formatted. The app never builds a price. */
  readonly price: string;
  readonly period: StorePeriod;
  /** Only when the store says this account may have a free trial (no repeat after reinstall: the store decides). */
  readonly trial: StorePeriod | null;
}

export type PurchaseResult =
  | { readonly kind: 'purchased'; readonly token: string }
  | { readonly kind: 'pending' }
  | { readonly kind: 'cancelled' };

export interface BillingStore {
  /** The name store-v1 knows this store by. */
  readonly provider: string;
  products(): Promise<readonly StoreProduct[]>;
  /** `accountId` is handed to the store so its records name the account that bought (never a second account's). */
  purchase(productId: string, accountId: string): Promise<PurchaseResult>;
  /** Proof-of-possession tokens of every purchase the store holds for this device's store account, pending ones included. */
  owned(): Promise<readonly string[]>;
  /**
   * Called only after the server has recorded the purchase: stores refund one that is never acknowledged. For a purchase the
   * store has not completed it must do nothing.
   */
  finish(token: string): Promise<void>;
  /** Where the member manages or cancels the subscription, or null. */
  manageUrl(): string | null;
}
