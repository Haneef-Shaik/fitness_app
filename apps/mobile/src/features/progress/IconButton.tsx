import { Pressable, View } from 'react-native';
import type { iconGlyphs } from '@/ui/icon-glyphs';
import { useTheme } from '@/theme';
import { Icon } from '@/ui';

/** A 48 dp icon action with a spoken name, for screen headers (Today, Progress, body and goal screens). */
export function IconButton({
  icon,
  label,
  onPress,
  testID,
  flip = false,
}: {
  icon: keyof typeof iconGlyphs;
  label: string;
  onPress: () => void;
  testID?: string;
  /** Turns the glyph upside down, e.g. expand_more as "move up". */
  flip?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={{
        minWidth: theme.dimensions.touchTarget,
        minHeight: theme.dimensions.touchTarget,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceContainer,
      }}
    >
      <View style={flip ? { transform: [{ rotate: '180deg' }] } : undefined}>
        <Icon name={icon} />
      </View>
    </Pressable>
  );
}
