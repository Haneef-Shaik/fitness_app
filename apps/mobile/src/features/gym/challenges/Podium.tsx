import { View } from 'react-native';
import { formatNumber, t, tf } from '@/lib/i18n';
import { Rise } from '@/motion/Rise';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import { LARGE_TEXT } from '@/ui/large-text';
import { boardName } from './names';

export interface BoardRow {
  readonly rank: number;
  readonly displayName: string;
  readonly count: number;
  readonly isYou: boolean;
}

const rowLabel = (row: BoardRow) =>
  [
    tf('chlRankRow', { rank: row.rank, name: boardName(row.displayName), count: row.count }),
    row.isYou ? t('chlYou') : null,
  ]
    .filter(Boolean)
    .join(', ');

/** The top three, second, first and third, each stepped by height. Only the member's own step is in the accent (docs/22 N-07). */
function Podium({ rows }: { readonly rows: readonly BoardRow[] }) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  const [first, second, third] = rows;
  const height = { 1: spacing.xxl, 2: spacing.xl, 3: spacing.md } as Record<number, number>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm }}>
      {[second, first, third].map((row, position) => {
        if (!row) return null;
        const ink = row.isYou ? colors.onPrimaryContainer : colors.onSurface;
        return (
          <Rise key={row.rank} index={position} style={{ flex: 1 }}>
            <View
              testID={`podium-${row.rank}`}
              accessible
              accessibilityLabel={rowLabel(row)}
              style={{
                alignItems: 'center',
                gap: spacing.xs,
                paddingHorizontal: spacing.sm,
                paddingVertical: height[row.rank] ?? spacing.md,
                borderTopLeftRadius: radius.hero,
                borderTopRightRadius: radius.hero,
                borderBottomLeftRadius: radius.md,
                borderBottomRightRadius: radius.md,
                backgroundColor: row.isYou ? colors.primaryContainer : colors.surfaceHigh,
              }}
            >
              {row.rank === 1 && (
                <Icon
                  name="trophy"
                  role={row.isYou ? 'onPrimaryContainer' : 'onSurface'}
                  size={dimensions.iconLarge}
                />
              )}
              <AppText variant="number" style={{ color: ink }}>
                {formatNumber(row.count)}
              </AppText>
              <AppText variant="label" style={{ color: ink, textAlign: 'center' }}>
                {boardName(row.displayName)}
              </AppText>
              <AppText variant="caption" style={{ color: ink }}>
                {row.isYou ? t('chlYou') : tf('chlRankNumber', { rank: row.rank })}
              </AppText>
            </View>
          </Rise>
        );
      })}
    </View>
  );
}

/** Ranks and masked names: a podium of three, then a row each. No ids, no times, nothing but the board's own words. */
export function Board({ rows }: { readonly rows: readonly BoardRow[] }) {
  const { theme, fontScale } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  // At large text three columns split names and figures, so every place is a row.
  const stepped = fontScale < LARGE_TEXT;
  return (
    <View style={{ gap: spacing.sm }}>
      {stepped && <Podium rows={rows.slice(0, 3)} />}
      {rows.slice(stepped ? 3 : 0).map((row) => {
        const ink = row.isYou ? colors.onPrimaryContainer : colors.onSurface;
        return (
          <View
            key={row.rank}
            testID={`row-${row.rank}`}
            accessible
            accessibilityLabel={rowLabel(row)}
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: spacing.md,
              minHeight: dimensions.buttonHeight,
              paddingHorizontal: spacing.lg,
              borderRadius: radius.list,
              backgroundColor: row.isYou ? colors.primaryContainer : colors.surfaceContainer,
            }}
          >
            <AppText variant="label" style={{ color: ink }}>
              {tf('chlRankNumber', { rank: row.rank })}
            </AppText>
            <AppText variant="titleMedium" style={{ flex: 1, color: ink }}>
              {boardName(row.displayName)}
            </AppText>
            <AppText variant="titleLarge" style={{ color: ink }}>
              {formatNumber(row.count)}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}
