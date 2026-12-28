import { useRouter } from 'expo-router';
import { View } from 'react-native';
import type { TodaySummary } from '@fitlog/domain';
import { formatMeasure, formatMeasureNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ProgressRing } from '@/ui';
import { wholeFigure } from '@/features/food/food-diary';
import { GlanceRow } from './GlanceRow';

type Fact = TodaySummary['nutrition']['nutrients']['protein'];

/** Food so far today: calories and protein, each against its own target when there is one. */
export function NutritionCard({ summary }: { summary: TodaySummary }) {
  const { theme } = useTheme();
  const router = useRouter();
  const { logged, nutrients } = summary.nutrition;
  const { kcal: calories, protein } = nutrients;
  const shown = logged && (calories.known !== null || protein.known !== null);
  const noTargets = calories.target === null && protein.target === null;
  const add = () => router.push('/food?add=1');
  if (!shown)
    return (
      <GlanceRow
        title={t('todayFood')}
        line={t('todayNutritionEmpty')}
        onOpen={() => router.push('/food')}
        addLabel={t('todayAddFood')}
        onAdd={add}
      />
    );
  return (
    <Card>
      <AppText variant="titleMedium">{t('todayFood')}</AppText>
      <View style={{ flexDirection: 'row', gap: theme.spacing.lg }}>
        <Nutrient fact={calories} label={t('calories')} unit="kcal" testID="today-calories" />
        <Nutrient fact={protein} label={t('protein')} unit="g" testID="today-protein" more />
      </View>
      <AppButton label={t('todayAddFood')} variant="secondary" icon="add" onPress={add} />
      {noTargets && (
        <AppButton
          label={t('todaySetTargets')}
          variant="outline"
          onPress={() => router.push('/nutrition-targets')}
        />
      )}
    </Card>
  );
}

function Nutrient({
  fact,
  label,
  unit,
  testID,
  more = false,
}: {
  fact: Fact;
  label: string;
  unit: 'g' | 'kcal';
  testID: string;
  /** Going past the target is the aim (protein), not something to flag. */
  more?: boolean;
}) {
  const { theme } = useTheme();
  // A glance, not a lab reading: whole figures here; the food diary keeps every item's own.
  const known = wholeFigure(fact.known);
  const target = wholeFigure(fact.target);
  const amount =
    target === null
      ? formatMeasure(known, unit)
      : tf('todayProteinOf', {
          value: formatMeasureNumber(known, unit),
          target: formatMeasure(target, unit),
        });
  // What is left comes from the rounded figures on screen, so the two always add up.
  const left = target === null || known === null ? null : target - known;
  const reached = left !== null && (left === 0 || (more && left < 0));
  const line =
    known === null
      ? tf('coverageKnown', { known: 0, total: fact.unknownCount })
      : fact.incomplete
        ? t('incomplete')
        : left === null
          ? null
          : reached
            ? t('todayTargetReached')
            : left > 0
              ? tf('todayProteinLeft', { value: formatMeasure(left, unit) })
              : tf('todayProteinOver', { value: formatMeasure(-left, unit) });
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: theme.spacing.xs }}>
      {known === null ? (
        // A figure no food gave is a dash, never zero (AC18), so there is no ring to fill.
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
      ) : (
        <ProgressRing
          value={known}
          target={target}
          label={label}
          unit={unit}
          incomplete={fact.incomplete}
        />
      )}
      <AppText variant="titleSmall" testID={testID} style={{ textAlign: 'center' }}>
        {amount}
      </AppText>
      {line !== null && (
        <AppText
          variant="bodySmall"
          tone={reached && !fact.incomplete ? 'accent' : 'muted'}
          style={{ textAlign: 'center' }}
        >
          {line}
        </AppText>
      )}
    </View>
  );
}
