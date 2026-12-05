import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { AppText } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';

export type ButtonVariant = 'primary' | 'secondary' | 'outline';
/** `standard` is 56 dp, a logger secondary action; `logger` is the 96 dp primary action (PRD §19.1). */
export type ButtonSize = 'standard' | 'logger';

/** The fill and ink of an available button, per variant; contrast.test.ts pins each pair. */
export const buttonColors = {
  primary: { fill: 'primaryContainer', ink: 'onPrimaryContainer' },
  secondary: { fill: 'secondaryContainer', ink: 'onSecondaryContainer' },
  outline: { fill: null, ink: 'onSurface' },
} as const satisfies Record<ButtonVariant, { fill: ColorRole | null; ink: ColorRole }>;

interface AppButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** @deprecated Use `size="logger"`. */
  large?: boolean;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  size,
  large = false,
  icon,
  disabled = false,
  loading = false,
  testID,
}: AppButtonProps) {
  const {
    theme: { colors, radius, spacing, dimensions },
  } = useTheme();
  const press = usePressScale();
  const [focused, setFocused] = useState(false);
  const logger = (size ?? (large ? 'logger' : 'standard')) === 'logger';
  const unavailable = disabled || loading;
  const role = buttonColors[variant];
  // An outline button has no fill: it sits on whatever card or surface holds it.
  const background = unavailable ? colors.surfaceHigh : role.fill ? colors[role.fill] : undefined;
  const foreground = unavailable ? colors.onSurfaceVariant : colors[role.ink];
  const rest = role.fill || unavailable ? background : colors.outline;

  return (
    <Animated.View style={press.style}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: unavailable, busy: loading }}
        disabled={unavailable}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          backgroundColor: background,
          // Focus draws the inset border in the label colour, which holds contrast on the fill it sits on in
          // both schemes; `primary` cannot, because Dark draws it in the primary fill's own lime. The ring
          // follows the focus and blur events React Native reports, with no availability gate, so focus
          // reported while disabled or loading shows as onSurfaceVariant on surfaceHigh. RN's JS layer keeps
          // the button focusable and forwards focus there, but RN Android disables the native view, so whether
          // a device gives or keeps focus on an unavailable button is unverified.
          borderColor: focused ? foreground : pressed ? colors.primary : rest,
          borderWidth: dimensions.focusRing,
          minHeight: logger ? dimensions.loggerButtonHeight : dimensions.buttonHeight,
          minWidth: dimensions.touchTarget,
          borderRadius: radius.full,
          paddingVertical: spacing.lg,
          paddingHorizontal: spacing.xl,
          justifyContent: 'center',
        })}
      >
        <View
          style={{
            flexDirection: 'row',
            gap: spacing.sm,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {loading && <ActivityIndicator accessible={false} color={foreground} />}
          {icon && !loading && (
            <Icon
              name={icon}
              role={unavailable ? 'onSurfaceVariant' : role.ink}
              size={logger ? dimensions.iconLarge : dimensions.icon}
            />
          )}
          <AppText
            variant={logger ? 'titleLarge' : 'label'}
            style={{ color: foreground, flexShrink: 1, textAlign: 'center' }}
          >
            {label}
          </AppText>
        </View>
      </Pressable>
    </Animated.View>
  );
}
