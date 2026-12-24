import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';
import { markStartup } from '@/lib/startup-trace';
import {
  clearLinkedGyms,
  loadLinkedGyms,
  saveLinkedGyms,
  LINKED_KEY,
} from '@/data/gym-linked-cache';
import { removalMark } from '@/data/copy-removals';
import { clearCachedCards } from '@/data/gym-card-cache';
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
  /**
   * The gym links kept on this phone, offered only while the live answer is not there (loading or unreadable), so a member can
   * reach their own card and Check in offline (G19.app). Never a role, and never part of `gyms`. Null or absent: nothing to use.
   */
  readonly cachedLinked?: ReadonlyMap<string, string> | null | undefined;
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
const noSubscription = () => () => {};

/**
 * How long a failed refresh may keep the last good gym roles. Past it the roles read as unavailable and gym
 * routes fail closed, so a role revoked while the device is offline does not stand for ever. The server
 * checks the live role on every request regardless (PRD 9: revocation takes effect on the next request).
 */
export const STALE_ACCESS_MS = 5 * 60 * 1000;

/** What the member's Gym tab shows. Unknown (still loading, or unreadable) shows the plain Gym tab, which retries. */
export function gymTabState(pilotEnabled: boolean, gyms: Source<GymAccess>): GymTabState {
  if (!pilotEnabled) return 'hidden';
  // Staff have a gym too: only an account with neither a link nor a role is asked to join one.
  if (gyms.status === 'ready' && gyms.value.linked.size === 0 && gyms.value.roles.size === 0)
    return 'unlinked';
  return 'linked';
}

export function ShellProvider({
  children,
  gymPilotEnabled = GYM_PILOT_ENABLED,
}: PropsWithChildren<{ gymPilotEnabled?: boolean }>) {
  const { profile, store } = useMember();
  const userId = profile.id;
  // True once an answer refused this session: nothing kept on the phone is offered after that.
  const [refused, setRefused] = useState(false);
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
    // A removal while the read is in flight (a sign-out, a gym left) means its links are not kept again.
    const since = removalMark();
    void (early?.gyms ?? loadGymAccess(userId)).then(
      (value) => {
        if (!active) return;
        gymsVerifiedAt.current = Date.now();
        markStartup('gyms-ready');
        setGyms({ status: 'ready', value });
        setRefused(false);
        // Kept for an offline cold start; a failed write only means that start waits for the network.
        if (store) void saveLinkedGyms(store, value.linked, Date.now, since).catch(() => {});
      },
      (error: unknown) => {
        if (!active) return;
        // Keep the last good roles through a flaky connection, for a short while, and never past an auth failure.
        const age = Date.now() - gymsVerifiedAt.current;
        const authFailed = isAuthFailure(error);
        if (authFailed) {
          setRefused(true);
          if (store) {
            void clearLinkedGyms(store).catch(() => {});
            void clearCachedCards(store).catch(() => {});
          }
        }
        const keep = age < STALE_ACCESS_MS && !authFailed;
        setGyms((previous) => (previous.status === 'ready' && keep ? previous : unavailable));
        // Nothing else would look again while the app stays open and offline, so the grace ends on a timer.
        if (keep) expiry = setTimeout(() => setGyms(unavailable), STALE_ACCESS_MS - age);
      },
    );
    void loadAcceptedConsent().then(
      (value) => active && setConsent({ status: 'ready', value }),
      // Consent is never carried across a failure: a withdrawal must not be masked by an old acceptance.
      () => active && setConsent(unavailable),
    );
    return () => {
      active = false;
      clearTimeout(expiry);
    };
  }, [userId, store, generation]);

  const keptCopy = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    () => store?.getSnapshot().drafts[LINKED_KEY],
  );
  const offerKept = gyms.status !== 'ready' && !refused;
  const cachedLinked = useMemo(
    // Read again whenever the kept copy changes, so a link forgotten on this phone is withdrawn at once, and at each new look
    // (`generation`), so a copy that has grown too old is dropped then.
    () => {
      void generation;
      return offerKept && store && keptCopy != null ? loadLinkedGyms(store) : null;
    },
    [offerKept, store, keptCopy, generation],
  );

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
      cachedLinked,
      consent,
      entitlements: unavailable,
      gymTab: gymTabState(gymPilotEnabled, gyms),
      gymPilotEnabled,
      getCurrentGymId,
      setCurrentGymId,
      refresh,
    }),
    [
      userId,
      gyms,
      cachedLinked,
      consent,
      gymPilotEnabled,
      getCurrentGymId,
      setCurrentGymId,
      refresh,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useShell(): ShellValue {
  const value = useContext(Context);
  if (!value) throw new Error('Shell is unavailable outside ShellProvider');
  return value;
}
