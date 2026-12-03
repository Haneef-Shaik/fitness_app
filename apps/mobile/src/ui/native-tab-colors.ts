import type { ThemeColors } from '@/theme/types';

/**
 * Colours for a NativeTabs bar, all from Momentum roles (Figma page 02): the selected tab sits on a
 * secondaryContainer pill with its icon in onSecondaryContainer; other icons are onSurfaceVariant on the
 * surfaceContainer bar. Without `indicatorColor` Android draws Material's default lavender pill.
 */
export function nativeTabColors(colors: ThemeColors) {
  return {
    backgroundColor: colors.surfaceContainer,
    tintColor: colors.primary,
    indicatorColor: colors.secondaryContainer,
    rippleColor: colors.secondaryContainer,
    iconColor: { default: colors.onSurfaceVariant, selected: colors.onSecondaryContainer },
  };
}
