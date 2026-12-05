import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { loadAcceptedConsent, loadGymAccess } from './access';
import type { GymAccess, Source } from './deep-link';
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
  readonly refresh: () => void;
}

const Context = createContext<ShellValue | null>(null);
const loading = { status: 'loading' } as const;
const unavailable = { status: 'unavailable' } as const;

/** What the member's Gym tab shows. Unknown (still loading, or unreadable) shows the plain Gym tab, which retries. */
export function gymTabState(pilotEnabled: boolean, gyms: Source<GymAccess>): GymTabState {
  if (!pilotEnabled) return 'hidden';
  if (gyms.status === 'ready' && gyms.value.linked.size === 0) return 'unlinked';
  return 'linked';
}

/** Keeps the last good value when a refresh fails: a flaky connection must not lock a signed-in member out. */
function settle<T>(previous: Source<T>, next: Source<T>): Source<T> {
  return next.status === 'unavailable' && previous.status === 'ready' ? previous : next;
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
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    void loadGymAccess(userId).then(
      (value) => active && setGyms({ status: 'ready', value }),
      () => active && setGyms((previous) => settle(previous, unavailable)),
    );
    void loadAcceptedConsent().then(
      (value) => active && setConsent({ status: 'ready', value }),
      () => active && setConsent((previous) => settle(previous, unavailable)),
    );
    return () => {
      active = false;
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
      refresh,
    }),
    [userId, gyms, consent, gymPilotEnabled, refresh],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useShell(): ShellValue {
  const value = useContext(Context);
  if (!value) throw new Error('Shell is unavailable outside ShellProvider');
  return value;
}
