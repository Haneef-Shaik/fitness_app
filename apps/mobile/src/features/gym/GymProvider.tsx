import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { loadGym, type Gym, type GymPlan } from '@/data/gym-api';
import { t } from '@/lib/i18n';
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

function Centered({ children }: PropsWithChildren) {
  return <Screen>{children}</Screen>;
}

/**
 * Loads one gym for the screens under `/gym/[gymId]`. The role is the shell's (`useShell`), so the gate, the
 * tabs and every screen read one answer, and a role revoked while a screen is open drops it on the next render:
 * a staff screen is never shown to an account that no longer holds a staff role there.
 */
export function GymProvider({ children }: PropsWithChildren) {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const { gyms, refresh: refreshAccess } = useShell();
  const router = useRouter();
  const [data, setData] = useState<GymData | null>(null);
  const [failure, setFailure] = useState<GymFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  const role = gyms.status === 'ready' ? gymRoleFor(gyms.value, gymId) : null;
  const hasRole = role !== null;
  const fetchData = useCallback(async (): Promise<GymData> => loadGym(gymId), [gymId]);
  const refresh = useCallback(async () => {
    setData(await fetchData());
    setFailure(null);
  }, [fetchData]);
  useEffect(() => {
    // No role here, no request: an account with no access never asks the server for the gym.
    if (!hasRole) return;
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
  }, [fetchData, gymId, hasRole, attempt]);

  const value = useMemo<GymContextValue | null>(
    () => (data && role ? { ...data, role, can: (action) => canDo(role, action), refresh } : null),
    [data, role, refresh],
  );

  if (gyms.status === 'loading') {
    return (
      <Centered>
        <StatePanel kind="loading" title={t('loadingData')} />
      </Centered>
    );
  }
  if (gyms.status === 'unavailable') {
    return (
      <Centered>
        <ErrorState referenceId={`gym-access:${gymId}`} onRetry={refreshAccess} />
      </Centered>
    );
  }
  if (!role) {
    return (
      <Centered>
        <StatePanel
          kind="unauthorized"
          title={t('gymUnavailableTitle')}
          body={t('gymUnavailableBody')}
          action={{ label: t('goToToday'), onPress: () => router.replace('/today') }}
        />
      </Centered>
    );
  }
  if (failure && failure.gymId === gymId) {
    return (
      <Centered>
        <ErrorState
          referenceId={failure.referenceId}
          error={failure.error}
          onRetry={() => {
            setFailure(null);
            setData(null);
            setAttempt((n) => n + 1);
          }}
        />
      </Centered>
    );
  }
  if (!value || value.gym.id.toLowerCase() !== gymId.toLowerCase()) {
    return (
      <Centered>
        <StatePanel kind="loading" title={t('loadingData')} />
      </Centered>
    );
  }
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useGym(): GymContextValue {
  const gym = useContext(Context);
  if (!gym) throw new Error('Gym workspace unavailable');
  return gym;
}
