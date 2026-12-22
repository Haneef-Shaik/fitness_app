// The real push transport: the Expo push service (003 3, "Messaging"). It exists only when the deployment sets both
// PUSH_TRANSPORT=expo and EXPO_PUSH_ACCESS_TOKEN; without them there is no transport and nothing is claimed or sent. It never
// throws and never logs: a failed request is a `retry` for every message, and only the provider's DeviceNotRegistered removes a
// phone. Provider error messages are not kept, because they quote the token.

import type { PushMessage } from './payload.ts';

export type PushResult =
  | { kind: 'ticket'; ticketId: string }
  | { kind: 'delivered' }
  | { kind: 'device_gone' }
  | { kind: 'rejected'; code: string }
  | { kind: 'retry'; code: string };

export interface PushTransport {
  /** One result per message, in order. */
  send(messages: PushMessage[]): Promise<PushResult[]>;
  /** The receipts that are ready, by ticket id; a missing one is asked for again later. */
  receipts(ticketIds: string[]): Promise<Map<string, PushResult>>;
}

const BASE = 'https://exp.host/--/api/v2/push';
const PER_SEND = 100;
const PER_RECEIPTS = 1000;
const TIMEOUT_MS = 10_000;
/** Errors about the send and not about this message: try again, keeping the phone. */
const RETRYABLE = new Set(['MESSAGE_RATE_EXCEEDED', 'INVALID_CREDENTIALS']);

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `MessageTooBig` to MESSAGE_TOO_BIG; anything odd becomes UNKNOWN. */
function codeOf(error: unknown): string {
  const code =
    typeof error === 'string'
      ? error
          .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
          .toUpperCase()
          .slice(0, 64)
      : '';
  return /^[A-Z][A-Z0-9_]+$/.test(code) ? code : 'UNKNOWN';
}

function failure(entry: Loose): PushResult {
  const error = isObject(entry.details) ? entry.details.error : undefined;
  if (error === 'DeviceNotRegistered') return { kind: 'device_gone' };
  const code = codeOf(error);
  return { kind: RETRYABLE.has(code) ? 'retry' : 'rejected', code };
}

export function expoTransport({
  accessToken,
  fetchImpl = fetch,
}: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): PushTransport {
  async function post(path: string, body: unknown): Promise<{ data: unknown } | { code: string }> {
    let response: Response;
    try {
      response = await fetchImpl(`${BASE}/${path}`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return { code: 'NETWORK' };
    }
    if (!response.ok) return { code: `HTTP_${response.status}` };
    try {
      const parsed: unknown = await response.json();
      return isObject(parsed) ? { data: parsed.data } : { code: 'BAD_RESPONSE' };
    } catch {
      return { code: 'BAD_RESPONSE' };
    }
  }

  async function sendBatch(batch: PushMessage[]): Promise<PushResult[]> {
    const out = await post('send', batch);
    const retry = (code: string) => batch.map((): PushResult => ({ kind: 'retry', code }));
    // The service refuses a whole request over one bad token (another app's project, say). Sent alone, only that one fails.
    if ('code' in out && out.code === 'HTTP_400' && batch.length > 1) {
      const singly: PushResult[] = [];
      for (const message of batch) singly.push(...(await sendBatch([message])));
      return singly;
    }
    if ('code' in out) return retry(out.code);
    const tickets = out.data;
    if (!Array.isArray(tickets) || tickets.length !== batch.length) return retry('BAD_RESPONSE');
    return tickets.map((ticket): PushResult => {
      if (!isObject(ticket)) return { kind: 'retry', code: 'BAD_RESPONSE' };
      if (ticket.status !== 'ok') return failure(ticket);
      return typeof ticket.id === 'string' && ticket.id
        ? { kind: 'ticket', ticketId: ticket.id }
        : { kind: 'retry', code: 'BAD_RESPONSE' };
    });
  }

  return {
    async send(messages) {
      const results: PushResult[] = [];
      for (let at = 0; at < messages.length; at += PER_SEND)
        results.push(...(await sendBatch(messages.slice(at, at + PER_SEND))));
      return results;
    },
    async receipts(ticketIds) {
      const found = new Map<string, PushResult>();
      for (let at = 0; at < ticketIds.length; at += PER_RECEIPTS) {
        const ids = ticketIds.slice(at, at + PER_RECEIPTS);
        const out = await post('getReceipts', { ids });
        if ('code' in out || !isObject(out.data)) continue;
        for (const id of ids) {
          const receipt = out.data[id];
          if (!isObject(receipt)) continue;
          found.set(id, receipt.status === 'ok' ? { kind: 'delivered' } : failure(receipt));
        }
      }
      return found;
    },
  };
}

/** The transport this deployment is configured for, or the settings that are missing. There is no other transport to choose. */
export function pushTransportFromEnv(
  env: (name: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): { ok: true; transport: PushTransport } | { ok: false; missing: string[] } {
  const accessToken = env('EXPO_PUSH_ACCESS_TOKEN');
  const missing = [
    ...(env('PUSH_TRANSPORT') === 'expo' ? [] : ['PUSH_TRANSPORT=expo']),
    ...(accessToken ? [] : ['EXPO_PUSH_ACCESS_TOKEN']),
  ];
  if (missing.length || !accessToken) return { ok: false, missing };
  return { ok: true, transport: expoTransport({ accessToken, fetchImpl }) };
}
