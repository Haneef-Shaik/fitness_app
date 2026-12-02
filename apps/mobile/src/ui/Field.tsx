import { TextInput, View, type TextInputProps } from 'react-native';
import { getCurrentLocale } from '@/lib/i18n';
import { textStyleFor, useTheme } from '@/theme';
import { AppText } from './AppText';

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  const type = textStyleFor(theme, 'body', getCurrentLocale() === 'hi' ? 'devanagari' : 'latin');
  return <View style={{ gap: spacing.sm }}>
    <AppText variant="label">{label}</AppText>
    <TextInput maxFontSizeMultiplier={type.maxFontSizeMultiplier} {...props} accessibilityLabel={label} placeholderTextColor={colors.onSurfaceVariant} selectionColor={colors.primary}
      style={[type.style, { color: colors.onSurface, backgroundColor: colors.surfaceHigh, borderColor: error ? colors.error : colors.outline, borderWidth: dimensions.border,
        borderRadius: radius.lg, minHeight: dimensions.buttonHeight, padding: spacing.lg }, props.style]} />
    {!!error && <AppText tone="error" accessibilityLiveRegion="polite">{error}</AppText>}
  </View>;
}
