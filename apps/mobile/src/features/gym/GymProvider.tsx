import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type PropsWithChildren,
  type ReactElement,
} from 'react';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { loadGym, type Gym, type GymPlan } from '@/data/gym-api';
import { t } from '@/lib/i18n';
import { linkedMemberId } from '@/shell/linked-member';
import { canDo, type StaffAction } from '@/shell/staff-actions';
import { useShell } from '@/shell/ShellProvider';
import { ErrorState } from '@/states/ErrorState';
import { Screen, StatePanel } from '@/ui';
import { gymRoleFor, type GymRole } from './roles';

interface GymData {
  readonly gym: Gym;
  readonly plans: GymPlan[];
}
interface GymFailure {
  /** The gym it was for: a failure of another gym is never shown for this one. */
  readonly gymId: string;
  readonly error: unknown;
  /** Opaque, made when the failure happened: the support reference hashes it, never the message. */
  readonly referenceId: string;
}
interface GymContextValue extends GymData {
  /** The role the route gate admitted this route on (the shell's own access data), never read a second time. */
  readonly role: GymRole;
  /** Whether the role may take a staff action. A screen renders what it returns false for as absent. */
  readonly can: (action: StaffAction) => boolean;
  readonly refresh: () => Promise<void>;
}
const Context = createContext<GymContextValue | null>(null);

/** What a screen behind the gym shows instead of itself while the gym cannot be given to it. */
interface Gate {
  readonly held: ReactElement | null;
  /** Whether the server has confirmed a staff role in this gym. */
  readonly staff: boolean;
  /** Says that a screen needing the gym's data is open, so that it is loaded. */
  readonly demand: () => void;
}
const GateContext = createContext<Gate | null>(null);

/**
 * The screens a linked member opens that read nothing from the gym's own tables (`my_gym_card_v1` and the outbox give them all
 * they draw). They never wait for `loadGym`, and an offline cold start opens them on the links kept on this phone (G19.app).
 */
const MEMBER_SCREENS: ReadonlySet<string> = new Set(['card', 'checkin', 'permissions']);

/** The staff tab bar's own route in the gym's stack. */
const STAFF_TABS = '(tabs)';

/**
 * Loads one gym for the screens under `/gym/[gymId]`, once a screen that needs it is open (`GymScreenGate`). The role is the
 * shell's (`useShell`), so the gate, the tabs and every screen read one answer, and a role revoked while a screen is open drops
 * it on the next render: a staff screen is never shown to an account that no longer holds a staff role there. This never holds
 * the navigator back; it only hands each screen's gate what to show in its place.
 */
export function GymLoader({ children }: PropsWithChildren) {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const { gyms, refresh: refreshAccess } = useShell();
  const router = useRouter();
  const [data, setData] = useState<GymData | null>(null);
  const [failure, setFailure] = useState<GymFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [demanded, setDemanded] = useState(false);
  const demand = useCallback(() => setDemanded(true), []);

  const role = gyms.status === 'ready' ? gymRoleFor(gyms.value, gymId) : null;
  const hasRole = role !== null;
  const fetchData = useCallback(async (): Promise<GymData> => loadGym(gymId), [gymId]);
  const refresh = useCallback(async () => {
    setData(await fetchData());
    setFailure(null);
  }, [fetchData]);
  useEffect(() => {
    // No role here, no request: an account with no access never asks the server for the gym.
    if (!hasRole || !demanded) return;
    let active = true;
    void fetchData().then(
      (next) => {
        if (!active) return;
        setData(next);
        setFailure(null);
      },
      (error: unknown) => {
        if (active) setFailure({ gymId, error, referenceId: Crypto.randomUUID() });
      },
    );
    return () => {
      active = false;
    };
  }, [fetchData, gymId, hasRole, demanded, attempt]);

  const value = useMemo<GymContextValue | null>(
    () => (data && role ? { ...data, role, can: (action) => canDo(role, action), refresh } : null),
    [data, role, refresh],
  );

  let held: ReactElement | null = null;
  if (gyms.status === 'loading') {
    held = <StatePanel kind="loading" title={t('loadingData')} />;
  } else if (gyms.status === 'unavailable') {
    held = <ErrorState referenceId={`gym-access:${gymId}`} onRetry={refreshAccess} />;
  } else if (!role) {
    held = (
      <StatePanel
        kind="unauthorized"
        title={t('gymUnavailableTitle')}
        body={t('gymUnavailableBody')}
        action={{ label: t('goToToday'), onPress: () => router.replace('/today') }}
      />
    );
  } else if (failure && failure.gymId === gymId) {
    held = (
      <ErrorState
        referenceId={failure.referenceId}
        error={failure.error}
        onRetry={() => {
          setFailure(null);
          setData(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  } else if (!value || value.gym.id.toLowerCase() !== gymId.toLowerCase()) {
    held = <StatePanel kind="loading" title={t('loadingData')} />;
  }
  const gate: Gate = {
    held: held && <Screen>{held}</Screen>,
    staff: hasRole && role !== 'member',
    demand,
  };
  return (
    <GateContext.Provider value={gate}>
      <Context.Provider value={held ? null : value}>{children}</Context.Provider>
    </GateContext.Provider>
  );
}

/**
 * One screen under `/gym/[gymId]`, named as the navigator names its route. A member's own screen (`MEMBER_SCREENS`) opens at once
 * for a linked member: on the live links when the shell has them, otherwise on the links kept on this phone. A live answer always
 * wins. Every other screen waits for the gym, so no staff screen is ever drawn on anything kept.
 *
 * The staff tab bar mounts as soon as the role is confirmed and each tab waits inside it (`gymTab`): were the bar held back while
 * the gym loads, the router would forget which tab the address names and open the first one.
 */
export function GymScreenGate({
  screen,
  children,
}: PropsWithChildren<{ screen: string | undefined }>) {
  const gate = useContext(GateContext);
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const shell = useShell();
  if (!gate) throw new Error('Gym workspace unavailable');
  const open =
    screen !== undefined && MEMBER_SCREENS.has(screen) && linkedMemberId(shell, gymId) !== null;
  const tabBar = screen === STAFF_TABS && gate.staff;
  const { demand } = gate;
  useEffect(() => {
    if (!open && !tabBar) demand();
  }, [open, tabBar, demand]);
  return open || tabBar ? <>{children}</> : (gate.held ?? <>{children}</>);
}

/** A staff tab that waits for the gym in its own place, so the tab bar and the address stay. */
export function gymTab(Tab: ComponentType) {
  return function GymTab() {
    return (
      <GymScreenGate screen={undefined}>
        <Tab />
      </GymScreenGate>
    );
  };
}

/** The loader and one gate that waits for the gym: what a screen needing it sees. */
export function GymProvider({ children }: PropsWithChildren) {
  return (
    <GymLoader>
      <GymScreenGate screen={undefined}>{children}</GymScreenGate>
    </GymLoader>
  );
}

export function useGym(): GymContextValue {
  const gym = useContext(Context);
  if (!gym) throw new Error('Gym workspace unavailable');
  return gym;
}
