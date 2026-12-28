import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { LARGE_TEXT } from './large-text';
import { SurfaceInk } from './surface-ink';

export interface ListRowProps {
  title: string;
  supporting?: string;
  /** A mark before the text: a `ShapeBadge`, an icon. Decorative unless it says otherwise itself. */
  leading?: ReactNode;
  /** Words after the text (a figure, a status), from `t()` or the data. */
  trailingText?: string;
  /** The row's number, drawn large in the scoreboard face (a record, a total). */
  figure?: string;
  /** Makes the row a button that opens something; a chevron says so. */
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * A list row on the list corner token: a leading mark, title and supporting text, trailing words. A
 * pressable row is one button named by all its words and is at least 56 dp tall. It grows with text, and at large text the trailing
 * words go under the rest.
 */
export function ListRow({
  title,
  supporting,
  leading,
  trailingText,
  figure,
  onPress,
  disabled = false,
  testID,
}: ListRowProps) {
  const { theme, fontScale } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  const press = usePressScale();
  const pressable = !!onPress;
  const ink = disabled ? 'onSurfaceVariant' : 'onSurface';
  const row = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: spacing.md,
    minHeight: dimensions.buttonHeight,
    minWidth: dimensions.touchTarget,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.list,
    backgroundColor: colors.surfaceContainer,
  };
  const trailing = (
    <>
      {!!figure && <AppText variant="numberSmall">{figure}</AppText>}
      {!!trailingText && (
        <AppText variant="label" tone="muted">
          {trailingText}
        </AppText>
      )}
    </>
  );
  // Beside the text, a figure at large text leaves the name a few letters to a line.
  const stacked = fontScale >= LARGE_TEXT;
  const body = (
    <SurfaceInk.Provider value={null}>
      {leading}
      <View testID="list-row-text" style={{ flex: 1, gap: spacing.xs }}>
        <AppText variant="titleMedium" style={{ color: colors[ink] }}>
          {title}
        </AppText>
        {!!supporting && (
          <AppText variant="bodyMedium" tone="muted">
            {supporting}
          </AppText>
        )}
        {stacked && trailing}
      </View>
      {!stacked && trailing}
      {pressable && <Icon name="chevron_right" role="onSurfaceVariant" size={dimensions.icon} />}
    </SurfaceInk.Provider>
  );
  if (!pressable) {
    return (
      <View testID={testID} style={row}>
        {body}
      </View>
    );
  }
  return (
    <Animated.View style={press.style}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={[title, supporting, figure, trailingText].filter(Boolean).join(', ')}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={row}
      >
        {body}
      </Pressable>
    </Animated.View>
  );
}
