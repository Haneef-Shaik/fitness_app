import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, formatDateTime, t, tf } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { cachedState } from './cached-state';
import { NotFoundState } from '@/states/NotFoundState';
import { useTheme } from '@/theme';
import { AppText, Card, Header, ListRow, Screen, StatePanel } from '@/ui';
import {
  bodySeries,
  firstAndLast,
  metricEntries,
  metricFromParam,
  metricValue,
} from './body-model';
import { fieldName, fieldOf, fullDate, metricFigure, metricText } from './body-text';
import { bodyChangeText } from './change-text';
import { Figure } from './Figure';
import { RangePicker, useRange } from './RangePicker';
import { TrendChart, type ChartPoint } from './TrendChart';

/** I-03 weight trend and I-04 a measurement: raw days as dots, the seven-day mean as the line, gaps left blank. */
export function BodyTrendScreen() {
  const member = useMember();
  const { data, profile } = member;
  const { theme } = useTheme();
  const router = useRouter();
  const { metric: param } = useLocalSearchParams<{ metric?: string }>();
  const metric = metricFromParam(param);
  const today = localDateAt(new Date(), profile.timezone);
  const range = useRange(today, '90');
  const units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  const from = range.dates?.from ?? null;
  const to = range.dates?.to ?? null;
  const series = useMemo(
    () => (metric && from && to ? bodySeries(data.body, metric, from, to) : []),
    [data.body, metric, from, to],
  );
  if (!metric)
    return (
      <Screen>
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  const field = fieldOf(metric);
  const lower = fieldName(field, true);
  const log = () => router.push({ pathname: '/body-add', params: { field } });
  const logLabel = tf('bodyLogMetric', { metric: lower });
  const entries = metricEntries(data.body, metric);
  const change = firstAndLast(series);
  const latest = entries[0];
  const latestValue = latest ? metricValue(latest, metric) : null;
  const figure = latestValue === null ? null : metricFigure(metric, latestValue, units);
  const points: ChartPoint[] = series.map((p) => {
    const date = fullDate(p.date);
    const valueText = metricText(metric, p.value, units);
    const mean = p.average
      ? tf('todayBodyAverage', {
          value: metricText(metric, p.average.value, units),
          days: formatCount('dayCount', p.average.count),
        })
      : null;
    return {
      key: p.date,
      value: p.value,
      secondary: p.average?.value ?? null,
      title: formatDate(p.date),
      valueText,
      label:
        p.value === null
          ? tf('chartNotMeasured', { date })
          : mean
            ? tf('chartPointMean', { date, value: valueText, mean })
            : tf('chartPoint', { date, value: valueText }),
    };
  });
  return (
    <Screen>
      <Header title={fieldName(field)} back action={logLabel} onAction={log} />
      <CachedContent {...cachedState(member)}>
        {!entries.length ? (
          <StatePanel
            kind="empty"
            title={tf('bodyTrendEmpty', { metric: lower })}
            body={t('bodyTrendEmptyBody')}
            action={{ label: logLabel, onPress: log }}
          />
        ) : (
          <View style={{ gap: theme.spacing.lg }}>
            <Card tone="high">
              {figure?.unit ? (
                <Figure
                  value={figure.value}
                  unit={figure.unit}
                  variant="numberLarge"
                  testID="body-latest"
                />
              ) : (
                <AppText variant="numberLarge" testID="body-latest">
                  {metricText(metric, figure?.value ?? null, units)}
                </AppText>
              )}
              {latest && (
                <AppText tone="muted">
                  {tf('todayBodyOn', { date: formatDate(latest.localDate) })}
                </AppText>
              )}
              <AppText variant="titleMedium" testID="body-change">
                {change
                  ? tf('bodyChangeFrom', {
                      change: bodyChangeText(metric, change, units, today),
                      value: metricText(metric, change.first.value, units),
                    })
                  : t('bodyChangeNone')}
              </AppText>
            </Card>
            <RangePicker range={range} />
            {range.dates && (
              <Card>
                <TrendChart points={points} />
              </Card>
            )}
            <AppText variant="title">{t('bodyEntries')}</AppText>
            {entries.map((entry) => (
              <ListRow
                key={entry.id}
                testID={`entry-${entry.id}`}
                title={metricText(metric, metricValue(entry, metric), units)}
                supporting={formatDateTime(entry.measuredAt, profile.timezone)}
                onPress={() => router.push({ pathname: '/body-add', params: { id: entry.id } })}
              />
            ))}
          </View>
        )}
      </CachedContent>
    </Screen>
  );
}
