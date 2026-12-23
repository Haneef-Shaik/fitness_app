// Purchases (G15.api; PRD 18), with every outside port passed in so it runs under Node. Two functions use it (003 4.11):
//
//   billing-webhook-v1   a store's notification. Its signature is checked by the adapter; the notification only says which
//                        purchase changed, and the state applied is the one the store answers when asked. So a late, repeated
//                        or reordered delivery cannot move an entitlement backwards.
//   store-v1/verify      purchase and restore, with the member's own session. The body carries the store's token and nothing
//                        about the account.
//
// The database (store_apply_v1, service role) decides what the answer means. Nothing here logs a token or a purchase.

import type { StoreAdapter, VerifiedPurchase } from './adapter.ts';

export const MAX_BODY_BYTES = 65_536;
const MAX_TOKEN = 8_192;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StorePorts {
  readonly adapter: StoreAdapter | null;
  /** A service-role RPC on this project. */
  readonly rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  /** The signed-in user an Authorization header belongs to, or null. */
  readonly memberId: (authorization: string | null) => Promise<string | null>;
  readonly report?: (error: unknown) => Promise<unknown>;
}
type Configured = StorePorts & { adapter: StoreAdapter };
interface Applied {
  readonly outcome: string;
  readonly status: unknown;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = (status: number, code: string, message: string) => json(status, { code, message });

/** The statuses with which Auth and PostgREST refuse a session; anything else that fails is an outage. */
const REFUSED = new Set([400, 401, 403, 404]);

/**
 * The member a session belongs to, or null. Auth says who it is, and `pro_status_v1`, called with that session, applies the
 * gate every member command applies (003 3.7: active, verified, not banned or erased, session still there).
 * Throws when either cannot be asked, so an outage is never taken for a sign-out.
 */
export function memberFromAuth(
  env: (name: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): StorePorts['memberId'] {
  return async (authorization) => {
    if (!authorization) return null;
    const headers = { apikey: env('SUPABASE_ANON_KEY') ?? '', authorization };
    const ask = async (path: string, init: RequestInit) => {
      const response = await fetchImpl(`${env('SUPABASE_URL')}${path}`, init);
      if (REFUSED.has(response.status)) return null;
      if (!response.ok) throw new Error('store: the session could not be checked');
      return response;
    };
    const who = await ask('/auth/v1/user', { headers });
    if (!who) return null;
    const user = (await who.json()) as { id?: unknown } | null;
    if (typeof user?.id !== 'string' || !UUID.test(user.id)) return null;
    const gate = await ask('/rest/v1/rpc/pro_status_v1', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{}',
    });
    return gate ? user.id : null;
  };
}

/** The body as text, or null when it is longer than the limit. It is read piece by piece and dropped at the limit. */
async function boundedBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(pieces).text();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    pieces.push(new Uint8Array(value));
  }
}

/** The token of a verify request: exactly `provider` (this adapter's) and `token`. */
function tokenOf(body: string, provider: string): string | null {
  try {
    const value = JSON.parse(body) as Record<string, unknown> | null;
    if (!value || Array.isArray(value) || Object.keys(value).length !== 2) return null;
    const { token } = value;
    if (value.provider !== provider || typeof token !== 'string') return null;
    return token.length >= 1 && token.length <= MAX_TOKEN ? token : null;
  } catch {
    return null;
  }
}

/** Reads the purchase from the store and has the database apply it. Errors never name a token, purchase or account. */
async function apply(
  { rpc, adapter, report }: Configured,
  read: () => Promise<VerifiedPurchase | null>,
  args: Record<string, unknown>,
): Promise<Applied | Response | null> {
  let purchase: VerifiedPurchase | null;
  try {
    purchase = await read();
  } catch {
    await report?.(new Error('store: the purchase could not be read'));
    return refuse(503, 'STORE_UNAVAILABLE', 'The store cannot be asked right now; try again');
  }
  if (!purchase) return null;
  try {
    const p_purchase = { ...purchase, provider: adapter.provider };
    return (await rpc('store_apply_v1', { p_purchase, ...args })) as Applied;
  } catch {
    await report?.(new Error('store: a verified purchase was not recorded'));
    return refuse(500, 'NOT_RECORDED', 'The purchase could not be recorded; try again');
  }
}

async function webhook(request: Request, body: string, ports: Configured): Promise<Response> {
  const notification = await ports.adapter.readNotification({ headers: request.headers, body });
  if (!notification) return refuse(401, 'SIGNATURE', 'The notification is not signed by the store');
  const out = await apply(ports, () => ports.adapter.fetchByReference(notification.purchaseRef), {
    p_event_id: notification.eventId,
    p_user: null,
  });
  if (out instanceof Response) return out;
  if (out) return json(200, { outcome: out.outcome });
  // A store's read can trail its own notification. Acknowledging it would lose a refund, so it is asked for again.
  await ports.report?.(new Error('store: a notified purchase is not known'));
  return refuse(
    503,
    'PURCHASE_UNKNOWN',
    'The store does not have this purchase yet; send it again',
  );
}

async function verify(request: Request, body: string, ports: Configured): Promise<Response> {
  let user: string | null;
  try {
    user = await ports.memberId(request.headers.get('authorization'));
  } catch {
    await ports.report?.(new Error('store: a session could not be checked'));
    return refuse(503, 'TRY_AGAIN', 'Your sign-in cannot be checked right now; try again');
  }
  if (!user) return refuse(401, 'UNAUTHORIZED', 'Sign in first');
  const token = tokenOf(body, ports.adapter.provider);
  if (token === null) return refuse(400, 'INVALID_REQUEST', 'Send the store and its token');
  const out = await apply(ports, () => ports.adapter.verifyToken(token), { p_user: user });
  if (out instanceof Response) return out;
  if (!out) return refuse(404, 'PURCHASE_NOT_FOUND', 'The store does not know this purchase');
  if (out.outcome === 'conflict')
    return refuse(
      409,
      'PURCHASE_IN_USE',
      'This purchase belongs to another account. Sign in to it or contact support',
    );
  if (out.outcome === 'account_unavailable')
    return refuse(403, 'ACCOUNT_UNAVAILABLE', 'This account cannot take a purchase');
  return json(200, { outcome: out.outcome, status: out.status });
}

async function serve(
  request: Request,
  ports: StorePorts,
  route: typeof webhook,
): Promise<Response> {
  if (request.method !== 'POST') return refuse(405, 'METHOD', 'Use POST');
  const { adapter } = ports;
  if (!adapter)
    return refuse(503, 'STORE_NOT_CONFIGURED', 'Purchases are not available: no store is set up');
  try {
    const body = await boundedBody(request);
    if (body === null) return refuse(413, 'TOO_LARGE', 'The request is too large');
    return await route(request, body, { ...ports, adapter });
  } catch {
    await ports.report?.(new Error('store: a request failed'));
    return refuse(500, 'FAILED', 'The request could not be completed; try again');
  }
}

/** billing-webhook-v1: a store's signed notification, without a member session. */
export function handleWebhook(request: Request, ports: StorePorts): Promise<Response> {
  return serve(request, ports, webhook);
}

/** store-v1: purchase and restore, for a signed-in member. */
export async function handleVerify(request: Request, ports: StorePorts): Promise<Response> {
  if (new URL(request.url).pathname.split('/').pop() !== 'verify')
    return refuse(404, 'NOT_FOUND', 'No such route');
  return serve(request, ports, verify);
}
