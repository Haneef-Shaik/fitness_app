import { View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Icon, ListRow, StatePanel } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { CachedContent } from './CachedContent';
import { safeDateTime } from './safe-date-time';
import { supportReference } from './support-reference';
import type { CorrectionRefusal } from '@/data/correction';
import {
  canApplyCorrection,
  canKeepMine,
  refusalCopy,
  reviewReason,
  type ReviewReason,
} from './sync-review';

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
  /**
   * Keep the server's version of a conflict or rejection (SC-1, MB-3 `discardLocal`). With it, each
   * item under review shows Keep server; the caller confirms before acting, because it drops local work.
   */
  onKeepServer?: (id: string) => void;
  /** Send the member's version again (MB-3 `retryOperation`); offered only where that can succeed (`canKeepMine`). */
  onKeepMine?: (id: string) => void;
  /**
   * Write the member's version again on the server's current revision (SC-1.review, MB-3.merge `applyAsCorrection`); offered
   * for a stale set edit, set delete, finish or workout update (`canApplyCorrection`). The caller confirms it first.
   */
  onApplyCorrection?: (id: string) => void;
  /** Items whose correction the store refused, with the reason: they show the reason and Keep server only. */
  refusals?: Readonly<Record<string, CorrectionRefusal>>;
  /** Items with a decision in flight: their buttons are busy and do nothing. */
  busyIds?: ReadonlySet<string>;
}

const reasonCopy: Record<ReviewReason, CopyKey> = {
  anotherActive: 'syncReviewAnotherActive',
  correctable: 'syncReviewCorrectable',
  changed: 'syncReviewChanged',
  rejected: 'syncReviewRejected',
};

type ReviewStatus = 'conflict' | 'rejected';

interface ReviewHandlers {
  onKeepServer: (id: string) => void;
  onKeepMine: ((id: string) => void) | undefined;
  onApplyCorrection: ((id: string) => void) | undefined;
  refusals: Readonly<Record<string, CorrectionRefusal>> | undefined;
  busyIds: ReadonlySet<string> | undefined;
}

/**
 * The decision for one item under review: why, then Keep mine or Apply as correction (only where they can work) and
 * Keep server. A correction the store refused says why and leaves Keep server only. Without a handler for a choice
 * the screen falls back to the plain "changed" sentence, so it never promises what it cannot do.
 */
function ReviewActions({
  item,
  onKeepServer,
  onKeepMine,
  onApplyCorrection,
  refusals,
  busyIds,
}: { item: SyncItem & { status: ReviewStatus } } & ReviewHandlers) {
  const { theme } = useTheme();
  const mine = canKeepMine(item) && !!onKeepMine;
  const refusal = refusals?.[item.id];
  const correction = canApplyCorrection(item) && !!onApplyCorrection && !refusal;
  const busy = busyIds?.has(item.id) ?? false;
  const reason = reviewReason(item);
  const sentence = refusal
    ? refusalCopy(refusal)
    : reasonCopy[reason === 'correctable' && !onApplyCorrection ? 'changed' : reason];
  return (
    <View
      testID={`review-${item.id}`}
      style={{ gap: theme.spacing.sm, paddingHorizontal: theme.spacing.lg }}
    >
      <AppText
        variant="bodyMedium"
        {...(refusal ? { accessibilityLiveRegion: 'polite' as const } : {})}
      >
        {t(sentence)}
      </AppText>
      {!mine && !correction && !refusal && (
        <AppText variant="caption" tone="muted">
          {t('syncReviewNoKeepMine')}
        </AppText>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {mine && (
          <AppButton
            label={t('syncKeepMine')}
            loading={busy}
            onPress={() => onKeepMine?.(item.id)}
          />
        )}
        {correction && (
          <AppButton
            label={t('syncApplyCorrection')}
            loading={busy}
            onPress={() => onApplyCorrection?.(item.id)}
          />
        )}
        <AppButton
          label={t('syncKeepServer')}
          variant="secondary"
          disabled={busy}
          onPress={() => onKeepServer(item.id)}
        />
      </View>
    </View>
  );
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
  onKeepServer,
  ...handlers
}: {
  item: SyncItem & { status: Exclude<SyncStatus, 'synced'> };
  timeZone: string;
  onReview: ((id: string) => void) | undefined;
  onKeepServer: ((id: string) => void) | undefined;
} & Omit<ReviewHandlers, 'onKeepServer'>) {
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
      {attention && onKeepServer && (
        <ReviewActions
          item={item as SyncItem & { status: ReviewStatus }}
          onKeepServer={onKeepServer}
          {...handlers}
        />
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
  onKeepServer,
  onKeepMine,
  onApplyCorrection,
  refusals,
  busyIds,
}: SyncCentreProps) {
  const { theme } = useTheme();
  const waiting = items.filter(
    (item): item is SyncItem & { status: Exclude<SyncStatus, 'synced'> } =>
      item.status !== 'synced',
  );
  return (
    <View style={{ gap: theme.spacing.md }}>
      {waiting.length > 0 && <AppButton label={t('syncNow')} loading={syncing} onPress={onSync} />}
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={lastUpdated}
        timeZone={timeZone}
      >
        {waiting.length === 0 ? (
          <>
            <StatePanel kind="empty" icon="check_circle" title={t('emptySync')} />
            <AppButton
              label={t('syncCheck')}
              variant="secondary"
              loading={syncing}
              onPress={onSync}
            />
          </>
        ) : (
          waiting.map((item) => (
            <SyncRow
              key={item.id}
              item={item}
              timeZone={timeZone}
              onReview={onReview}
              onKeepServer={onKeepServer}
              onKeepMine={onKeepMine}
              onApplyCorrection={onApplyCorrection}
              refusals={refusals}
              busyIds={busyIds}
            />
          ))
        )}
      </CachedContent>
    </View>
  );
}
