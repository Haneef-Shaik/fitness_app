import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';
import { markStartup } from '@/lib/startup-trace';
import { useMember } from '@/data/MemberProvider';
import { isAuthFailure, loadAcceptedConsent, loadGymAccess } from './access';
import type { GymAccess, Source } from './deep-link';
import { takeShellAccess } from './access-prefetch';
import { GYM_PILOT_ENABLED } from './gym-pilot';
import type { ConsentPurpose, Entitlement } from './routes';
import type { GymTabState } from './workspace';

export interface ShellValue {
  readonly userId: string;
  readonly gyms: Source<GymAccess>;
  readonly consent: Source<ReadonlySet<ConsentPurpose>>;
  /**
   * Entitlements have no source until the paywall lands (S6), so they read as unavailable and any route that
   * names one is denied (fail closed) rather than opened by default.
   */
  readonly entitlements: Source<ReadonlySet<Entitlement>>;
  readonly gymTab: GymTabState;
  readonly gymPilotEnabled: boolean;
  /** The gym whose staff workspace the member is in, or null for the personal one. Not rendered from. */
  readonly getCurrentGymId: () => string | null;
  readonly setCurrentGymId: (gymId: string | null) => void;
  readonly refresh: () => void;
}

const Context = createContext<ShellValue | null>(null);
const loading = { status: 'loading' } as const;
const unavailable = { status: 'unavailable' } as const;

/**
 * How long a failed refresh may keep the last good gym roles. Past it the roles read as unavailable and gym
 * routes fail closed, so a role revoked while the device is offline does not stand for ever. The server
 * checks the live role on every request regardless (PRD 9: revocation takes effect on the next request).
 */
export const STALE_ACCESS_MS = 5 * 60 * 1000;

/** What the member's Gym tab shows. Unknown (still loading, or unreadable) shows the plain Gym tab, which retries. */
export function gymTabState(pilotEnabled: boolean, gyms: Source<GymAccess>): GymTabState {
  if (!pilotEnabled) return 'hidden';
  if (gyms.status === 'ready' && gyms.value.linked.size === 0) return 'unlinked';
  return 'linked';
}

export function ShellProvider({
  children,
  gymPilotEnabled = GYM_PILOT_ENABLED,
}: PropsWithChildren<{ gymPilotEnabled?: boolean }>) {
  const { profile } = useMember();
  const userId = profile.id;
  const [gyms, setGyms] = useState<Source<GymAccess>>(loading);
  const [consent, setConsent] = useState<Source<ReadonlySet<ConsentPurpose>>>(loading);
  const [generation, setGeneration] = useState(0);
  const gymsVerifiedAt = useRef(0);
  const currentGymId = useRef<string | null>(null);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);
  const getCurrentGymId = useCallback(() => currentGymId.current, []);
  const setCurrentGymId = useCallback((gymId: string | null) => {
    currentGymId.current = gymId;
  }, []);

  useEffect(() => {
    let active = true;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    // The first look may be the one asked for early, beside the account check; any later look asks again.
    const early = generation === 0 ? takeShellAccess(userId) : null;
    void (early?.gyms ?? loadGymAccess(userId)).then(
      (value) => {
        if (!active) return;
        gymsVerifiedAt.current = Date.now();
        markStartup('gyms-ready');
        setGyms({ status: 'ready', value });
      },
      (error: unknown) => {
        if (!active) return;
        // Keep the last good roles through a flaky connection, for a short while, and never past an auth failure.
        const age = Date.now() - gymsVerifiedAt.current;
        const keep = age < STALE_ACCESS_MS && !isAuthFailure(error);
        setGyms((previous) => (previous.status === 'ready' && keep ? previous : unavailable));
        // Nothing else would look again while the app stays open and offline, so the grace ends on a timer.
        if (keep) expiry = setTimeout(() => setGyms(unavailable), STALE_ACCESS_MS - age);
      },
    );
    void (early?.consent ?? loadAcceptedConsent()).then(
      (value) => active && setConsent({ status: 'ready', value }),
      // Consent is never carried across a failure: a withdrawal must not be masked by an old acceptance.
      () => active && setConsent(unavailable),
    );
    return () => {
      active = false;
      clearTimeout(expiry);
    };
  }, [userId, generation]);

  // A role revoked on the server takes effect on the next request (PRD 9): look again when the app returns.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const value = useMemo<ShellValue>(
    () => ({
      userId,
      gyms,
      consent,
      entitlements: unavailable,
      gymTab: gymTabState(gymPilotEnabled, gyms),
      gymPilotEnabled,
      getCurrentGymId,
      setCurrentGymId,
      refresh,
    }),
    [userId, gyms, consent, gymPilotEnabled, getCurrentGymId, setCurrentGymId, refresh],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useShell(): ShellValue {
  const value = useContext(Context);
  if (!value) throw new Error('Shell is unavailable outside ShellProvider');
  return value;
}
