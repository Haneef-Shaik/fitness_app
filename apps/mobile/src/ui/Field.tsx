import type { ReactNode } from 'react';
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
  trailing,
  leading,
  ...props
}: TextInputProps & {
  label: string;
  error?: string;
  /** A control drawn inside the field's right end, such as a show-password button; the text keeps clear of it. */
  trailing?: ReactNode;
  /** A decorative icon drawn inside the field's left end, such as a mail glyph; the visible label still names the field. */
  leading?: ReactNode;
}) {
  const {
    theme: { colors, spacing, radius, dimensions },
  } = useTheme();
  const type = useTextStyle('body', { allowFontScaling, maxFontSizeMultiplier });
  // The theme applies the system text size (see AppText); native scaling would clip the line box.
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="label">{label}</AppText>
      <View style={{ justifyContent: 'center' }}>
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
            trailing ? { paddingRight: dimensions.touchTarget + spacing.sm } : null,
            leading !== undefined
              ? { paddingLeft: spacing.lg + dimensions.icon + spacing.md }
              : null,
            props.style,
          ]}
        />
        {leading !== undefined && (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{
              position: 'absolute',
              left: spacing.lg,
              top: 0,
              bottom: 0,
              justifyContent: 'center',
            }}
          >
            {leading}
          </View>
        )}
        {trailing && (
          <View
            style={{
              position: 'absolute',
              right: spacing.xs,
              top: 0,
              bottom: 0,
              justifyContent: 'center',
            }}
          >
            {trailing}
          </View>
        )}
      </View>
      {!!error && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
    </View>
  );
}
