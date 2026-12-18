import type { Session } from '@supabase/supabase-js';

/** What asking the auth client for the session came to. A renewal that could not be asked never discards the session. */
export type RenewalOutcome =
  | { kind: 'session'; session: Session }
  | { kind: 'signed_out' }
  /** The server answered and took the session back: the account was deleted, disabled or revoked (D17). */
  | { kind: 'refused' }
  /** No answer: no network, a gateway error, a timeout or a reply nobody can read. The stored session stays (D15). */
  | { kind: 'unreachable' };

interface Failure {
  readonly status?: unknown;
  readonly code?: unknown;
  readonly name?: unknown;
}

/** Codes of GoTrue and PostgREST that mean the server no longer accepts this sign-in. */
const REFUSAL_CODES = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
  'user_not_found',
  'user_banned',
  'bad_jwt',
  'no_authorization',
  'PGRST301',
  'PGRST302',
  'PGRST303',
]);

/**
 * True only when the server answered and refused this account's sign-in. The test is the answer, never the absence of one:
 * status 0 (no answer), 5xx (a server or gateway fault), 408 and 429 (try later) and an error that carries no status and no
 * known code are all "could not ask" (`isNetworkFailure` in the auth screens reads the other half of the same split).
 * `42501` is a refusal only with a 4xx status, because a rejected single write also carries it.
 */
export function isServerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code, name } = error as Failure;
  if (typeof code === 'string' && REFUSAL_CODES.has(code)) return true;
  if (name === 'AuthSessionMissingError') return true;
  if (typeof status !== 'number') return false;
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export interface SessionAnswer {
  readonly data: { readonly session: Session | null };
  readonly error: unknown;
}

/** The outcome of one `getSession()`. Never rejects: a throw is read the same way as a returned error. */
export async function outcomeOf(answer: Promise<SessionAnswer>): Promise<RenewalOutcome> {
  try {
    const { data, error } = await answer;
    if (error) return isServerRefusal(error) ? { kind: 'refused' } : { kind: 'unreachable' };
    return data.session ? { kind: 'session', session: data.session } : { kind: 'signed_out' };
  } catch (error) {
    return isServerRefusal(error) ? { kind: 'refused' } : { kind: 'unreachable' };
  }
}
