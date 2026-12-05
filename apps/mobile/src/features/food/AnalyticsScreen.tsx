import { useState } from 'react';
import { View } from 'react-native';
import { localDateAt, summariseDiary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, formatMeasure, formatNumber, t, tf, weekdayName } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppText, Card, Chip, Header, Screen, StatePanel } from '@/ui';
import { analyticsModel, rangeFor, type DayBar, type RangePreset } from './food-analytics';

const BAR_AREA = 120;

function dayLabel(bar: DayBar): string {
  const day = formatDate(bar.date, 'weekdayDayMonth');
  if (bar.state === 'notLogged') return tf('foodChartNotLogged', { day });
  const value = formatMeasure(bar.kcal, 'kcal');
  return bar.state === 'incomplete'
    ? tf('foodChartIncomplete', { day, value })
    : tf('foodChartDay', { day, value });
}

/** One day's bar. A day nobody logged is an empty outlined slot (a gap), never a zero-height bar. */
function Bar({ bar, max }: { bar: DayBar; max: number }) {
  const { theme } = useTheme();
  const height = bar.kcal === null ? 0 : Math.max(4, Math.round((bar.kcal / max) * BAR_AREA));
  return (
    <View
      accessible
      accessibilityLabel={dayLabel(bar)}
      testID={`bar-${bar.date}`}
      style={{ flex: 1, alignItems: 'center', gap: theme.spacing.xs }}
    >
      <View
        style={{
          height: BAR_AREA,
          justifyContent: 'flex-end',
          width: '100%',
          alignItems: 'center',
        }}
      >
        {bar.state === 'notLogged' ? (
          <View
            style={{
              width: '60%',
              height: theme.spacing.sm,
              borderRadius: theme.radius.full,
              borderWidth: theme.dimensions.border,
              borderColor: theme.colors.outline,
            }}
          />
        ) : (
          <View
            style={{
              width: '60%',
              height,
              borderRadius: theme.radius.sm,
              backgroundColor: theme.colors.dataFuel,
              opacity: bar.state === 'incomplete' ? 0.55 : 1,
            }}
          />
        )}
      </View>
      <AppText variant="caption" tone="muted">
        {weekdayName(bar.date, 'narrow')}
      </AppText>
    </View>
  );
}

/** H-14 Nutrition analytics for a week or a month, from the one diary summary the domain shares with the server. */
export function AnalyticsScreen() {
  const { data, profile, offline, syncing } = useMember();
  const { theme } = useTheme();
  const [preset, setPreset] = useState<RangePreset>('week');
  const today = localDateAt(new Date(), profile.timezone);
  const { from, to } = rangeFor(preset, today);
  const model = analyticsModel(summariseDiary(data.meals, data.targets, from, to));
  const protein = model.protein;
  return (
    <Screen>
      <Header title={t('foodAnalyticsTitle')} back />
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Chip
          label={t('foodRangeWeek')}
          selected={preset === 'week'}
          onPress={() => setPreset('week')}
        />
        <Chip
          label={t('foodRangeMonth')}
          selected={preset === 'month'}
          onPress={() => setPreset('month')}
        />
      </View>
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={null}
        timeZone={profile.timezone}
        refreshing={syncing}
      >
        {model.loggedDays === 0 ? (
          <StatePanel
            kind="empty"
            title={t('foodAnalyticsEmptyTitle')}
            body={t('foodAnalyticsEmptyBody')}
            icon="monitoring"
          />
        ) : (
          <>
            <Card testID="protein-hit">
              <AppText variant="label" tone="muted">
                {t('foodProteinHit')}
              </AppText>
              <AppText variant="title">
                {protein.evaluatedDays
                  ? tf('foodDaysOf', {
                      adherent: protein.adherentDays,
                      evaluated: protein.evaluatedDays,
                    })
                  : t('foodAdherenceNone')}
              </AppText>
              {protein.excludedDays > 0 && (
                <AppText variant="caption" tone="muted">
                  {tf('foodExcludedDays', { count: protein.excludedDays })}
                </AppText>
              )}
            </Card>
            <Card testID="average-calories">
              <AppText variant="label" tone="muted">
                {t('foodAvgCalories')}
              </AppText>
              <AppText variant="title">{formatMeasure(model.kcal.average, 'kcal')}</AppText>
              <AppText variant="caption" tone="muted">
                {tf('foodAvgOver', { count: model.kcal.averageDenominator })}
              </AppText>
              <AppText variant="caption" tone="muted">
                {tf('foodAvgCalendar', {
                  value: formatMeasure(model.kcal.calendarDayAverage, 'kcal'),
                })}
              </AppText>
              {model.targetKcal !== null && (
                <AppText variant="caption" tone="muted">
                  {tf('foodTargetLine', { value: formatMeasure(model.targetKcal, 'kcal') })}
                </AppText>
              )}
            </Card>
            <Card>
              <AppText variant="label" tone="muted">
                {t('foodChartTitle')}
              </AppText>
              <View style={{ flexDirection: 'row', gap: theme.spacing.xs }}>
                {model.days.map((bar) => (
                  <Bar key={bar.date} bar={bar} max={model.scaleMax} />
                ))}
              </View>
              <AppText variant="caption" tone="muted">
                {tf('foodRangeLogged', {
                  logged: formatNumber(model.loggedDays),
                  total: formatNumber(model.calendarDays),
                })}
              </AppText>
            </Card>
          </>
        )}
      </CachedContent>
    </Screen>
  );
}
