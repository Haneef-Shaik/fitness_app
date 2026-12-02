import { Text, type TextProps } from 'react-native';
import { textStyleFor, useTheme, type TypeVariant } from '@/theme';
import { getCurrentLocale, type Locale } from '@/lib/i18n';

interface AppTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: 'default' | 'muted' | 'accent' | 'error';
  /** The language of this text when it differs from the app's, e.g. a language name in its own script. */
  lang?: Locale;
}

export function AppText({ variant = 'body', tone = 'default', lang, style, ...props }: AppTextProps) {
  const { theme } = useTheme();
  const color = {
    default: theme.colors.onSurface,
    muted: theme.colors.onSurfaceVariant,
    accent: theme.colors.primary,
    error: theme.colors.error,
  }[tone];
  const script = (lang ?? getCurrentLocale()) === 'hi' ? 'devanagari' : 'latin';
  const type = textStyleFor(theme, variant, script);
  return <Text maxFontSizeMultiplier={type.maxFontSizeMultiplier} {...props} style={[type.style, { color }, style]} />;
}
