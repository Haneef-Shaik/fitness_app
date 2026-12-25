import { use, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { AppText } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';
import { SurfaceInk } from './surface-ink';

/** `danger` is for an action that removes or ends something: outlined, with the error ink, never the page's main button. */
export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger';
/** `standard` is 56 dp, a logger secondary action; `logger` is the 96 dp primary action (PRD §19.1). */
export type ButtonSize = 'standard' | 'logger';

/** The fill and ink of an available button, per variant; contrast.test.ts pins each pair. */
export const buttonColors = {
  primary: { fill: 'primaryContainer', ink: 'onPrimaryContainer' },
  secondary: { fill: 'secondaryContainer', ink: 'onSecondaryContainer' },
  outline: { fill: null, ink: 'onSurface' },
  danger: { fill: null, ink: 'error' },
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
  // On a filled card an outline button is drawn in the card's ink, and so is a secondary one on a tonal
  // card, whose fill it would otherwise share. Focus and press fill them, since their resting border is
  // already the ink.
  const surface = use(SurfaceInk);
  const cardInk: ColorRole | null =
    surface === 'accent'
      ? 'onPrimaryContainer'
      : surface === 'tonal'
        ? 'onSecondaryContainer'
        : null;
  const outlineKind = variant === 'outline' || variant === 'danger';
  const cardFill: ColorRole = surface === 'accent' ? 'primaryContainer' : 'secondaryContainer';
  const outlined =
    cardInk !== null && (outlineKind || (surface === 'tonal' && variant === 'secondary'));
  const active = outlined && focused && !unavailable;
  // On the lime card a lime or olive button would vanish or read as off: a filled one inverts to the
  // card's ink.
  const inverted = surface === 'accent' && !outlineKind;
  const fillRole: ColorRole | null = inverted
    ? 'onPrimaryContainer'
    : outlined
      ? active
        ? cardInk
        : null
      : role.fill;
  const inkRole: ColorRole = inverted
    ? 'primaryContainer'
    : outlined
      ? active
        ? cardFill
        : cardInk
      : role.ink;
  // An unfilled button sits on whatever card or surface holds it.
  const background = unavailable ? colors.surfaceHigh : fillRole ? colors[fillRole] : undefined;
  const foreground = unavailable ? colors.onSurfaceVariant : colors[inkRole];
  const rest = fillRole || unavailable ? background : outlined ? colors[cardInk] : colors.outline;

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
          backgroundColor: pressed && outlined ? colors[cardInk] : background,
          // Focus draws the inset border in the label colour, which holds contrast on the fill it sits on in
          // both schemes; `primary` cannot, because Dark draws it in the primary fill's own lime. The ring
          // follows the focus and blur events React Native reports, with no availability gate, so focus
          // reported while disabled or loading shows as onSurfaceVariant on surfaceHigh. RN's JS layer keeps
          // the button focusable and forwards focus there, but RN Android disables the native view, so whether
          // a device gives or keeps focus on an unavailable button is unverified.
          borderColor: focused
            ? foreground
            : pressed
              ? cardInk
                ? colors[cardInk]
                : colors.primary
              : rest,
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
              role={unavailable ? 'onSurfaceVariant' : inkRole}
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
