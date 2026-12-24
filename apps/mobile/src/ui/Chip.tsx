import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { AppText } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';

export type ChipTone = 'tonal' | 'neutral' | 'accent' | 'coach' | 'streak';

/** The fill and the ink drawn on it, per tone; every pair reads at 4.5:1 (chip.test.ts). */
export const chipColors = {
  tonal: { fill: 'secondaryContainer', ink: 'onSecondaryContainer' },
  neutral: { fill: 'surfaceHighest', ink: 'onSurface' },
  accent: { fill: 'primaryContainer', ink: 'onPrimaryContainer' },
  coach: { fill: 'coachContainer', ink: 'coachInk' },
  streak: { fill: 'dataStreakContainer', ink: 'dataStreak' },
} as const satisfies Record<ChipTone, { fill: ColorRole; ink: ColorRole }>;

export interface ChipProps {
  /** The words on the chip, from `t()`. */
  label: string;
  /** What a screen reader says in place of the label, when the words alone do not say what pressing does. */
  accessibilityLabel?: string;
  tone?: ChipTone;
  icon?: IconName;
  /** Makes the chip a control. Without it the chip only shows information. */
  onPress?: () => void;
  /** With `onPress`: whether the chip is on. The chip is then a checkbox and shows a check when on. */
  selected?: boolean;
  disabled?: boolean;
  testID?: string;
}

/**
 * A tonal chip: a 32 dp pill of words and an optional icon. A chip that can be pressed keeps the pill
 * and takes a 48 dp touch target around it (PRD §23.1). Selected adds a check, not only a fill.
 */
export function Chip({
  label,
  accessibilityLabel = label,
  tone = 'tonal',
  icon,
  onPress,
  selected,
  disabled = false,
  testID,
}: ChipProps) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  const press = usePressScale();
  const on = selected === true;
  const unavailable = disabled;
  const { fill, ink }: { fill: ColorRole; ink: ColorRole } = unavailable
    ? { fill: 'surfaceHigh', ink: 'onSurfaceVariant' }
    : on
      ? chipColors.accent
      : chipColors[tone];
  const shown = on ? 'check' : icon;

  const pill = (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: spacing.xs,
        minHeight: dimensions.chipHeight,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
        borderRadius: radius.full,
        backgroundColor: colors[fill],
      }}
    >
      {shown && <Icon name={shown} role={ink} size={dimensions.iconSmall} />}
      <AppText variant="labelMedium" style={{ color: colors[ink], flexShrink: 1 }}>
        {label}
      </AppText>
    </View>
  );

  if (!onPress) return pill;
  return (
    <Animated.View style={[{ alignSelf: 'flex-start' }, press.style]}>
      <Pressable
        accessibilityRole={selected === undefined ? 'button' : 'checkbox'}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={
          selected === undefined
            ? { disabled: unavailable }
            : { checked: on, disabled: unavailable }
        }
        disabled={unavailable}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={{
          minHeight: dimensions.touchTarget,
          minWidth: dimensions.touchTarget,
          justifyContent: 'center',
        }}
      >
        {pill}
      </Pressable>
    </Animated.View>
  );
}
