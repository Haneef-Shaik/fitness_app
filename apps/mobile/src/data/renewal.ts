import type { MemberSessionDeps } from './member-session';
import type { RenewalOutcome } from './session-outcome';

/** The sign-in of an account that was opened offline: whether the server has been reached again, and asking again until it is. */
export interface Renewal {
  isOnline(): boolean;
  /** Called by work that needs the server: starts another renewal if none is running and the retry gap has passed. */
  poke(): void;
}

export interface RenewalOptions {
  /** The renewal that was running when the account opened offline. */
  settled: Promise<RenewalOutcome>;
  retry(): Promise<RenewalOutcome>;
  /** The server took the sign-in back, or it is gone (D17). Called once. */
  onRefused(erased?: boolean): void;
  /**
   * The client has no sign-in any more, and no refusal was seen: the reply that ended it was not an answer about this account.
   * Called once. The account closes to the sign-in screen with its cache kept.
   */
  onLost?(): void;
  /** The sign-in was renewed after the account had opened offline. Called once. */
  onOnline?(): void;
  now(): number;
  retryAfterMs?: number;
}

export const RENEWAL_RETRY_MS = 15_000;

export function createRenewal(options: RenewalOptions): Renewal {
  const gap = options.retryAfterMs ?? RENEWAL_RETRY_MS;
  let state: 'offline' | 'online' | 'refused' = 'offline';
  let running = true;
  let lastAttempt = options.now();
  const apply = (outcome: RenewalOutcome) => {
    running = false;
    lastAttempt = options.now();
    if (state !== 'offline') return;
    if (outcome.kind === 'session') {
      state = 'online';
      options.onOnline?.();
    } else if (outcome.kind === 'refused') {
      state = 'refused';
      options.onRefused(outcome.erased);
    } else if (outcome.kind === 'signed_out') {
      // The stored sign-in is gone, but nothing says the server took it back (the client also drops a session for a reply it
      // did not understand): the member signs in again, and nothing is wiped.
      state = 'refused';
      options.onLost?.();
    }
  };
  void options.settled.then(apply);
  return {
    isOnline: () => state === 'online',
    poke() {
      if (state !== 'offline' || running || options.now() - lastAttempt < gap) return;
      running = true;
      void options.retry().then(apply);
    },
  };
}

/** What the layers above read as "no network": no HTTP status, so queued work is retried and the screens say offline. */
export function unreachableError(): Error & { status: 0 } {
  return Object.assign(new Error('Network request failed'), {
    name: 'TimeoutError',
    status: 0 as const,
  });
}

/**
 * The server work of an account opened offline. While the sign-in has not been renewed every call fails at once as "no
 * network", instead of waiting behind the auth client's own retries (about 25 s, one call after another): the member store
 * then says offline straight away and the saved profile opens the workspace without the profile wait. Each refused call
 * also asks the renewal to try again when its gap has passed, so the account recovers when the network does.
 */
export function gateSessionDeps(deps: MemberSessionDeps, renewal: Renewal): MemberSessionDeps {
  const gate =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (!renewal.isOnline()) {
        renewal.poke();
        throw unreachableError();
      }
      return call(...args);
    };
  return {
    ...deps,
    loadProfile: gate(deps.loadProfile),
    currentUserId: gate(deps.currentUserId),
    load: gate(deps.load),
    send: gate(deps.send),
  };
}
