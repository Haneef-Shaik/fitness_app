import { Pressable } from 'react-native';
import { useTheme } from '@/theme';

/** How much of the screen behind a sheet or dialog still shows through. */
const SCRIM_OPACITY = 0.6;

/**
 * The dimmed ground behind a sheet or dialog, drawn from palette roles (the palette has no black):
 * the dark ink in Light and the near-black surface in Dark. Pressing it dismisses when the surface
 * allows; it is hidden from screen readers, which are given a text control instead.
 */
export function Scrim({ onPress, testID }: { onPress?: () => void; testID?: string }) {
  const { theme } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessible={false}
      importantForAccessibility="no"
      onPress={onPress}
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        opacity: SCRIM_OPACITY,
        backgroundColor: theme.scheme === 'light' ? theme.colors.onSurface : theme.colors.surface,
      }}
    />
  );
}
