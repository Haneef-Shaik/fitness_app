import { useRouter } from 'expo-router';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Screen, StatePanel } from '@/ui';
import type { GymAccess, Source } from './deep-link';
import { useShell } from './ShellProvider';

/** The gym id the member's own card opens for: the first gym they are linked to, in a stable order. */
export function firstLinkedGym(access: GymAccess): string | null {
  return [...access.linked.keys()].sort()[0] ?? null;
}

export interface GymTabViewProps {
  readonly gyms: Source<GymAccess>;
  readonly onRetry: () => void;
  readonly onOpenCard: (gymId: string) => void;
  /** Opens the join screen: enter the invite code the gym sent (G18.app). */
  readonly onJoin: () => void;
}

/**
 * The member's Gym tab (PRD 19.1, DEC-01). Linked members open their gym card; unlinked members get Join gym
 * rather than an empty card, with one control: enter the invite code (the join screen, G18.app).
 */
export function GymTabView({ gyms, onRetry, onOpenCard, onJoin }: GymTabViewProps) {
  if (gyms.status === 'loading') {
    return (
      <Screen>
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  if (gyms.status === 'unavailable') {
    return (
      <Screen>
        <StatePanel
          kind="error"
          title={t('loadFailed')}
          action={{ label: t('retry'), onPress: onRetry }}
        />
      </Screen>
    );
  }
  const gymId = firstLinkedGym(gyms.value);
  if (gymId === null) {
    return (
      <Screen>
        <StatePanel
          kind="empty"
          title={t('joinGym')}
          body={t('joinGymBody')}
          action={{ label: t('joinEnterCode'), onPress: onJoin }}
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <AppText variant="headline" accessibilityRole="header">
        {t('gym')}
      </AppText>
      <AppButton label={t('continue')} onPress={() => onOpenCard(gymId)} />
    </Screen>
  );
}

export function GymTabScreen() {
  const { gyms, refresh } = useShell();
  const router = useRouter();
  return (
    <GymTabView
      gyms={gyms}
      onRetry={refresh}
      onOpenCard={(gymId) => router.push({ pathname: '/gym/[gymId]/card', params: { gymId } })}
      onJoin={() => router.push('/gym-join')}
    />
  );
}
