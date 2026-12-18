import type { ComponentProps } from 'react';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';

/** Text drawn on an accent or tonal `Card`: the ink that pair is checked to read at (docs/22 §4), never the surface ink. */
export function Ink({
  on,
  style,
  ...props
}: ComponentProps<typeof AppText> & { on: 'accent' | 'tonal' }) {
  const { theme } = useTheme();
  const color =
    on === 'accent' ? theme.colors.onPrimaryContainer : theme.colors.onSecondaryContainer;
  return <AppText {...props} style={[{ color }, style]} />;
}
