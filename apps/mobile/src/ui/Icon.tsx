import { Text } from 'react-native';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { iconFontFile } from '@/theme/tokens';
import { iconGlyphs, type IconName } from './icon-glyphs';

export interface IconProps {
  name: IconName;
  /** Side in dp; the theme's `icon` (24) by default. Icons do not grow with the text size. */
  size?: number;
  role?: ColorRole;
  /**
   * What the icon means, from `t()`, when nothing beside it says so. Without a label the icon is
   * decorative and hidden from screen readers; the text next to it carries the meaning.
   */
  label?: string;
  testID?: string;
}

/**
 * A Material Symbols Rounded icon (docs/22 §3), drawn by codepoint in the bundled face, so a screen
 * reader never reads the icon's name as text.
 */
export function Icon({ name, size, role = 'onSurface', label, testID }: IconProps) {
  const { theme } = useTheme();
  const side = size ?? theme.dimensions.icon;
  const meaning = label
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label }
    : {
        accessible: false,
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants' as const,
      };
  return (
    <Text
      {...meaning}
      testID={testID}
      allowFontScaling={false}
      style={{
        fontFamily: iconFontFile,
        fontSize: side,
        lineHeight: side,
        width: side,
        height: side,
        textAlign: 'center',
        color: theme.colors[role],
      }}
    >
      {String.fromCodePoint(iconGlyphs[name])}
    </Text>
  );
}
