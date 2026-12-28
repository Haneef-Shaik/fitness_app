import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';
import { LARGE_TEXT } from '@/ui/large-text';

/** Actions of equal weight on one line: they share its width, and stack at large text. */
export function SideButtons({ children }: { readonly children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
      {children}
    </View>
  );
}

/**
 * One of them. The words are short because the card around them says who it is about; `name` is the whole of it for a screen
 * reader, and holds the visible words.
 */
export function SideButton(props: {
  readonly label: string;
  readonly name?: string;
  readonly kind?: 'tonal' | 'outline';
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  const { theme, fontScale } = useTheme();
  const { colors, dimensions, spacing } = theme;
  const press = usePressScale();
  const disabled = props.disabled ?? false;
  const outline = props.kind === 'outline';
  const ink = disabled
    ? colors.onSurfaceVariant
    : outline
      ? colors.onSurface
      : colors.onSecondaryContainer;
  const fill = disabled ? colors.surfaceHigh : colors.secondaryContainer;
  return (
    <Animated.View
      style={[{ flexGrow: 1, flexBasis: fontScale >= LARGE_TEXT ? '100%' : 0 }, press.style]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.name ?? props.label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={props.onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={{
          flexGrow: 1,
          minHeight: dimensions.buttonHeight,
          minWidth: dimensions.touchTarget,
          alignItems: 'center',
          justifyContent: 'center',
          paddingVertical: spacing.sm,
          paddingHorizontal: spacing.md,
          borderRadius: theme.radius.full,
          borderWidth: dimensions.focusRing,
          borderColor: outline ? colors.outline : fill,
          ...(outline ? {} : { backgroundColor: fill }),
        }}
      >
        <AppText variant="label" style={{ color: ink, textAlign: 'center' }}>
          {props.label}
        </AppText>
      </Pressable>
    </Animated.View>
  );
}
