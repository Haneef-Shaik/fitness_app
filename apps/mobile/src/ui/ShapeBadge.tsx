import { View } from 'react-native';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';
import { MomentumAsset } from './MomentumAsset';

/** The Momentum shapes the kit draws (docs/22 §3 page 01); `circle` is the plain full radius. */
export const badgeShapes = {
  cookie12: 'imgCookie12',
  cookie9: 'imgCookie9',
  clover4: 'imgClover4',
  circle: null,
} as const;
export type BadgeShape = keyof typeof badgeShapes;

export type BadgeTone = 'accent' | 'tonal' | 'neutral' | 'coach';

/** The fill and the ink drawn on it, per tone; contrast.test.ts pins each pair. */
export const badgeColors = {
  accent: { fill: 'primaryContainer', ink: 'onPrimaryContainer' },
  tonal: { fill: 'secondaryContainer', ink: 'onSecondaryContainer' },
  neutral: { fill: 'surfaceHighest', ink: 'onSurface' },
  coach: { fill: 'coachContainer', ink: 'coachInk' },
} as const satisfies Record<BadgeTone, { fill: ColorRole; ink: ColorRole }>;

export interface ShapeBadgeProps {
  icon: IconName;
  shape?: BadgeShape;
  tone?: BadgeTone;
  /** Side in dp; the theme's `badge` (48) by default. */
  size?: number;
  /** What the badge means, from `t()`, when no text beside it says so; otherwise it is decorative. */
  label?: string;
  testID?: string;
}

/** An icon on an expressive Momentum shape: the exercise badge, the logged check, the coach mark. */
export function ShapeBadge({
  icon,
  shape = 'cookie12',
  tone = 'accent',
  size,
  label,
  testID,
}: ShapeBadgeProps) {
  const { theme } = useTheme();
  const side = size ?? theme.dimensions.badge;
  const { fill, ink } = badgeColors[tone];
  const asset = badgeShapes[shape];
  const meaning = label
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label }
    : {
        accessible: false,
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants' as const,
      };
  return (
    <View
      {...meaning}
      testID={testID}
      style={{
        width: side,
        height: side,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: asset ? 0 : theme.radius.full,
        backgroundColor: asset ? undefined : theme.colors[fill],
      }}
    >
      {asset && (
        <View style={{ position: 'absolute' }}>
          <MomentumAsset name={asset} size={side} tint={theme.colors[fill]} solid />
        </View>
      )}
      <Icon name={icon} role={ink} size={Math.round(side / 2)} />
    </View>
  );
}
