import { Pressable, View } from 'react-native';
import { Rise } from '@/motion';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { AppText } from './AppText';
import { useAnnouncement } from './useAnnouncement';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';

export type BannerKind = 'info' | 'success' | 'warning' | 'error' | 'offline';

/** Each kind's icon, fill and ink; every pair reads at 4.5:1 (banner.test.tsx). The icon says the kind as well as the colour. */
export const bannerStyles = {
  info: { icon: 'info', fill: 'surfaceHigh', ink: 'onSurface' },
  success: { icon: 'check_circle', fill: 'secondaryContainer', ink: 'onSecondaryContainer' },
  warning: { icon: 'warning', fill: 'dataGoldContainer', ink: 'onDataGoldContainer' },
  error: { icon: 'error', fill: 'errorContainer', ink: 'onErrorContainer' },
  offline: { icon: 'cloud_off', fill: 'dataStreakContainer', ink: 'dataStreak' },
} as const satisfies Record<BannerKind, { icon: IconName; fill: ColorRole; ink: ColorRole }>;

export interface BannerProps {
  kind: BannerKind;
  /** The text of the banner, from `t()`. */
  message: string;
  title?: string;
  /** A text button on the banner (for example "Try again"). Give both, or neither. */
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  /** Names the dismiss control, from `t()`. Give both, or neither. */
  dismissLabel?: string;
  onDismiss?: () => void;
  testID?: string | undefined;
}

/**
 * An inline banner (set logged, offline, sync trouble, maintenance): a tonal card with an icon, words
 * and at most one text action. Errors and warnings interrupt a screen reader; the rest speak politely.
 * It drops in on the spatial spring, and is simply there with Reduce Motion.
 */
export function Banner({
  kind,
  message,
  title,
  actionLabel,
  onAction,
  dismissLabel,
  onDismiss,
  testID,
}: BannerProps) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  const style = bannerStyles[kind];
  const urgent = kind === 'error' || kind === 'warning';
  useAnnouncement(urgent ? [title, message].filter(Boolean).join('. ') : null);
  return (
    <Rise>
      <View
        testID={testID}
        accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: spacing.md,
          padding: spacing.lg,
          borderRadius: radius.card,
          backgroundColor: colors[style.fill],
        }}
      >
        <Icon name={style.icon} role={style.ink} size={dimensions.icon} />
        <View style={{ flex: 1, gap: spacing.xs }}>
          {!!title && (
            <AppText variant="titleSmall" style={{ color: colors[style.ink] }}>
              {title}
            </AppText>
          )}
          <AppText
            accessibilityRole={urgent ? 'alert' : undefined}
            style={{ color: colors[style.ink] }}
          >
            {message}
          </AppText>
          {!!actionLabel && !!onAction && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              onPress={onAction}
              style={{
                minHeight: dimensions.touchTarget,
                minWidth: dimensions.touchTarget,
                justifyContent: 'center',
              }}
            >
              <AppText
                variant="labelLargeEmphasized"
                style={{ color: colors[style.ink], textDecorationLine: 'underline' }}
              >
                {actionLabel}
              </AppText>
            </Pressable>
          )}
        </View>
        {!!dismissLabel && !!onDismiss && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={dismissLabel}
            onPress={onDismiss}
            style={{
              minHeight: dimensions.touchTarget,
              minWidth: dimensions.touchTarget,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="close" role={style.ink} size={dimensions.icon} />
          </Pressable>
        )}
      </View>
    </Rise>
  );
}
