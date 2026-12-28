import { useState } from 'react';
import { View } from 'react-native';
import {
  adherence,
  trainingRecords,
  trainingSummary,
  type Occurrence,
  type WorkoutSession,
} from '@fitlog/domain';
import { VolumeBodyMap } from '@/features/training/body-map/MuscleBodyMaps';
import {
  formatCount,
  formatDate,
  formatLifted,
  formatNumber,
  formatWeight,
  t,
  tf,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, ListRow } from '@/ui';
import { progressionSeries, sessionVolumes, weeklyVolumes, type Range } from './analytics-model';
import { adherenceText } from './AnalyticsScreen';
import { firstAndLast } from './body-model';
import { fullDate } from './body-text';
import { liftChangeText, liftText, mostWeekText } from './change-text';
import { strengthOptions } from './goal-model';
import { strengthOptionName } from './goal-text';
import { liftKey, seriesMetric } from './lift-progress';
import { TrendChart, type ChartPoint } from './TrendChart';

type WeightUnit = 'kg' | 'lb';
const setText = (loadKg: number | null, reps: number | null, unit: WeightUnit) =>
  tf('goalSetLoadReps', { load: formatWeight(loadKg, unit), reps: formatNumber(reps ?? 0) });

function dayPoint(date: string, value: number | null, valueText: string): ChartPoint {
  const day = fullDate(date);
  return {
    key: date,
    value,
    title: formatDate(date),
    valueText,
    label:
      value === null
        ? tf('chartNotMeasured', { date: day })
        : tf('chartPoint', { date: day, value: valueText }),
  };
}

/** G-02: volume by session (newest first) and by week, as a bar chart with its table. */
export function VolumeView({
  sessions,
  range,
  unit,
  today,
}: {
  sessions: readonly WorkoutSession[];
  range: Range;
  unit: WeightUnit;
  today: string;
}) {
  const { theme } = useTheme();
  const rows = sessionVolumes(sessions, range);
  const weeks = weeklyVolumes(sessions, range);
  const points = weeks.map((w) => {
    const date = tf('analyticsWeekOf', { date: formatDate(w.week) });
    const valueText = formatLifted(w.volumeKgReps, unit);
    return {
      key: w.week,
      value: w.volumeKgReps,
      title: date,
      valueText,
      label:
        w.volumeKgReps === null
          ? tf('analyticsNoWeek', { date })
          : tf('chartPoint', { date, value: valueText }),
    };
  });
  const most = mostWeekText(weeks, unit, today);
  return (
    <View style={{ gap: theme.spacing.md }}>
      <Card>
        <AppText variant="title">{t('analyticsWeekly')}</AppText>
        {most && <AppText>{most}</AppText>}
        <TrendChart points={points} kind="bar" />
      </Card>
      <AppText variant="label" tone="muted">
        {t('volumeBySession')}
      </AppText>
      {rows.map((r) => (
        <ListRow
          key={r.sessionId}
          testID={`volume-session-${r.sessionId}`}
          title={r.name}
          supporting={tf('volumeSessionLine', {
            date: formatDate(r.localDate),
            sets: formatCount('workingSetCount', r.workingSets),
          })}
          trailingText={
            r.volumeKgReps === null ? t('analyticsNoLoad') : formatLifted(r.volumeKgReps, unit)
          }
        />
      ))}
    </View>
  );
}

/** G-03: one lift's daily maximum e1RM (or load), each set listed with its own e1RM. */
export function ProgressionView({
  sessions,
  range,
  unit,
  today,
  initialLift,
}: {
  sessions: readonly WorkoutSession[];
  range: Range;
  unit: WeightUnit;
  today: string;
  /** The lift the member came from (`liftKey`); the first one when it is not there. */
  initialLift?: string;
}) {
  const { theme } = useTheme();
  // A bodyweight lift has a chart once weight was added to it, as on Progress.
  const loaded = new Set(
    trainingRecords(sessions).flatMap(({ loadBasis, maxLoad, ...r }) =>
      maxLoad && loadBasis !== 'assistance' ? [liftKey({ ...r, loadBasis })] : [],
    ),
  );
  const options = strengthOptions(sessions).filter(
    (o) => o.type === 'resistance' || loaded.has(liftKey(o)),
  );
  const [picked, setPicked] = useState(initialLift);
  const [chosen, setChosen] = useState<'e1rm' | 'load' | null>(null);
  // Someone who came from one lift sees its chart, not a long list of the others above it.
  const [choosing, setChoosing] = useState(!options.some((o) => liftKey(o) === initialLift));
  const option = options.find((o) => liftKey(o) === picked) ?? options[0];
  if (!option) return <AppText tone="muted">{t('progNoLift')}</AppText>;
  const series = progressionSeries(sessions, option, range);
  const metric = chosen ?? seriesMetric(series.days) ?? 'e1rm';
  const points = series.days.map((d) => {
    const value = metric === 'e1rm' ? d.e1rm : d.load;
    const shown = metric === 'e1rm' && value !== null ? liftText(value, unit) : null;
    return dayPoint(d.date, value, shown ?? formatWeight(value, unit));
  });
  const measured = points.filter((p) => p.value !== null).length;
  const change = firstAndLast(points.map(({ key, value }) => ({ date: key, value })));
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {(choosing ? options : [option]).map((o) => (
          <Choice
            key={liftKey(o)}
            label={strengthOptionName(o)}
            selected={option === o}
            onPress={() => setPicked(liftKey(o))}
          />
        ))}
      </View>
      {!choosing && options.length > 1 && (
        <AppButton label={t('progOtherLift')} variant="outline" onPress={() => setChoosing(true)} />
      )}
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('progE1rm')}
          selected={metric === 'e1rm'}
          onPress={() => setChosen('e1rm')}
        />
        <Choice
          label={t('progLoad')}
          selected={metric === 'load'}
          onPress={() => setChosen('load')}
        />
      </View>
      <Card>
        {measured > 0 && (
          <AppText variant="title" testID="lift-change">
            {change ? liftChangeText(change, unit, today) : t('progressLiftOnce')}
          </AppText>
        )}
        <TrendChart points={points} />
      </Card>
      {series.sets.map((s) => (
        <ListRow
          key={s.setId}
          title={
            s.e1rm === null
              ? setText(s.loadKg, s.reps, unit)
              : tf('progSetLine', {
                  set: setText(s.loadKg, s.reps, unit),
                  value: liftText(s.e1rm, unit),
                })
          }
          supporting={formatDate(s.date)}
        />
      ))}
    </View>
  );
}

/** G-04: the records each exercise version holds now, recomputed from live history. */
export function RecordsView({
  sessions,
  unit,
}: {
  sessions: readonly WorkoutSession[];
  unit: WeightUnit;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      {trainingRecords(sessions).map((r) => (
        <Card
          key={`${r.exerciseId}:${r.exerciseVersion}`}
          testID={`record-${r.exerciseId}:${r.exerciseVersion}`}
        >
          <AppText variant="title">{r.name}</AppText>
          {(
            [
              ['recordMaxLoadLabel', r.maxLoad && formatWeight(r.maxLoad.loadKg, unit)],
              ['recordE1rmLabel', r.e1rm && liftText(r.e1rm.e1rmKg, unit)],
              ['recordVolumeLabel', r.volume && formatLifted(r.volume.volumeKgReps, unit)],
            ] as const
          ).map(
            ([label, figure]) =>
              figure && (
                <View
                  key={label}
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    columnGap: theme.spacing.md,
                  }}
                >
                  <AppText tone="muted">{t(label)}</AppText>
                  <AppText variant="title">{figure}</AppText>
                </View>
              ),
          )}
        </Card>
      ))}
    </View>
  );
}

/** G-05: frequency and working sets per primary muscle; exposure overlaps, so it is never summed. No advice. */
export function BalanceView({
  sessions,
  range,
  unit,
}: {
  sessions: readonly WorkoutSession[];
  range: Range;
  unit: WeightUnit;
}) {
  const { theme } = useTheme();
  const summary = trainingSummary(sessions, range);
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText tone="muted">{t('balanceNote')}</AppText>
      <VolumeBodyMap muscles={summary.muscles} />
      {summary.muscles.map((m) => (
        <ListRow
          key={m.muscle}
          title={tf(m.volumeKgReps === null ? 'balanceRowNoLoad' : 'balanceRow', {
            muscle: m.muscle,
            sets: formatCount('workingSetCount', m.workingSets),
            volume: formatLifted(m.volumeKgReps, unit),
          })}
          supporting={tf('balanceFrequency', { sessions: formatCount('sessionCount', m.sessions) })}
        />
      ))}
    </View>
  );
}

/** G-06: completed of due planned sessions; nothing due is Not scheduled, never 0 %. */
export function AdherenceView({
  occurrences,
  range,
  today,
}: {
  occurrences: readonly Occurrence[];
  range: Range;
  today: string;
}) {
  const a = adherence(occurrences, today, range);
  return (
    <Card>
      <AppText variant="numberLarge">{adherenceText(a)}</AppText>
      {a && (
        <AppText>
          {tf('adherenceLine', { done: formatNumber(a.completed), due: formatNumber(a.due) })}
        </AppText>
      )}
      <AppText tone="muted">{t('adherenceBody')}</AppText>
    </Card>
  );
}

/** G-07: what the estimate means in plain words, then the formula, its rule, what stays on v1 and the AC03 example (PRD 8.2 and 24: Epley v2, 1 to 12 reps). */
export function FormulaView() {
  return (
    <Card>
      <AppText variant="titleMedium">{t('formulaIntro')}</AppText>
      <AppText>{tf('formulaExample', { value: liftText(80 * (1 + 8 / 30), 'kg') })}</AppText>
      <AppText>{t('formulaRule')}</AppText>
      <AppText>{t('formulaBasis')}</AppText>
      <AppText variant="title" accessibilityRole="header">
        {t('formulaTitle')}
      </AppText>
      <AppText>{t('formulaExpr')}</AppText>
      <AppText tone="muted">{t('formulaHistory')}</AppText>
    </Card>
  );
}
