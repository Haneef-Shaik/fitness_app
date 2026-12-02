import { Text, type TextProps } from 'react-native';
import { textStyleFor, useTheme, type TypeVariant } from '@/theme';
import { getCurrentLocale, type Locale } from '@/lib/i18n';

interface AppTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: 'default' | 'muted' | 'accent' | 'error';
  /** The language of this text when it differs from the app's, e.g. a language name in its own script. */
  lang?: Locale;
}

export function AppText({ variant = 'body', tone = 'default', lang, style, allowFontScaling = true, maxFontSizeMultiplier, ...props }: AppTextProps) {
  const { theme, fontScale } = useTheme();
  const color = {
    default: theme.colors.onSurface,
    muted: theme.colors.onSurfaceVariant,
    accent: theme.colors.primary,
    error: theme.colors.error,
  }[tone];
  const script = (lang ?? getCurrentLocale()) === 'hi' ? 'devanagari' : 'latin';
  const type = textStyleFor(theme, variant, script, allowFontScaling ? fontScale : 1, maxFontSizeMultiplier ?? undefined);
  // Not an opt-out of text scaling: `textStyleFor` applies the system text size itself, scaling size and
  // line height together. Native Android 14+ scaling would shrink the line box and clip glyphs.
  return <Text {...props} allowFontScaling={false} style={[type.style, { color }, style]} />;
}
