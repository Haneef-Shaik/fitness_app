import type { Session } from '@supabase/supabase-js';

/** What asking the auth client for the session came to. A renewal that could not be asked never discards the session. */
export type RenewalOutcome =
  | { kind: 'session'; session: Session }
  | { kind: 'signed_out' }
  /** The server answered and took the session back: the account was deleted, disabled or revoked (D17). */
  | { kind: 'refused'; erased?: boolean }
  /** No answer: no network, a gateway error, a timeout or a reply nobody can read. The stored session stays (D15). */
  | { kind: 'unreachable' };

interface Failure {
  readonly status?: unknown;
  readonly code?: unknown;
}

/**
 * Codes of GoTrue that say the account or its session is gone. A bad or expired access token (`bad_jwt`, `no_authorization`,
 * PGRST301/302/303) is not among them: a phone with a wrong clock or a token that ran out in flight sends the same, and the
 * refresh that follows would heal it.
 * Where each code reaches us: `refresh_token_not_found` comes back from `getSession()` as an AuthApiError; `session_not_found`,
 * `user_not_found` and `user_banned` arrive in the body of the refresh reply (read by the refusal evidence, which is what turns a
 * SIGNED_OUT into a wipe) and from the admission and status checks. Note that auth-js turns a `session_not_found` on `getUser()`
 * into a code-less AuthSessionMissingError, which is not a refusal here: a missing local session is not the server's word.
 */
const REFUSAL_CODES = new Set([
  'refresh_token_not_found',
  'session_not_found',
  'user_not_found',
  'user_banned',
]);

/**
 * True only when the server answered with a code that says it took this account's sign-in back. The test is the answer, never
 * the absence of one, and never a bare HTTP status: a proxy, a captive portal, a paused project or a backend that has moved on
 * from this build answers 4xx too (403, 404, 407, 511), and a refusal wipes the member's cache. So status 0 (no answer), 5xx,
 * 408, 429, a bare 4xx and an error with no known code are all "could not ask". The one status that counts without a GoTrue
 * code is a 403 with `42501`, which is what a banned account gets from the data API (verify-identity.mjs). Only errors that
 * carry an HTTP status can match it: the admission gate's and the status check's, not a thrown auth-client error.
 * The auth client's own "no session" error is not an answer from the server and is not a refusal either.
 */
export function isServerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as Failure;
  if (typeof code === 'string' && REFUSAL_CODES.has(code)) return true;
  return status === 403 && code === '42501';
}

/**
 * True when the server's answer says the account no longer exists (`user_not_found`), the one refusal that is a confirmed erasure
 * (AC30). Every other refusal (a disabled or revoked sign-in, a deletion still pending) may be lifted, so what the phone holds
 * for it is kept. A deleted user's refresh token reads `refresh_token_not_found`, the same as a revoked one, and is not this.
 */
export function isErasure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as Failure).code === 'user_not_found';
}

export interface SessionAnswer {
  readonly data: { readonly session: Session | null };
  readonly error: unknown;
}

/** The outcome of one `getSession()`. Never rejects: a throw is read the same way as a returned error. */
export async function outcomeOf(answer: Promise<SessionAnswer>): Promise<RenewalOutcome> {
  try {
    const { data, error } = await answer;
    if (error) return refusalOutcome(error);
    return data.session ? { kind: 'session', session: data.session } : { kind: 'signed_out' };
  } catch (error) {
    return refusalOutcome(error);
  }
}

function refusalOutcome(error: unknown): RenewalOutcome {
  if (!isServerRefusal(error)) return { kind: 'unreachable' };
  return isErasure(error) ? { kind: 'refused', erased: true } : { kind: 'refused' };
}
