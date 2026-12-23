import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { markStartup } from '@/lib/startup-trace';
import { supabase } from '@/lib/supabase';
import { signOutIsDeliberate } from '@/lib/sign-out-intent';
import { takeRefusalDetail } from '@/lib/refusal-evidence';
import { loadAccountSnapshot } from '@/features/auth/onboarding-api';
import {
  forgetErasureRecord,
  forgetRefused,
  noteErasureTold,
  retryPendingErasures,
  untoldErasure,
} from '@/features/auth/forget-refused';
import { discardAccountSnapshot } from '@/features/auth/snapshot-prefetch';
import { discardShellAccess } from '@/shell/access-prefetch';
import { startColdStart, takeColdStart, warmOnline } from './cold-start-session';
import { noteRemoval } from './copy-removals';
import { dropPhoneCopies } from './phone-copies';
import { discardProfile } from './profile-prefetch';
import { recheckAdmission } from './recheck-admission';
import { createRenewal, type Renewal } from './renewal';
import { lastHolder, noteHolder, noteOwed, owedAccounts, settleOwed } from './copy-owner';
import { clearGymCopies, clearSyncedCopies } from './sign-out-copies';
import { outcomeOf } from './session-outcome';

export type AccountSession =
  | { phase: 'starting' }
  | { phase: 'signed_out' }
  /**
   * The server took the account back (D17): said once, then the welcome screen. `userId` is the account to forget; `gone`
   * names an erased account told late, which is already being forgotten.
   */
  | { phase: 'refused'; userId: string | null; erased?: boolean; gone?: string }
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
  /** The server refused this account while its workspace opened. Ignored unless it is the account that is open. */
  refuse(userId: string, erased?: boolean): void;
}

/**
 * Who is signed in, from the first moment of a cold start to every later change (MB-1.offline, D15 and D17).
 *
 * A start never waits for the auth client's own retries of a renewal that cannot reach the server (`resolveColdStart`).
 * An account is refused (its cache cleared) only on an answer of the server that says so: a refused renewal, a refused read,
 * or a SIGNED_OUT that follows a refused renewal the client's fetch noted. A session that simply ended (a reply the client did
 * not understand, a failed read of the keychain) signs the member out and keeps the cache.
 */
export function useAccountSession(onRecovery: (on: boolean) => void): AccountSessionControls {
  const [state, setState] = useState<AccountSession>({
    phase: supabase ? 'starting' : 'signed_out',
  });
  const [attempt, setAttempt] = useState(0);
  const known = useRef<string | null>(null);
  /** The account whose sign-in the phone holds without it being open: this device never admitted it. */
  const unopened = useRef<string | null>(null);
  /**
   * Tells the member of an erased account that is no longer the open one, only while nobody is signed in: another member is
   * never interrupted, and the record then waits for a later start.
   */
  const tell = useCallback((gone: string) => {
    setState((now) =>
      now.phase === 'signed_out' ? { phase: 'refused', userId: null, erased: true, gone } : now,
    );
  }, []);
  /**
   * The account whose session ended without a refusal: what a start could open from this phone for it goes (G19.cold), and so
   * do the gym copies (AP-6, PRD 20.1.1).
   */
  const [ended, setEnded] = useState<{ readonly userId: string } | null>(null);
  const refusing = useRef<((userId: string, erased?: boolean) => void) | null>(null);
  /** Accounts whose downloaded records have to go: signed out of, or taken over from by another account (AP-6). */
  const [owed, setOwed] = useState<readonly string[]>([]);
  const clearFor = useCallback((ids: readonly string[]) => {
    if (ids.length) setOwed(ids);
  }, []);
  /** Records who is signed in; whoever was here before, however that session ended, is cleared. */
  const holds = useCallback((userId: string) => void noteHolder(userId).then(clearFor), [clearFor]);

  useEffect(() => {
    if (!supabase) return;
    const auth = supabase.auth;
    let active = true;
    // One refusal is handled once, whichever of the sign-out event and the renewal reports it first; a new sign-in re-arms it.
    let handled = false;
    const sessionEnded = (userId: string) => {
      noteRemoval(userId);
      setEnded({ userId });
    };
    const signedOut = () => {
      if (known.current !== null) sessionEnded(known.current);
      known.current = null;
      discardShellAccess();
      discardProfile();
      discardAccountSnapshot();
      onRecovery(false);
      // A refusal notice that is already showing stays until the member dismisses it.
      setState((now) => (now.phase === 'refused' ? now : { phase: 'signed_out' }));
    };
    const refuseNow = (userId: string | null, erased = false) => {
      if (!active || handled) return;
      handled = true;
      known.current = null;
      discardShellAccess();
      discardProfile();
      discardAccountSnapshot();
      onRecovery(false);
      setState({ phase: 'refused', userId, ...(erased ? { erased: true } : {}) });
      // The client keeps the refused session until it is told to forget it, and would renew it again.
      void auth.signOut({ scope: 'local' }).catch(() => undefined);
    };
    // For a renewal, a status check or a workspace that reports late: only for the account that is still the open one.
    const ifCurrent = (userId: string, act: () => void) => {
      if (known.current === userId) act();
    };
    refusing.current = (userId, erased) => {
      if (known.current === userId) refuseNow(userId, erased);
      // Confirmed erased after its screen was left (the member signed out of it first): still told.
      else if (erased) tell(userId);
    };
    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, next) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') onRecovery(true);
      if (next) {
        handled = false;
        if (known.current !== null && known.current !== next.user.id) sessionEnded(known.current);
        known.current = next.user.id;
        holds(next.user.id);
        // An account opened offline keeps its own tree: a renewed token changes nothing it shows. Another account never does.
        setState((now) =>
          now.phase === 'offline' && now.userId === next.user.id
            ? now
            : { phase: 'online', session: next },
        );
      } else if (event === 'SIGNED_OUT') {
        const userId = known.current;
        // Nobody was signed in, or the member asked, or the end of the session came with no word from the server about the
        // account: the welcome screen, and the cache stays. The evidence is read first so it is always used up.
        const { refused, erased } = takeRefusalDetail();
        const asked = signOutIsDeliberate();
        if (userId !== null && asked) {
          void noteOwed(userId);
          clearFor([userId]);
        }
        if (userId === null || asked || !refused) signedOut();
        else refuseNow(userId, erased);
      }
      // Any other event without a session (the initial one, after a retry that found nothing) decides nothing: the start does.
    });
    // The first start may already be under way: `beginColdStart` runs when the app's code loads (QA-3.cold). A retry asks afresh.
    void (takeEarly(attempt) ?? startColdStart())
      .then((result) => {
        if (!active) return;
        markStartup(`session-${result.kind}`);
        switch (result.kind) {
          case 'online':
            handled = false;
            known.current = result.session.user.id;
            warmOnline(result.session);
            setState({ phase: 'online', session: result.session });
            break;
          case 'signed_out':
            setState({ phase: 'signed_out' });
            // Nobody is signed in: an end this app never saw, or a clearing that failed, is made good here.
            void lastHolder().then((holder) => holder && setEnded({ userId: holder }));
            break;
          case 'refused':
            known.current = result.userId;
            refuseNow(result.userId, result.erased);
            break;
          case 'not_admitted':
            unopened.current = result.userId;
            setState({ phase: 'not_admitted' });
            break;
          case 'offline': {
            known.current = result.userId;
            holds(result.userId);
            // Only while the account is still the open one and nothing has refused it.
            const wanted = () => active && !handled && known.current === result.userId;
            const renewal = createRenewal({
              settled: result.settled,
              retry: () => outcomeOf(auth.getSession()),
              onRefused: (erased) =>
                ifCurrent(result.userId, () => refuseNow(result.userId, erased)),
              onLost: () => ifCurrent(result.userId, signedOut),
              // The gate was skipped, and a disabled account still renews its token: ask the status now (D17).
              onOnline: () =>
                void recheckAdmission({
                  check: () => accountCheck(result.userId, wanted),
                  onRefused: (erased) =>
                    ifCurrent(result.userId, () => refuseNow(result.userId, erased)),
                  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
                  isWanted: wanted,
                }),
              now: Date.now,
            });
            setState({ phase: 'offline', userId: result.userId, renewal });
            break;
          }
        }
      })
      .catch(() => {
        // The start itself failed in a way no answer describes: the member can sign in; nothing is wiped.
        if (active) setState({ phase: 'signed_out' });
      });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [attempt, onRecovery, tell, holds, clearFor]);

  // Runs after those accounts' screens have unmounted, so their store's last write is already being waited for. A clearing
  // that fails, or that the app is killed during, stays owed and is done at the next start.
  useEffect(() => {
    for (const userId of owed) {
      const isBack = () => known.current === userId;
      void clearSyncedCopies(userId, isBack)
        // G19.cold's start copies are owed with the records: a drop that failed, or that the app was killed during, is here.
        .then(() => (isBack() ? undefined : dropPhoneCopies(userId, isBack)))
        .then(() => settleOwed(userId))
        .catch(() => undefined);
    }
  }, [owed]);

  // Runs after the screens of that account have unmounted, so their store's last write is already being waited for.
  // A failure is soft: the next start with nobody signed in runs both again.
  useEffect(() => {
    if (!ended) return;
    const isBack = () => known.current === ended.userId;
    void dropPhoneCopies(ended.userId, isBack).catch(() => undefined);
    void clearGymCopies(ended.userId, isBack).catch(() => undefined);
  }, [ended]);

  // The cache of a refused account goes once the screen that held it has closed its store (forgetAccount waits for that).
  const refusedUser = state.phase === 'refused' ? state.userId : null;
  const refusedErased = state.phase === 'refused' && state.erased === true;
  /** The account the server has since confirmed erased (PL-11): the notice on screen then says so. */
  const [confirmed, setConfirmed] = useState<string | null>(null);
  useEffect(() => {
    // Fails soft on purpose: the refusal is written first (forgetAccount), so nothing opens from this account's cache even if
    // clearing failed; the next start tries again. Not cancelled when the notice is left: an erased account's data still goes.
    if (refusedUser)
      void forgetRefused(refusedUser, refusedErased).then((erased) => {
        if (!erased) return;
        setConfirmed(refusedUser);
        // The member may have left the notice before the answer: told now if nobody is signed in.
        if (!refusedErased) tell(refusedUser);
      });
  }, [refusedUser, refusedErased, tell]);

  // Once a launch, after the start is decided and never awaited by it: what an earlier refusal left unfinished. A member not
  // yet told is told from the phone's own record; a refusal the server had not confirmed is asked about again.
  const retried = useRef(false);
  const started = state.phase !== 'starting';
  useEffect(() => {
    if (!started || retried.current) return;
    retried.current = true;
    const told = (userId: string | null) => {
      if (userId) tell(userId);
    };
    void untoldErasure().then(told);
    // An account the phone holds a sign-in for is the server’s to decide: an old record never clears it.
    const signedIn = (userId: string) => known.current === userId || unopened.current === userId;
    void retryPendingErasures(signedIn).then(told);
    void owedAccounts().then(clearFor);
  }, [started, tell, clearFor]);

  const shown: AccountSession =
    state.phase === 'refused' && state.userId !== null && state.userId === confirmed
      ? { ...state, erased: true }
      : state;
  // Written only once the erased notice is on screen: until then the record keeps it to be told, a killed app included.
  const toldUser =
    shown.phase === 'refused' && shown.erased === true ? (shown.userId ?? shown.gone) : undefined;
  useEffect(() => {
    if (!toldUser) return;
    return whenInFront(() => void noteErasureTold(toldUser));
  }, [toldUser]);

  return {
    state: shown,
    dismissRefusal: useCallback(() => setState({ phase: 'signed_out' }), []),
    retry: useCallback(() => {
      setState({ phase: 'starting' });
      setAttempt((n) => n + 1);
    }, []),
    refuse: useCallback(
      (userId: string, erased?: boolean) => refusing.current?.(userId, erased),
      [],
    ),
  };
}

/**
 * Runs `seen` when the app is in front: a notice drawn while it is in the background (a sign-in tab, another app) has not
 * been seen. Returns the cleanup, so a notice replaced before that is never counted.
 */
function whenInFront(seen: () => void): (() => void) | undefined {
  if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') {
    seen();
    return undefined;
  }
  const subscription = AppState.addEventListener('change', (next) => {
    if (next !== 'active') return;
    subscription.remove();
    seen();
  });
  return () => subscription.remove();
}

const takeEarly = (attempt: number) => (attempt === 0 ? takeColdStart() : null);

/** The account's status from the server: only an account that is disabled or being deleted is refused. */
async function accountCheck(userId: string, isWanted: () => boolean): Promise<'ok' | 'refused'> {
  const snapshot = await loadAccountSnapshot({ userId, emailVerified: true });
  const { accountStatus, profile } = snapshot.state;
  // As at the gate: an active account with a profile is not an erased one, so an old record of it goes (PL-11). Active
  // with no readable profile is a ban or revocation in flight.
  // A late answer must not remove what a newer refusal has just written.
  if (accountStatus === 'active' && profile && isWanted()) void forgetErasureRecord(userId);
  return accountStatus === 'disabled' || accountStatus === 'deletion_pending' ? 'refused' : 'ok';
}
