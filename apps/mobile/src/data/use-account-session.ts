import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { authStorage } from '@/lib/auth-storage';
import { authStorageKey, supabase } from '@/lib/supabase';
import { signOutIsDeliberate } from '@/lib/sign-out-intent';
import { loadAccountSnapshot } from '@/features/auth/onboarding-api';
import { deviceAdmits, forgetAccount } from '@/features/auth/session-actions';
import { resumeStep } from './onboarding';
import { resolveColdStart } from './cold-start';
import { createRenewal, type Renewal } from './renewal';
import { recheckAdmission } from './recheck-admission';
import { outcomeOf } from './session-outcome';
import { readStoredSession } from './stored-session';

export type AccountSession =
  | { phase: 'starting' }
  | { phase: 'signed_out' }
  /** The server took the account back (D17): said once, then the welcome screen. */
  | { phase: 'refused' }
  | { phase: 'online'; session: Session }
  /** Opened from the member cache with the server out of reach (D15): no gate, a renewal still being asked for. */
  | { phase: 'offline'; userId: string; renewal: Renewal }
  /** Signed in, but this device never admitted the account: nothing is opened from a cache. */
  | { phase: 'not_admitted' };

export interface AccountSessionControls {
  state: AccountSession;
  /** Leaves the refusal notice for the sign-in screen. */
  dismissRefusal(): void;
  /** Starts again after `not_admitted`. */
  retry(): void;
  /** The workspace was refused by the server while it opened (a revoked session on the profile read). */
  refuse(userId: string): void;
}

/**
 * Who is signed in, from the first moment of a cold start to every later change (MB-1.offline, D15 and D17).
 *
 * A start never waits for the auth client's own retries of a renewal that cannot reach the server (`resolveColdStart`).
 * A session that ends for any reason but the member's own sign-out is the server's refusal, and takes the account's cache with it.
 */
export function useAccountSession(onRecovery: (on: boolean) => void): AccountSessionControls {
  const [state, setState] = useState<AccountSession>({
    phase: supabase ? 'starting' : 'signed_out',
  });
  const [attempt, setAttempt] = useState(0);
  const known = useRef<string | null>(null);
  const refusing = useRef<((userId: string | null) => void) | null>(null);

  useEffect(() => {
    if (!supabase) return;
    const auth = supabase.auth;
    let active = true;
    // One refusal is handled once, whichever of the sign-out event and the renewal reports it first; a new sign-in re-arms it.
    let handled = false;
    const refuse = (userId: string | null) => {
      if (!active || handled) return;
      handled = true;
      known.current = null;
      onRecovery(false);
      setState({ phase: 'refused' });
      // Fails soft on purpose: the refusal itself is already remembered first (forgetAccount), so nothing is opened from this
      // account's cache even if clearing it failed; the start after this one tries again.
      if (userId) void forgetAccount(userId).catch(() => undefined);
    };
    refusing.current = refuse;
    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, next) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') onRecovery(true);
      if (next) {
        handled = false;
        known.current = next.user.id;
        // An account opened offline keeps its own tree: a renewed token changes nothing it shows.
        setState((now) => (now.phase === 'offline' ? now : { phase: 'online', session: next }));
      } else if (event === 'SIGNED_OUT') {
        const userId = known.current;
        known.current = null;
        // Nobody was signed in (a stored value the client threw away at start) or the member asked: just the welcome screen.
        if (userId === null || signOutIsDeliberate()) {
          onRecovery(false);
          setState({ phase: 'signed_out' });
        } else refuse(userId);
      }
      // Any other event without a session (the initial one, after a retry that found nothing) decides nothing: the start does.
    });
    void resolveColdStart({
      readStored: async () =>
        authStorageKey ? readStoredSession(authStorage, authStorageKey) : null,
      getSession: () => auth.getSession(),
      admits: deviceAdmits,
      now: Date.now,
    }).then((result) => {
      if (!active) return;
      switch (result.kind) {
        case 'online':
          handled = false;
          known.current = result.session.user.id;
          setState({ phase: 'online', session: result.session });
          break;
        case 'signed_out':
          setState({ phase: 'signed_out' });
          break;
        case 'refused':
          refuse(result.userId);
          break;
        case 'not_admitted':
          setState({ phase: 'not_admitted' });
          break;
        case 'offline': {
          known.current = result.userId;
          const renewal = createRenewal({
            settled: result.settled,
            retry: () => outcomeOf(auth.getSession()),
            onRefused: () => refuse(result.userId),
            // The gate was skipped, and a disabled account still renews its token: ask the status now (D17).
            onOnline: () =>
              void recheckAdmission({
                check: () => accountCheck(result.userId),
                onRefused: () => refuse(result.userId),
                sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
                isWanted: () => active && !handled,
              }),
            now: Date.now,
          });
          setState({ phase: 'offline', userId: result.userId, renewal });
          break;
        }
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [attempt, onRecovery]);

  return {
    state,
    dismissRefusal: useCallback(() => setState({ phase: 'signed_out' }), []),
    retry: useCallback(() => {
      setState({ phase: 'starting' });
      setAttempt((n) => n + 1);
    }, []),
    refuse: useCallback((userId: string) => refusing.current?.(userId), []),
  };
}

/** The account's status from the server, read the way the gate reads it. */
async function accountCheck(userId: string): Promise<'ok' | 'refused'> {
  const snapshot = await loadAccountSnapshot({ userId, emailVerified: true });
  return resumeStep(snapshot.state) === 'unavailable' ? 'refused' : 'ok';
}
