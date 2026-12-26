import { useState, type PropsWithChildren } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Operation } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { cachedState } from '@/features/progress/cached-state';
import { t, tf } from '@/lib/i18n';
import { supportReference } from '@/states/support-reference';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppText, Chip, Header, Screen, StatePanel } from '@/ui';

export interface TrainFrameProps {
  title: string;
  back?: boolean;
  /** What Back does when this screen has a step of its own to return to. */
  onBack?: () => void;
  action?: string | undefined;
  onAction?: (() => void) | undefined;
}

/**
 * The frame of every Train screen (PRD 19.3): the header, then the content under the saved-data banner. Offline, a
 * failed refresh or an expired sign-in say so above the content, which stays; nothing is replaced by a spinner.
 */
export function TrainFrame({
  title,
  back = true,
  onBack,
  action,
  onAction,
  children,
}: PropsWithChildren<TrainFrameProps>) {
  const member = useMember();
  const { theme } = useTheme();
  const [reference] = useState(() => Crypto.randomUUID());
  return (
    <Screen>
      <Header
        title={title}
        back={back}
        {...(onBack ? { onBack } : {})}
        {...(action && onAction ? { action, onAction } : {})}
      />
      <CachedContent {...cachedState(member)}>
        <View style={{ gap: theme.spacing.lg }}>
          {member.error !== null && (
            <AppText variant="caption" tone="muted" selectable>
              {tf('supportReference', { reference: supportReference(reference) })}
            </AppText>
          )}
          {children}
        </View>
      </CachedContent>
    </Screen>
  );
}

/** The record is not in this member's own data (a deleted, foreign or mistyped link): nothing about it is shown. */
export function NotAvailable({ title }: { title?: string }) {
  const router = useRouter();
  return (
    <TrainFrame title={title ?? t('notFound')}>
      <StatePanel
        kind="unauthorized"
        title={t('trainNotAvailableTitle')}
        body={t('trainNotAvailableBody')}
        action={{
          label: t('back'),
          onPress: () => (router.canGoBack() ? router.back() : router.replace('/train')),
        }}
      />
    </TrainFrame>
  );
}

const WAITING: ReadonlySet<Operation['status']> = new Set(['pending', 'syncing']);
const REVIEW: ReadonlySet<Operation['status']> = new Set(['rejected', 'conflict']);

export type Sync = 'synced' | 'pending' | 'review';
/** What the outbox says about one record: waiting to reach the server, in need of review, or settled. */
export function syncOf(operations: readonly Operation[], entityId: string): Sync {
  const own = operations.filter((o) => o.entityId === entityId);
  if (own.some((o) => REVIEW.has(o.status))) return 'review';
  return own.some((o) => WAITING.has(o.status)) ? 'pending' : 'synced';
}

/** The "Saved on this device" or "Needs review" chip of a record the server has not settled yet; nothing when settled. */
export function SyncChip({ sync }: { sync: Sync }) {
  if (sync === 'synced') return null;
  return (
    <Chip
      testID={`sync-${sync}`}
      label={t(sync === 'pending' ? 'trainPending' : 'trainNeedsReview')}
      tone={sync === 'pending' ? 'tonal' : 'neutral'}
      icon={sync === 'pending' ? 'cloud_off' : 'info'}
    />
  );
}
