import { View } from 'react-native';
import {
  MICRONUTRIENT_KEYS,
  totalMicronutrients,
  type Micronutrients,
  type MicronutrientKey,
  type MicronutrientTotal,
} from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card } from '@/ui';
import { formatMicro, MICRONUTRIENT_LABEL } from './format';

interface Cell {
  readonly key: MicronutrientKey;
  readonly value: string;
  readonly note?: string;
}

/** Tiles that wrap, so long names and large text take a row of their own rather than being squeezed. */
function Tiles({ cells }: { cells: readonly Cell[] }) {
  const { theme } = useTheme();
  const { colors, spacing, radius } = theme;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {cells.map(({ key, value, note }) => {
        const name = t(MICRONUTRIENT_LABEL[key]);
        return (
          <View
            key={key}
            accessible
            accessibilityLabel={[name, value, note].filter(Boolean).join(', ')}
            style={{
              flexGrow: 1,
              flexBasis: '30%',
              padding: spacing.md,
              gap: spacing.xs,
              borderRadius: radius.list,
              backgroundColor: colors.surfaceHighest,
            }}
          >
            <AppText variant="label" tone="muted">
              {name}
            </AppText>
            <AppText variant="title" tone="accent">
              {value}
            </AppText>
            {!!note && (
              <AppText variant="caption" tone="muted">
                {note}
              </AppText>
            )}
          </View>
        );
      })}
    </View>
  );
}

const cellsOf = (m: Micronutrients): Cell[] =>
  MICRONUTRIENT_KEYS.flatMap((key) => {
    const value = m[key];
    return value ? [{ key, value: formatMicro(key, value) }] : [];
  });

/** What one food, or one portion of it, states. Renders nothing when it states none, unless asked to say so. */
export function FoodMicronutrients({
  micronutrients,
  sayNone = false,
}: {
  micronutrients: Micronutrients | undefined;
  sayNone?: boolean;
}) {
  const { theme } = useTheme();
  const cells = cellsOf(micronutrients ?? {});
  if (!cells.length)
    return sayNone ? (
      <AppText variant="caption" tone="muted">
        {t('microNoneListed')}
      </AppText>
    ) : null;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('microTitle')}
      </AppText>
      <Tiles cells={cells} />
    </View>
  );
}

function coverage({ knownCount, unknownCount }: MicronutrientTotal): string {
  const total = knownCount + unknownCount;
  if (unknownCount > 0)
    return tf('microFromSome', { known: String(knownCount), total: String(total) });
  return total === 1 ? t('microFromOne') : tf('microFromAll', { total: String(total) });
}

/** A day's known amounts, each saying how many of the day's items it rests on. Absent when no item states any. */
export function DayMicronutrients({
  items,
}: {
  items: readonly { micronutrients?: Micronutrients | undefined }[];
}) {
  const totals = totalMicronutrients(items.map((item) => item.micronutrients));
  const cells = MICRONUTRIENT_KEYS.flatMap((key) => {
    const total = totals[key];
    if (!total) return [];
    const value = formatMicro(key, { amount: total.grams, unit: 'g' });
    return [{ key, value, note: coverage(total) }];
  });
  if (!cells.length) return null;
  return (
    <Card tone="high" radius="hero">
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('microTitle')}
      </AppText>
      <Tiles cells={cells} />
      <AppText variant="caption" tone="muted">
        {t('microNotZero')}
      </AppText>
    </Card>
  );
}
