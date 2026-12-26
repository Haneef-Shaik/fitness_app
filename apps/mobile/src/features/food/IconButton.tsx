import { Pressable, View } from 'react-native';
import { useTheme } from '@/theme';
import { Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';

/** A round button of one icon, for a control repeated on a row. The label is what a screen reader says it does. */
export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  flip = false,
  filled = true,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  /** Turns the icon upside down: the icon face has a down arrow and no up arrow. */
  readonly flip?: boolean;
  readonly filled?: boolean;
}) {
  const { theme } = useTheme();
  const { colors, dimensions, radius } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: dimensions.touchTarget,
        minWidth: dimensions.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.full,
        backgroundColor:
          pressed && !disabled
            ? colors.surfaceHighest
            : filled && !disabled
              ? colors.surfaceHigh
              : 'transparent',
      })}
    >
      <View style={flip ? { transform: [{ rotate: '180deg' }] } : undefined}>
        <Icon name={icon} role={disabled ? 'outline' : 'onSurface'} size={dimensions.icon} />
      </View>
    </Pressable>
  );
}
