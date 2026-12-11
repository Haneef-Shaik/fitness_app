import { useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, formatDateTime, t, tf } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { NotFoundState } from '@/states/NotFoundState';
import { useTheme } from '@/theme';
import { AppText, Card, Choice, Field, Header, ListRow, Screen, StatePanel } from '@/ui';
import {
  RANGE_KEYS,
  bodyChange,
  bodySeries,
  metricEntries,
  metricFromParam,
  metricValue,
  rangeDates,
  type RangeKey,
} from './body-model';
import { fieldName, fieldOf, fullDate, metricText, signedText } from './body-text';
import { TrendChart, type ChartPoint } from './TrendChart';

const RANGE_LABEL = {
  '7': 'range7',
  '30': 'range30',
  '90': 'range90',
  custom: 'rangeCustom',
} as const;

/** I-03 weight trend and I-04 a measurement: raw days as dots, the seven-day mean as the line, gaps left blank. */
export function BodyTrendScreen() {
  const { data, profile, offline, lastLoadedAt } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const { metric: param } = useLocalSearchParams<{ metric?: string }>();
  const metric = metricFromParam(param);
  const [range, setRange] = useState<RangeKey>('90');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const today = localDateAt(new Date(), profile.timezone);
  const units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  const dates = rangeDates(range, today, custom);
  const from = dates?.from ?? null;
  const to = dates?.to ?? null;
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
  const name = fieldName(fieldOf(metric));
  const entries = metricEntries(data.body, metric);
  const change = bodyChange(series);
  const latest = entries[0];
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
      <Header title={name} back action={t('addBody')} onAction={() => router.push('/body-add')} />
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={lastLoadedAt}
        timeZone={profile.timezone}
      >
        {!entries.length ? (
          <StatePanel
            kind="empty"
            title={tf('bodyTrendEmpty', { metric: fieldName(fieldOf(metric), true) })}
            body={t('bodyTrendEmptyBody')}
            action={{ label: t('addBody'), onPress: () => router.push('/body-add') }}
          />
        ) : (
          <View style={{ gap: theme.spacing.lg }}>
            <View
              accessibilityRole="radiogroup"
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
            >
              {RANGE_KEYS.map((key) => (
                <Choice
                  key={key}
                  label={t(RANGE_LABEL[key])}
                  selected={range === key}
                  onPress={() => setRange(key)}
                />
              ))}
            </View>
            {range === 'custom' && (
              <>
                <Field
                  label={t('rangeFrom')}
                  value={custom.from}
                  onChangeText={(from) => setCustom((c) => ({ ...c, from }))}
                />
                <Field
                  label={t('rangeTo')}
                  value={custom.to}
                  onChangeText={(to) => setCustom((c) => ({ ...c, to }))}
                />
                {!dates && <AppText tone="muted">{t('rangeInvalid')}</AppText>}
              </>
            )}
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              <Card style={{ flex: 1 }}>
                <AppText variant="caption" tone="muted">
                  {t('bodyStart')}
                </AppText>
                <AppText variant="title">
                  {change ? metricText(metric, change.start.value, units) : '—'}
                </AppText>
                {change && (
                  <AppText variant="caption" tone="muted">
                    {formatDate(change.start.date, 'dayMonth')}
                  </AppText>
                )}
              </Card>
              <Card style={{ flex: 1 }}>
                <AppText variant="caption" tone="muted">
                  {t('bodyLatest')}
                </AppText>
                <AppText variant="title" testID="body-latest">
                  {metricText(metric, latest ? metricValue(latest, metric) : null, units)}
                </AppText>
                {latest && (
                  <AppText variant="caption" tone="muted">
                    {formatDate(latest.localDate, 'dayMonth')}
                  </AppText>
                )}
              </Card>
              <Card style={{ flex: 1 }}>
                <AppText variant="caption" tone="muted">
                  {t('bodyChange')}
                </AppText>
                <AppText variant="title" tone="accent" testID="body-change">
                  {change ? signedText(metric, change.change, units) : '—'}
                </AppText>
                {!change && (
                  <AppText variant="caption" tone="muted">
                    {t('bodyChangeNone')}
                  </AppText>
                )}
              </Card>
            </View>
            {dates && (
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
