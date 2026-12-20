import { TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { selectionColor } from './selection';
import { useTextStyle } from './text-style';

export function Field({
  label,
  error,
  allowFontScaling,
  maxFontSizeMultiplier,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const {
    theme: { colors, spacing, radius, dimensions },
  } = useTheme();
  const type = useTextStyle('body', { allowFontScaling, maxFontSizeMultiplier });
  // The theme applies the system text size (see AppText); native scaling would clip the line box.
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="label">{label}</AppText>
      <TextInput
        {...props}
        allowFontScaling={false}
        accessibilityLabel={label}
        placeholderTextColor={colors.onSurfaceVariant}
        selectionColor={selectionColor(colors)}
        style={[
          type,
          {
            color: colors.onSurface,
            backgroundColor: colors.surfaceHigh,
            borderColor: error ? colors.error : colors.outline,
            borderWidth: dimensions.border,
            borderRadius: radius.lg,
            minHeight: dimensions.buttonHeight,
            padding: spacing.lg,
          },
          props.style,
        ]}
      />
      {!!error && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
    </View>
  );
}
