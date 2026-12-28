import type { ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import {
  formatCount,
  formatDate,
  formatLifted,
  formatNumber,
  t,
  tf,
  type CopyKey,
  liftedFromKg,
  liftedUnit,
} from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { cachedState } from './cached-state';
import { useTheme } from '@/theme';
import { AppText, Card, Header, ListRow, Screen, StatePanel } from '@/ui';
import { analyticsOverview, weeklyVolumes, type AnalyticsView } from './analytics-model';
import { mostWeekText } from './change-text';
import { Figure } from './Figure';
import { percentText } from './goal-text';
import { RangePicker, useRange } from './RangePicker';
import { TrendChart, type ChartPoint } from './TrendChart';

export const VIEW_COPY: Record<AnalyticsView, { title: CopyKey; body: CopyKey }> = {
  volume: { title: 'viewVolume', body: 'viewVolumeBody' },
  progression: { title: 'viewProgression', body: 'viewProgressionBody' },
  records: { title: 'viewRecords', body: 'viewRecordsBody' },
  balance: { title: 'viewBalance', body: 'viewBalanceBody' },
  adherence: { title: 'viewAdherence', body: 'viewAdherenceBody' },
  formula: { title: 'viewFormula', body: 'viewFormulaBody' },
};

/** The adherence figure: completed of due as a whole percent, or Not scheduled when nothing was due (PRD 8.2). */
export const adherenceText = (a: { completed: number; due: number } | null) =>
  a ? percentText(a.completed / a.due) : t('notScheduled');

function Stat({
  label,
  children,
  note,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  note?: string;
  /** A figure too long for half the width takes the whole row. */
  wide?: boolean;
}) {
  return (
    <Card style={wide ? { width: '100%' } : { flex: 1, minWidth: 150 }}>
      <AppText variant="label" tone="muted">
        {label}
      </AppText>
      {children}
      {note ? (
        <AppText variant="caption" tone="muted">
          {note}
        </AppText>
      ) : null}
    </Card>
  );
}

/** G-01 analytics overview: the range's sessions, volume, records and adherence, a weekly volume chart and the views. */
export function AnalyticsScreen() {
  const member = useMember();
  const { data, profile } = member;
  const { theme } = useTheme();
  const router = useRouter();
  const unit = profile.weightUnit;
  const today = localDateAt(new Date(), profile.timezone);
  const range = useRange(today, '30');
  const o = range.dates ? analyticsOverview(data, range.dates, today) : null;
  const weeks = range.dates ? weeklyVolumes(data.sessions, range.dates) : [];
  const points: ChartPoint[] = weeks.map((w) => {
    const date = formatDate(w.week);
    const valueText = formatLifted(w.volumeKgReps, unit);
    return {
      key: w.week,
      value: w.volumeKgReps,
      title: tf('analyticsWeekOf', { date }),
      valueText,
      label:
        w.volumeKgReps === null
          ? tf('analyticsNoWeek', { date: tf('analyticsWeekOf', { date }) })
          : tf('chartPoint', { date: tf('analyticsWeekOf', { date }), value: valueText }),
    };
  });
  const most = mostWeekText(weeks, unit, today);
  const open = (view: AnalyticsView) =>
    router.push({
      pathname: '/analytics/[view]',
      params: {
        view,
        range: range.key,
        ...(range.key === 'custom' ? { from: range.custom.from, to: range.custom.to } : {}),
      },
    });
  return (
    <Screen>
      <Header title={t('analyticsTitle')} back />
      <RangePicker range={range} />
      <CachedContent {...cachedState(member)}>
        {o && o.sessions === 0 ? (
          <StatePanel kind="empty" title={t('analyticsEmpty')} body={t('analyticsEmptyBody')} />
        ) : o ? (
          <View style={{ gap: theme.spacing.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
              <Stat
                label={t('analyticsSessions')}
                note={tf('analyticsWorkingSets', {
                  sets: formatCount('workingSetCount', o.workingSets),
                })}
              >
                <AppText variant="number" testID="analytics-sessions">
                  {formatNumber(o.sessions)}
                </AppText>
              </Stat>
              <Stat
                wide
                label={t('analyticsTotalVolume')}
                {...(o.volumeKgReps === null ? { note: t('analyticsNoLoad') } : {})}
              >
                <Figure
                  value={o.volumeKgReps === null ? null : liftedFromKg(o.volumeKgReps, unit)}
                  unit={liftedUnit(unit)}
                  testID="analytics-volume"
                />
              </Stat>
              <Stat label={t('analyticsRecords')} note={t('analyticsRecordsBody')}>
                <AppText variant="number" testID="analytics-records">
                  {formatNumber(o.records)}
                </AppText>
              </Stat>
              <Stat label={t('analyticsAdherence')}>
                <AppText variant="title" testID="analytics-adherence">
                  {adherenceText(o.adherence)}
                </AppText>
              </Stat>
            </View>
            <Card>
              <AppText variant="title">{t('analyticsWeekly')}</AppText>
              {most && <AppText>{most}</AppText>}
              <TrendChart points={points} kind="bar" />
            </Card>
          </View>
        ) : null}
      </CachedContent>
      <View style={{ gap: theme.spacing.sm }}>
        {(Object.keys(VIEW_COPY) as AnalyticsView[]).map((view) => (
          <ListRow
            key={view}
            title={t(VIEW_COPY[view].title)}
            supporting={t(VIEW_COPY[view].body)}
            onPress={() => open(view)}
          />
        ))}
      </View>
    </Screen>
  );
}
