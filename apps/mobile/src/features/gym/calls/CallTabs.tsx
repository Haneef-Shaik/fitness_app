import { Pressable, View } from 'react-native';
import { formatNumber, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import { LARGE_TEXT } from '@/ui/large-text';

export type CallTab = 'renewals' | 'drifting' | 'praise';

const TABS = [
  { id: 'renewals', label: 'gymCallsRanOut', name: 'gymCallsTabRenewals' },
  { id: 'drifting', label: 'gymCallsStopped', name: 'gymCallsTabDrifting' },
  { id: 'praise', label: 'gymCallsDoingWell', name: 'gymCallsTabPraise' },
] as const satisfies readonly { id: CallTab; label: CopyKey; name: CopyKey }[];

/** The three lists, each with how many people are on it: equal tiles, so no list looks more important than its count. */
export function CallTabs({
  counts,
  selected,
  onSelect,
}: {
  readonly counts: Readonly<Record<CallTab, number>>;
  readonly selected: CallTab;
  readonly onSelect: (tab: CallTab) => void;
}) {
  const { theme, fontScale } = useTheme();
  const { colors, dimensions, radius, spacing } = theme;
  const stacked = fontScale >= LARGE_TEXT;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('gymCallsTabsLabel')}
      style={{ flexDirection: stacked ? 'column' : 'row', gap: spacing.sm }}
    >
      {TABS.map(({ id, label, name }) => {
        const on = id === selected;
        const ink = on ? 'onPrimaryContainer' : 'onSurface';
        const count = formatNumber(counts[id]);
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={tf(name, { count })}
            accessibilityState={{ checked: on }}
            aria-checked={on}
            onPress={() => onSelect(id)}
            style={{
              ...(stacked ? {} : { flex: 1 }),
              minHeight: dimensions.touchTarget,
              padding: spacing.md,
              gap: spacing.xs,
              borderRadius: radius.lg,
              backgroundColor: on ? colors.primaryContainer : colors.surfaceHigh,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <AppText variant="headline" style={{ flex: 1, color: colors[ink] }}>
                {count}
              </AppText>
              {on && <Icon name="check" role={ink} size={dimensions.iconSmall} />}
            </View>
            <AppText variant="label" style={{ color: colors[ink] }}>
              {t(label)}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
