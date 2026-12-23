import type { Session } from '@supabase/supabase-js';
import { isExpired, type StoredSession } from './stored-session';
import { outcomeOf, type RenewalOutcome, type SessionAnswer } from './session-outcome';

/**
 * How long a start waits for the sign-in to be renewed before it opens the admitted account offline. Short on purpose: with no
 * network the auth client retries for about 25 s before it answers, and the phone must show Today in under 3 s (MB-1.offline).
 * A renewal that is only slow is not lost: it carries on in the background and `settled` reports how it ended.
 */
export const COLD_START_WAIT_MS = 1200;

export interface ColdStartDeps {
  /** The stored sign-in, read without the auth client; null when there is none or it cannot be read. */
  readStored(): Promise<StoredSession | null>;
  /** `supabase.auth.getSession()`: renews an expired token first. */
  getSession(): Promise<SessionAnswer>;
  /** Whether this device admitted the account before (the cache or the gate's own record). Read only when the server is out of reach. */
  admits(userId: string): Promise<boolean>;
  now(): number;
  /** The stored account whose sign-in the client no longer holds, with no word from the server: its copies go (G19.cold). */
  lost?(userId: string): void;
}

export type ColdStart =
  | { kind: 'signed_out' }
  | { kind: 'online'; session: Session }
  /** The server could not be asked. The account opens from its own cache; `settled` is the renewal still running. */
  | { kind: 'offline'; userId: string; settled: Promise<RenewalOutcome> }
  /** The server took the sign-in back (D17). `userId` is the stored account, whose cache must go. */
  | { kind: 'refused'; userId: string; erased?: boolean }
  /** Signed in, but this device never admitted the account: no cache is opened for it. */
  | { kind: 'not_admitted'; userId: string };

const WAITED = Symbol('waited');

function waitFor<T>(work: Promise<T>, ms: number): Promise<T | typeof WAITED> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof WAITED>((resolve) => {
    timer = setTimeout(() => resolve(WAITED), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Decides how the app starts, from the stored sign-in and what renewing it came to (D15, D17).
 * - A renewal the server refused ends the session and names the account to forget; the cache never outranks that.
 * - A renewal that could not be asked (no network, a gateway error, or no answer within the wait) keeps the stored sign-in,
 *   and an account this device admitted opens offline.
 * - An account this device never admitted is never opened from a cache.
 */
export async function resolveColdStart(deps: ColdStartDeps): Promise<ColdStart> {
  const stored = await deps.readStored().catch(() => null);
  const renewal = outcomeOf(Promise.resolve().then(() => deps.getSession()));
  const first =
    stored && isExpired(stored, deps.now())
      ? await waitFor(renewal, COLD_START_WAIT_MS)
      : await renewal;
  const outcome = first === WAITED ? undefined : first;
  if (outcome?.kind === 'session') return { kind: 'online', session: outcome.session };
  if (outcome?.kind === 'refused') {
    return stored
      ? { kind: 'refused', userId: stored.userId, ...(outcome.erased ? { erased: true } : {}) }
      : { kind: 'signed_out' };
  }
  if (!stored) return { kind: 'signed_out' };
  if (outcome?.kind === 'signed_out') {
    deps.lost?.(stored.userId);
    return { kind: 'signed_out' };
  }
  const admitted = await deps.admits(stored.userId).catch(() => false);
  if (!admitted) return { kind: 'not_admitted', userId: stored.userId };
  return { kind: 'offline', userId: stored.userId, settled: renewal };
}
