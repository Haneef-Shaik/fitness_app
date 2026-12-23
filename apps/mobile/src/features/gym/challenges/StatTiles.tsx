import { View } from 'react-native';
import { formatNumber, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';

export interface Stat {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

/** Big figures side by side, each read out as one "label: count". They wrap at large text. */
export function StatTiles({ stats }: { readonly stats: readonly Stat[] }) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {stats.map((stat) => (
        <View
          key={stat.key}
          accessible
          accessibilityLabel={tf('chlStat', { label: stat.label, count: stat.count })}
          style={{
            flexGrow: 1,
            // Sized by its figure and words, so a long figure or large text wraps the row instead of splitting a number.
            minWidth: dimensions.buttonHeight,
            alignItems: 'center',
            padding: spacing.md,
            borderRadius: radius.list,
            backgroundColor: colors.surfaceHigh,
          }}
        >
          <AppText variant="number">{formatNumber(stat.count)}</AppText>
          <AppText variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            {stat.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}
