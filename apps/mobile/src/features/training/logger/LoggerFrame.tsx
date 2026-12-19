import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { useKeyboardScroll } from '@/ui/keyboard';
import { AppText, Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import type { SyncLine } from './logger-model';

/**
 * The logger's frame (docs/22 E-03, E-04): a compact header, the scrolling content, and the one
 * primary action pinned in the thumb zone, so Log set is always under the thumb.
 */
export function LoggerFrame({
  header,
  footer,
  children,
}: PropsWithChildren<{ header: ReactNode; footer?: ReactNode }>) {
  const { theme } = useTheme();
  const { scrollProps, bottomRoom } = useKeyboardScroll();
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      edges={['top', 'right', 'bottom', 'left']}
    >
      <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
        {header}
      </View>
      <ScrollView
        {...scrollProps}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: bottomRoom }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: theme.dimensions.contentMaxWidth,
            alignSelf: 'center',
            padding: theme.spacing.lg,
            gap: theme.spacing.lg,
          }}
        >
          {children}
        </View>
      </ScrollView>
      {footer && (
        <View
          style={{
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.lg,
            paddingTop: theme.spacing.sm,
            gap: theme.spacing.sm,
          }}
        >
          {footer}
        </View>
      )}
    </SafeAreaView>
  );
}

/** A round icon button with a full touch target (the header's back, history and more buttons). */
export function IconButton({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: theme.dimensions.touchTarget,
        minHeight: theme.dimensions.touchTarget,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.surfaceHigh : undefined,
      })}
    >
      <Icon name={icon} role="onSurface" size={theme.dimensions.icon} />
    </Pressable>
  );
}

const lineCopy = {
  review: 'loggerSyncReview',
  offline: 'loggerSyncOffline',
  syncing: 'loggerSyncSyncing',
  durable: 'loggerSyncDurable',
  pending: 'loggerSyncPending',
  synced: 'loggerSyncSynced',
} as const;

const lineIcon: Record<SyncLine, IconName> = {
  review: 'warning',
  offline: 'cloud_off',
  syncing: 'sync',
  durable: 'check',
  pending: 'sync',
  synced: 'check_circle',
};

/**
 * The workout's sync state in words (PRD 19.3: pending, durable, synced or rejected). A review links to
 * the sync centre; it never blocks logging or Finish.
 */
export function SyncLineView({ line, onReview }: { line: SyncLine; onReview: () => void }) {
  const { theme } = useTheme();
  const review = line === 'review';
  return (
    <View
      testID={`sync-line-${line}`}
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        padding: review ? theme.spacing.md : theme.spacing.none,
        borderRadius: theme.radius.lg,
        backgroundColor: review ? theme.colors.errorContainer : undefined,
      }}
    >
      <Icon
        name={lineIcon[line]}
        role={review ? 'onErrorContainer' : 'onSurfaceVariant'}
        size={theme.dimensions.iconSmall}
      />
      <AppText
        variant="caption"
        tone={review ? 'default' : 'muted'}
        style={[{ flex: 1 }, review ? { color: theme.colors.onErrorContainer } : null]}
      >
        {t(lineCopy[line])}
      </AppText>
      {review && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('loggerSyncReviewAction')}
          onPress={onReview}
          style={{
            minHeight: theme.dimensions.touchTarget,
            justifyContent: 'center',
            paddingHorizontal: theme.spacing.sm,
          }}
        >
          <AppText variant="label" style={{ color: theme.colors.onErrorContainer }}>
            {t('loggerSyncReviewAction')}
          </AppText>
        </Pressable>
      )}
    </View>
  );
}
