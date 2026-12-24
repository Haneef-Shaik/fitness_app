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
import { formatCount, formatDate, formatMeasure, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Choice, ListRow } from '@/ui';
import { progressionSeries, sessionVolumes, weeklyVolumes, type Range } from './analytics-model';
import { adherenceText } from './AnalyticsScreen';
import { fullDate } from './body-text';
import { strengthOptions } from './goal-model';
import { TrendChart, type ChartPoint } from './TrendChart';

const BASIS = { total: 'basisTotal', per_hand: 'basisPerHand', none: 'basisNone' } as const;
const kgReps = (v: number | null) => formatMeasure(v, 'kgReps');
const kg = (v: number | null) => formatMeasure(v, 'kg');
const setText = (loadKg: number | null, reps: number | null) =>
  tf('goalSetLoadReps', { load: kg(loadKg), reps: formatNumber(reps ?? 0) });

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
}: {
  sessions: readonly WorkoutSession[];
  range: Range;
}) {
  const { theme } = useTheme();
  const rows = sessionVolumes(sessions, range);
  const points = weeklyVolumes(sessions, range).map((w) => {
    const date = tf('analyticsWeekOf', { date: formatDate(w.week) });
    const valueText = kgReps(w.volumeKgReps);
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
  return (
    <View style={{ gap: theme.spacing.md }}>
      <Card>
        <AppText variant="title">{t('analyticsWeekly')}</AppText>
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
          trailingText={r.volumeKgReps === null ? t('analyticsNoLoad') : kgReps(r.volumeKgReps)}
        />
      ))}
    </View>
  );
}

/** G-03: one lift's daily maximum e1RM (or load), each set listed with its own e1RM. */
export function ProgressionView({
  sessions,
  range,
}: {
  sessions: readonly WorkoutSession[];
  range: Range;
}) {
  const { theme } = useTheme();
  const options = strengthOptions(sessions).filter((o) => o.type === 'resistance');
  const [picked, setPicked] = useState(0);
  const [metric, setMetric] = useState<'e1rm' | 'load'>('e1rm');
  const option = options[picked] ?? options[0];
  if (!option) return <AppText tone="muted">{t('progNoLift')}</AppText>;
  const series = progressionSeries(sessions, option, range);
  const points = series.days.map((d) => {
    const value = metric === 'e1rm' ? d.e1rm : d.load;
    return dayPoint(d.date, value, kg(value));
  });
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {options.map((o, i) => (
          <Choice
            key={`${o.exerciseId}:${o.exerciseVersion}:${o.loadBasis}`}
            label={tf('goalOption', { name: o.name, basis: t(BASIS[o.loadBasis]) })}
            selected={option === o}
            onPress={() => setPicked(i)}
          />
        ))}
      </View>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('progE1rm')}
          selected={metric === 'e1rm'}
          onPress={() => setMetric('e1rm')}
        />
        <Choice
          label={t('progLoad')}
          selected={metric === 'load'}
          onPress={() => setMetric('load')}
        />
      </View>
      <Card>
        <TrendChart points={points} />
      </Card>
      {series.sets.map((s) => (
        <ListRow
          key={s.setId}
          title={
            s.e1rm === null
              ? setText(s.loadKg, s.reps)
              : tf('progSetLine', { set: setText(s.loadKg, s.reps), value: kg(s.e1rm) })
          }
          supporting={formatDate(s.date)}
        />
      ))}
    </View>
  );
}

/** G-04: the records each exercise version holds now, recomputed from live history. */
export function RecordsView({ sessions }: { sessions: readonly WorkoutSession[] }) {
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
              ['recordMaxLoadLabel', r.maxLoad && kg(r.maxLoad.loadKg)],
              ['recordE1rmLabel', r.e1rm && kg(r.e1rm.e1rmKg)],
              ['recordVolumeLabel', r.volume && kgReps(r.volume.volumeKgReps)],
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
}: {
  sessions: readonly WorkoutSession[];
  range: Range;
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
            volume: kgReps(m.volumeKgReps),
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

/** G-07: the formula, its rule, what stays on v1 and the AC03 example (PRD 8.2 and 24: Epley v2, 1 to 12 reps). */
export function FormulaView() {
  return (
    <Card>
      <AppText variant="title">{t('formulaTitle')}</AppText>
      <AppText variant="titleMedium">{t('formulaExpr')}</AppText>
      <AppText>{t('formulaRule')}</AppText>
      <AppText tone="muted">{t('formulaHistory')}</AppText>
      <AppText>{tf('formulaExample', { value: kg(80 * (1 + 8 / 30)) })}</AppText>
      <AppText tone="muted">{t('formulaBasis')}</AppText>
    </Card>
  );
}
