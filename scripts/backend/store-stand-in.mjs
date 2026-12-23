import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

// The stand-in store verifier of G15.api, behind the same adapter a real store will use
// (supabase/functions/_shared/store/adapter.ts). Test code only: it lives outside supabase/functions, so no deployed function
// can load it. It holds what "the store" says about each purchase, signs its notifications and answers reads with the current
// state, stamped with its own clock. It has no product, SKU or price.

export const STAND_IN = 'standin';
const SIGNATURE = 'x-standin-signature';
const DAY = 86_400_000;

export const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();

export function standInStore({ secret = randomBytes(32) } = {}) {
  const purchases = new Map();
  let clock = Date.now() - 60_000;
  let down = false;
  const sign = (body) => createHmac('sha256', secret).update(body).digest('hex');

  /** Records the store's new state of a purchase and returns that answer. Each change is later than the last. */
  function set(token, fields) {
    clock += 10;
    const before = purchases.get(token) ?? {
      provider: STAND_IN,
      purchaseId: `order-${randomUUID()}`,
      accountId: null,
      state: 'active',
      trial: false,
      expiresAt: inDays(30),
      graceUntil: null,
      willRenew: true,
    };
    const next = Object.freeze({ ...before, ...fields, asOf: new Date(clock).toISOString() });
    purchases.set(token, next);
    return next;
  }

  /** A signed store notification about a purchase, as the webhook receives it. */
  function notification(token, eventId = randomUUID()) {
    const body = JSON.stringify({ eventId, token });
    return { headers: { [SIGNATURE]: sign(body), 'content-type': 'application/json' }, body };
  }

  const adapter = Object.freeze({
    provider: STAND_IN,
    async readNotification({ headers, body }) {
      const given = Buffer.from(headers.get(SIGNATURE) ?? '', 'hex');
      const wanted = Buffer.from(sign(body), 'hex');
      if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
      const { eventId, token } = JSON.parse(body);
      return { eventId, purchaseRef: token };
    },
    async fetchPurchase(token) {
      if (down) throw new Error('the store cannot be reached');
      return purchases.get(token) ?? null;
    },
  });

  return {
    adapter,
    set,
    notification,
    get: (token) => purchases.get(token),
    outage: (value) => {
      down = value;
    },
  };
}
