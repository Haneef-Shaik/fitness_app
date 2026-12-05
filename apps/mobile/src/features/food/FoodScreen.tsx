import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt, summariseDiary, NUTRIENT_KEYS, type NutrientKey } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Field, Header, Screen } from '@/ui';
import { ProgressRing } from '@/ui/ProgressRing';

const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const METRICS: readonly NutrientKey[] = NUTRIENT_KEYS.filter((key) => key !== 'fibre');

export function FoodScreen() {
  const { data, profile, offline } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const [date, setDate] = useState(localDateAt(new Date(), profile.timezone));
  const day = isDate(date) ? date : localDateAt(new Date(), profile.timezone);
  const meals = data.meals.filter((m) => !m.deletedAt && m.localDate === day);
  // AC18: a value no item states is unknown, never zero; the known subtotal is flagged incomplete.
  const summary = summariseDiary(meals, data.targets, day, day).days[0]!;
  const protein = summary.nutrients.protein;
  return (
    <Screen>
      <Header
        title={t('food')}
        action={t('nutritionTargets')}
        onAction={() => router.push('/nutrition-targets')}
      />
      <Field
        label={t('dateLabel')}
        value={date}
        onChangeText={setDate}
        placeholder={t('dateFormat')}
      />
      <Card>
        <View
          style={{
            flexDirection: 'row',
            gap: theme.spacing.xl,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <ProgressRing
            value={protein.known ?? 0}
            target={protein.target}
            label={t('protein')}
            incomplete={protein.incomplete}
          />
          <View style={{ gap: theme.spacing.md, flex: 1 }}>
            {METRICS.map((metric) => {
              const n = summary.nutrients[metric];
              return (
                <View key={metric}>
                  <AppText variant="caption" tone="muted">
                    {t(metric === 'kcal' ? 'calories' : metric)}
                  </AppText>
                  <AppText variant="title">
                    {n.known === null ? '—' : Math.round(n.known)} / {n.target ?? '—'}
                    {metric !== 'kcal' ? ' g' : ''}
                  </AppText>
                  {n.incomplete && (
                    <AppText variant="caption" tone="muted">
                      {t('incomplete')}
                    </AppText>
                  )}
                  {n.coverage !== null && (
                    <AppText variant="caption" tone="muted">
                      {tf('coverageKnown', {
                        known: n.knownCount,
                        total: n.knownCount + n.unknownCount,
                      })}
                    </AppText>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </Card>
      <Header title={t('meals')} />
      {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((category) => (
        <Card key={category}>
          <AppText variant="title">{t(category)}</AppText>
          {meals
            .filter((m) => m.category === category)
            .map((m) => (
              <View key={m.id} style={{ gap: theme.spacing.xs }}>
                <AppText>{m.label}</AppText>
                <AppText variant="caption" tone="muted">
                  {m.nutrients.kcal === null
                    ? t('incomplete')
                    : `${Math.round(m.nutrients.kcal)} kcal`}{' '}
                  · {m.nutrients.protein ?? '—'} g {t('protein')}
                  {m.estimate ? ` · ${t('estimate')}` : ''}
                </AppText>
              </View>
            ))}
          <AppButton
            label={t('addFood')}
            variant="secondary"
            onPress={() => router.push({ pathname: '/food-add', params: { category, date: day } })}
          />
        </Card>
      ))}
      {offline && <AppText tone="muted">{t('onlineSave')}</AppText>}
    </Screen>
  );
}
