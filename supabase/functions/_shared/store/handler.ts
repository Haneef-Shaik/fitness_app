// store-v1 (G15.api; PRD 18), with every outside port passed in so it runs under Node.
//
//   POST webhook  a store's notification. Its signature is checked by the adapter; the notification only says which purchase
//                 changed, and the state applied is the one the store answers when asked. So a late, repeated or reordered
//                 delivery cannot move an entitlement backwards.
//   POST verify   purchase and restore, with the member's own session. The body carries the store's token and nothing about
//                 the account.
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
interface Applied {
  readonly outcome: string;
  readonly status: unknown;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = (status: number, code: string, message: string) => json(status, { code, message });

/** Asks Auth who a session belongs to. The token is checked there, not read here. */
export function memberFromAuth(
  env: (name: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): StorePorts['memberId'] {
  return async (authorization) => {
    if (!authorization) return null;
    const response = await fetchImpl(`${env('SUPABASE_URL')}/auth/v1/user`, {
      headers: { apikey: env('SUPABASE_ANON_KEY') ?? '', authorization },
    });
    if (!response.ok) return null;
    const user = (await response.json()) as { id?: unknown } | null;
    return typeof user?.id === 'string' && UUID.test(user.id) ? user.id : null;
  };
}

/** The body as text, or null when it is longer than the limit (by its declared or its real length). */
async function boundedBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return null;
  const body = await request.text();
  return new TextEncoder().encode(body).length > MAX_BODY_BYTES ? null : body;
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
  { rpc, adapter, report }: StorePorts & { adapter: StoreAdapter },
  token: string,
  args: Record<string, unknown>,
): Promise<Applied | Response> {
  let purchase: VerifiedPurchase | null;
  try {
    purchase = await adapter.fetchPurchase(token);
  } catch {
    await report?.(new Error('store: the purchase could not be read'));
    return refuse(503, 'STORE_UNAVAILABLE', 'The store cannot be asked right now; try again');
  }
  if (!purchase) return json(200, { outcome: 'unknown_purchase' });
  try {
    const p_purchase = { ...purchase, provider: adapter.provider };
    return (await rpc('store_apply_v1', { p_purchase, ...args })) as Applied;
  } catch {
    await report?.(new Error('store: a verified purchase was not recorded'));
    return refuse(500, 'NOT_RECORDED', 'The purchase could not be recorded; try again');
  }
}

async function webhook(
  request: Request,
  body: string,
  ports: StorePorts & { adapter: StoreAdapter },
): Promise<Response> {
  const notification = await ports.adapter.readNotification({ headers: request.headers, body });
  if (!notification) return refuse(401, 'SIGNATURE', 'The notification is not signed by the store');
  const out = await apply(ports, notification.purchaseRef, {
    p_event_id: notification.eventId,
    p_user: null,
  });
  return out instanceof Response ? out : json(200, { outcome: out.outcome });
}

async function verify(
  request: Request,
  body: string,
  ports: StorePorts & { adapter: StoreAdapter },
): Promise<Response> {
  const user = await ports.memberId(request.headers.get('authorization'));
  if (!user) return refuse(401, 'UNAUTHORIZED', 'Sign in first');
  const token = tokenOf(body, ports.adapter.provider);
  if (token === null) return refuse(400, 'INVALID_REQUEST', 'Send the store and its token');
  const out = await apply(ports, token, { p_user: user });
  if (out instanceof Response) {
    // For a member an unknown purchase is a refusal; for a store's own notification it is nothing to do.
    return out.status === 200
      ? refuse(404, 'PURCHASE_NOT_FOUND', 'The store does not know this purchase')
      : out;
  }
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

export async function handleStore(request: Request, ports: StorePorts): Promise<Response> {
  if (request.method !== 'POST') return refuse(405, 'METHOD', 'Use POST');
  const route = new URL(request.url).pathname.split('/').pop();
  if (route !== 'webhook' && route !== 'verify') return refuse(404, 'NOT_FOUND', 'No such route');
  const { adapter } = ports;
  if (!adapter)
    return refuse(503, 'STORE_NOT_CONFIGURED', 'Purchases are not available: no store is set up');
  const body = await boundedBody(request);
  if (body === null) return refuse(413, 'TOO_LARGE', 'The request is too large');
  const configured = { ...ports, adapter };
  try {
    return route === 'webhook'
      ? await webhook(request, body, configured)
      : await verify(request, body, configured);
  } catch {
    await ports.report?.(new Error('store: a request failed'));
    return refuse(500, 'FAILED', 'The request could not be completed; try again');
  }
}
