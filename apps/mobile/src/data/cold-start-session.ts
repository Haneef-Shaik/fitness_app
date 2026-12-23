import type { Session } from '@supabase/supabase-js';
import { authStorage } from '@/lib/auth-storage';
import { markStartup } from '@/lib/startup-trace';
import { authStorageKey, supabase } from '@/lib/supabase';
import { deviceAdmits } from '@/features/auth/session-actions';
import { identityOf, prefetchAccountSnapshot } from '@/features/auth/snapshot-prefetch';
import { prefetchShellAccess } from '@/shell/access-prefetch';
import { resolveColdStart, type ColdStart } from './cold-start';
import { dropPhoneCopies } from './phone-copies';
import { createEarlyRead } from './early-read';
import { prefetchProfile } from './profile-prefetch';
import { readStoredSession } from './stored-session';

/**
 * Who is signed in, asked from the device's own storage and the auth client. `useAccountSession` used to begin this only when its
 * screen mounted, which is after the fonts and the saved theme and language have loaded; `beginColdStart` begins it as soon as the
 * app's code runs, so that wait is shared with the mounting (QA-3.cold). It is the same call with the same rules (`resolveColdStart`).
 */
export function startColdStart(): Promise<ColdStart> {
  const auth = supabase?.auth;
  if (!auth) return Promise.resolve({ kind: 'signed_out' });
  return resolveColdStart({
    readStored: async () =>
      authStorageKey ? readStoredSession(authStorage, authStorageKey) : null,
    getSession: () => auth.getSession(),
    admits: deviceAdmits,
    now: Date.now,
    lost: (userId) => void dropPhoneCopies(userId).catch(() => undefined),
  });
}

/** What a signed-in start asks at once: the account check, the gym roles and the profile. */
export function warmOnline(session: Session): void {
  prefetchAccountSnapshot(identityOf(session));
  prefetchShellAccess(session.user.id);
  prefetchProfile(session.user.id);
}

// A verdict is not data that can go stale: a refused start has already removed the session, so asking again would say signed out and
// leave the refused account's cache standing (D17). It waits, without an age limit, for the first screen to take it; the reads it
// warms keep their own limit.
const early = createEarlyRead<ColdStart>(Number.POSITIVE_INFINITY);
const KEY = 'cold-start';

/** Begins the cold start now (once), and warms what a signed-in start needs the moment it is known. */
export function beginColdStart(): void {
  if (!supabase) return;
  early.begin(KEY, () =>
    startColdStart().then((result) => {
      markStartup(`cold-start-${result.kind}`);
      if (result.kind === 'online') warmOnline(result.session);
      return result;
    }),
  );
}

/** The cold start begun early, once, if there is a fresh one. */
export const takeColdStart = (): Promise<ColdStart> | null => early.take(KEY);
