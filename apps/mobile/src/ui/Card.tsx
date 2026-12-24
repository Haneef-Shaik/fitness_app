import { View, type ViewProps } from 'react-native';
import { useTheme } from '@/theme';
import type { ColorRole } from '@/theme/roles';
import { SurfaceInk } from './surface-ink';

export type CardTone = 'surface' | 'high' | 'accent' | 'tonal';
/** The corner tokens a card may take (docs/22 §4): list rows 20, cards 28, the hero 32. */
export type CardRadius = 'list' | 'card' | 'hero';

export const cardFill = {
  surface: 'surfaceContainer',
  high: 'surfaceHigh',
  accent: 'primaryContainer',
  tonal: 'secondaryContainer',
} as const satisfies Record<CardTone, ColorRole>;

/** A Momentum card: a filled container on a corner token. It grows with its content (no fixed height). */
export function Card({
  tone = 'surface',
  radius = 'card',
  style,
  ...props
}: ViewProps & { tone?: CardTone; radius?: CardRadius }) {
  const { theme } = useTheme();
  const ink = tone === 'accent' || tone === 'tonal' ? tone : null;
  const card = (
    <View
      {...props}
      style={[
        {
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
          borderRadius: theme.radius[radius],
          backgroundColor: theme.colors[cardFill[tone]],
        },
        style,
      ]}
    />
  );
  return <SurfaceInk.Provider value={ink}>{card}</SurfaceInk.Provider>;
}
