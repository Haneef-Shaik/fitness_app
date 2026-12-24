import { use } from 'react';
import { Text, type TextProps } from 'react-native';
import { useTheme, type TypeVariant } from '@/theme';
import type { Locale } from '@/lib/i18n';
import { SurfaceInk } from './surface-ink';
import { useTextStyle } from './text-style';

interface AppTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: 'default' | 'muted' | 'accent' | 'error';
  /** The language of this text when it differs from the app's, e.g. a language name in its own script. */
  lang?: Locale;
}

export function AppText({
  variant = 'body',
  tone = 'default',
  lang,
  style,
  allowFontScaling,
  maxFontSizeMultiplier,
  ...props
}: AppTextProps) {
  const { theme } = useTheme();
  const surface = use(SurfaceInk);
  // No surface tone, red included, keeps enough contrast on a filled card: every tone takes its ink.
  const filled =
    surface === 'accent'
      ? theme.colors.onPrimaryContainer
      : surface === 'tonal'
        ? theme.colors.onSecondaryContainer
        : null;
  const toned = {
    default: theme.colors.onSurface,
    muted: theme.colors.onSurfaceVariant,
    accent: theme.colors.primary,
    error: theme.colors.error,
  }[tone];
  const color = filled ?? toned;
  const type = useTextStyle(variant, { lang, allowFontScaling, maxFontSizeMultiplier });
  // Not an opt-out of text scaling: `useTextStyle` applies the system text size itself, scaling size and
  // line height together. Native Android 14+ scaling would shrink the line box and clip glyphs.
  return <Text {...props} allowFontScaling={false} style={[type, { color }, style]} />;
}
