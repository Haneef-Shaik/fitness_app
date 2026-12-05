import { View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Icon, ListRow, StatePanel } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { CachedContent } from './CachedContent';
import { safeDateTime } from './safe-date-time';
import { supportReference } from './support-reference';

export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'conflict' | 'rejected';

export interface SyncItem {
  id: string;
  /** The change's internal kind, such as `set.commit`; only its first word is read, to name it. */
  kind: string;
  status: SyncStatus;
  createdAt: string;
  /** Whatever the server said. It is never shown: it can hold raw database text. */
  error?: string | null | undefined;
}

export interface SyncCentreProps {
  items: readonly SyncItem[];
  syncing: boolean;
  offline: boolean;
  /** When the saved data was last fetched, if known. */
  lastUpdated: string | number | Date | null;
  timeZone: string;
  onSync: () => void;
  /** Opens the review for a conflict; without it a conflict row is not pressable. */
  onReview?: (id: string) => void;
}

const kindNames = {
  session: 'syncKindWorkout',
  set: 'syncKindSet',
  programme: 'syncKindProgramme',
  exercise: 'syncKindExercise',
  day: 'syncKindDay',
} as const satisfies Record<string, CopyKey>;

function kindLabel(kind: string): string {
  const group = kind.split('.')[0] ?? '';
  const key = Object.prototype.hasOwnProperty.call(kindNames, group)
    ? kindNames[group as keyof typeof kindNames]
    : 'syncKindOther';
  return t(key);
}

const statusText: Record<Exclude<SyncStatus, 'synced'>, CopyKey> = {
  pending: 'pendingSync',
  syncing: 'pendingSync',
  conflict: 'conflict',
  rejected: 'needsAttention',
};

const statusIcon: Record<Exclude<SyncStatus, 'synced'>, IconName> = {
  pending: 'sync',
  syncing: 'sync',
  conflict: 'warning',
  rejected: 'error',
};

function SyncRow({
  item,
  timeZone,
  onReview,
}: {
  item: SyncItem & { status: Exclude<SyncStatus, 'synced'> };
  timeZone: string;
  onReview: ((id: string) => void) | undefined;
}) {
  const { theme } = useTheme();
  const attention = item.status === 'conflict' || item.status === 'rejected';
  const pressable = item.status === 'conflict' && !!onReview;
  const time = safeDateTime(item.createdAt, timeZone);
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <ListRow
        title={kindLabel(item.kind)}
        supporting={
          time === null ? t(statusText[item.status]) : `${t(statusText[item.status])} · ${time}`
        }
        leading={
          <Icon
            name={statusIcon[item.status]}
            role={attention ? 'error' : 'onSurfaceVariant'}
            size={theme.dimensions.icon}
          />
        }
        {...(pressable ? { onPress: () => onReview?.(item.id) } : {})}
      />
      {item.status === 'rejected' && (
        <AppText
          variant="caption"
          tone="muted"
          selectable
          style={{ paddingHorizontal: theme.spacing.lg }}
        >
          {tf('supportReference', { reference: supportReference(item.id) })}
        </AppText>
      )}
    </View>
  );
}

/**
 * L-02b: what waits to sync, in plain words. Offline keeps the list and says when the data was last
 * updated. A rejected change shows a support reference built from its id, never the server's text.
 */
export function SyncCentre({
  items,
  syncing,
  offline,
  lastUpdated,
  timeZone,
  onSync,
  onReview,
}: SyncCentreProps) {
  const { theme } = useTheme();
  const waiting = items.filter(
    (item): item is SyncItem & { status: Exclude<SyncStatus, 'synced'> } =>
      item.status !== 'synced',
  );
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppButton label={t('syncNow')} loading={syncing} onPress={onSync} />
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={lastUpdated}
        timeZone={timeZone}
      >
        {waiting.length === 0 ? (
          <StatePanel kind="empty" icon="check_circle" title={t('emptySync')} />
        ) : (
          waiting.map((item) => (
            <SyncRow key={item.id} item={item} timeZone={timeZone} onReview={onReview} />
          ))
        )}
      </CachedContent>
    </View>
  );
}
