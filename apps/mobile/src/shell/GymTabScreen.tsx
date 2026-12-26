import { useRouter } from 'expo-router';
import { GymCard } from '@/features/gym/GymCardScreen';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Screen, ShapeBadge, StatePanel } from '@/ui';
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
  /** Opens the staff side of a gym the account holds a role in. */
  readonly onOpenWorkspace?: (gymId: string) => void;
  /** Opens the join screen: enter the invite code the gym sent (G18.app). */
  readonly onJoin: () => void;
}

/**
 * The member's Gym tab (PRD 19.1, DEC-01). Linked members get the way to their gym card and staff the way to
 * their gym's workspace; only an account with neither is offered Join gym, with one control: enter the invite
 * code (the join screen, G18.app).
 */
export function GymTabView({
  gyms,
  onRetry,
  onOpenCard,
  onOpenWorkspace = () => {},
  onJoin,
}: GymTabViewProps) {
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
  const cardGymId = firstLinkedGym(gyms.value);
  const staffGymId = [...gyms.value.roles.keys()].sort()[0] ?? null;
  if (cardGymId === null && staffGymId === null) {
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
    <GymEntry
      cardGymId={cardGymId}
      staffGymId={staffGymId}
      onOpenCard={onOpenCard}
      onOpenWorkspace={onOpenWorkspace}
    />
  );
}

function GymEntry({
  cardGymId,
  staffGymId = null,
  onOpenCard,
  onOpenWorkspace,
}: {
  readonly cardGymId: string | null;
  readonly staffGymId?: string | null;
  readonly onOpenCard: (gymId: string) => void;
  readonly onOpenWorkspace?: (gymId: string) => void;
}) {
  const { theme } = useTheme();
  return (
    <Screen>
      <AppText variant="headline" accessibilityRole="header">
        {t('gym')}
      </AppText>
      {cardGymId !== null && (
        <Card tone="accent" radius="hero" style={{ padding: theme.spacing.xl }}>
          <ShapeBadge icon="fitness_center" shape="cookie12" tone="neutral" />
          <AppText variant="titleLarge">{t('gymHubMember')}</AppText>
          <AppButton label={t('gymOpenCard')} onPress={() => onOpenCard(cardGymId)} />
        </Card>
      )}
      {staffGymId !== null && (
        <Card radius="hero" style={{ padding: theme.spacing.xl }}>
          <AppText variant="titleLarge">{t('gymHubStaff')}</AppText>
          <AppButton
            label={t('gymOpenWorkspace')}
            variant={cardGymId === null ? 'primary' : 'secondary'}
            onPress={() => onOpenWorkspace?.(staffGymId)}
          />
        </Card>
      )}
    </Screen>
  );
}

/**
 * The gym whose card is the whole tab: an account that is only a member has nothing else here. Staff choose between their card and
 * the gym they run, so they get both ways in; links kept on this phone say nothing of roles, so they too only offer the card.
 */
export function cardOnlyGym(
  gyms: Source<GymAccess>,
  kept: ReadonlyMap<string, string> | null | undefined,
): string | null {
  if (gyms.status === 'ready') return gyms.value.roles.size > 0 ? null : firstLinkedGym(gyms.value);
  return kept ? ([...kept.keys()].sort()[0] ?? null) : null;
}

export function GymTabScreen() {
  const { gyms, cachedLinked, refresh } = useShell();
  const router = useRouter();
  const cardGymId = cardOnlyGym(gyms, cachedLinked);
  if (cardGymId !== null) return <GymCard gymId={cardGymId} />;
  return (
    <GymTabView
      gyms={gyms}
      onRetry={refresh}
      onOpenCard={(gymId) => router.push({ pathname: '/gym/[gymId]/card', params: { gymId } })}
      onOpenWorkspace={(gymId) =>
        router.push({ pathname: '/gym/[gymId]/today', params: { gymId } })
      }
      onJoin={() => router.push('/gym-join')}
    />
  );
}
