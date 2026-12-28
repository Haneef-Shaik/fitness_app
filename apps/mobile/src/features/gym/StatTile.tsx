import type { ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme';
import { AppText, Card } from '@/ui';

/** The tiles of one screen, two to a line where the figures allow it. */
export function StatTiles({ children }: { readonly children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
      {children}
    </View>
  );
}

/** The characters of a headline figure that fit half a small phone: "₹1,23,456". */
const FITS_HALF = 9;

/** A total; with `onPress` it opens the list behind it. */
export function StatTile(props: {
  readonly label: string;
  readonly value: string;
  readonly onPress?: () => void;
}) {
  const { theme, fontScale } = useTheme();
  // Two even columns; a figure too long for one, or text made large, takes a row of its own instead of breaking in two.
  const size: ViewStyle = {
    flexGrow: 1,
    flexBasis: props.value.length * fontScale > FITS_HALF ? '100%' : '40%',
    maxWidth: '100%',
    minWidth: theme.dimensions.summaryMinWidth,
  };
  const name = `${props.label}, ${props.value}`;
  const body = (
    <Card>
      <AppText variant="caption" tone="muted">
        {props.label}
      </AppText>
      <AppText variant="headline">{props.value}</AppText>
    </Card>
  );
  if (!props.onPress) {
    return (
      <View accessible accessibilityLabel={name} style={size}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={props.onPress}
      style={({ pressed }) => ({ ...size, opacity: pressed ? 0.8 : 1 })}
    >
      {body}
    </Pressable>
  );
}
