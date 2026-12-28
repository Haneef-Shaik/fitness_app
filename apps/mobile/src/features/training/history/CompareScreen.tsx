import { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { previousOccurrence, type WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatLifted, formatNumber, t, tf, weightFromKg, withUnit } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, StatePanel } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { setValueText } from '../logger/logger-model';
import { Ink } from '../parts/Ink';
import { shortDay, signed } from '../parts/format';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import {
  compareSessions,
  type ExerciseComparison,
  type SessionComparison,
  type SetDelta,
  type SetFigures,
} from './history-model';

/** What moved between the two sets, in the measure the exercise uses: "+2.5 kg · −2 reps", "+15 s". */
function changesText(s: SetDelta, unit: 'kg' | 'lb'): string {
  const moved = (delta: number | null, text: (delta: number) => string) =>
    delta === null || delta === 0 ? [] : [text(delta)];
  const kg = (delta: number) => Math.round(weightFromKg(delta, unit) * 100) / 100;
  const changes = [
    ...moved(s.loadDelta, (d) => withUnit(signed(kg(d)), unit)),
    ...moved(s.repsDelta, (d) => `${d > 0 ? '+' : '−'}${formatCount('repCount', Math.abs(d))}`),
    ...moved(s.distanceDelta, (d) => withUnit(signed(d), 'm')),
    ...moved(s.durationDelta, (d) => withUnit(signed(d), 's')),
  ];
  return changes.length ? changes.join(' · ') : t('trainCompareSame');
}

/** The workout before this one: the latest earlier one of the same plan day, else one with any of the same exercises (PRD 8.1). */
function earlier(
  sessions: readonly WorkoutSession[],
  current: WorkoutSession,
): WorkoutSession | null {
  if (current.dayId) {
    const sameDay = previousOccurrence(sessions, {
      dayId: current.dayId,
      before: current.startedAt,
      excludeSessionId: current.id,
    });
    if (sameDay) return sameDay;
  }
  let best: WorkoutSession | null = null;
  for (const i of current.instances) {
    const hit = previousOccurrence(sessions, {
      exerciseId: i.exercise.id,
      before: current.startedAt,
      excludeSessionId: current.id,
    });
    if (hit && (!best || Date.parse(hit.startedAt) > Date.parse(best.startedAt))) best = hit;
  }
  return best;
}

/** F-06: two workouts aligned exercise by exercise, per-set changes, then the volume change. Performed work only, never the prescription. */
export function CompareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, profile } = useMember();
  const today = useLocalToday(profile.timezone);
  const later = data.sessions.find((s) => s.id === id && s.status === 'completed' && !s.deletedAt);
  const before = useMemo(
    () => (later ? earlier(data.sessions, later) : null),
    [data.sessions, later],
  );
  const result = useMemo(
    () => (later && before ? compareSessions(before, later) : null),
    [later, before],
  );
  if (!later) return <NotAvailable />;
  if (!before || !result)
    return (
      <TrainFrame title={t('trainCompareTitle')}>
        <StatePanel
          kind="empty"
          title={t('trainCompareNothing')}
          body={t('trainCompareNothingBody')}
        />
      </TrainFrame>
    );
  const row = (s: SetDelta, r: ExerciseComparison) => (
    <SetRow key={s.index} set={s} comparison={r} unit={profile.weightUnit} />
  );
  return (
    <TrainFrame title={t('trainCompareTitle')}>
      <Overall result={result} unit={profile.weightUnit} />
      <AppText tone="muted">
        {tf('trainCompareDates', {
          later: shortDay(later.localDate, today),
          earlier: shortDay(before.localDate, today),
        })}
      </AppText>
      {result.exercises.map((r) => (
        <Card key={`${r.exercise.id}-${r.occurrence}-${r.status}`}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {r.exercise.name}
            {r.occurrence > 1 ? ` · ${t('trainCompareSecond')}` : ''}
          </AppText>
          {r.status !== 'both' && (
            <AppText tone="muted">
              {t(r.status === 'only-before' ? 'trainCompareOnlyBefore' : 'trainCompareOnlyAfter')}
            </AppText>
          )}
          {r.sets.map((s) => row(s, r))}
        </Card>
      ))}
    </TrainFrame>
  );
}

/** The whole workout in one line: how much was lifted, and how that compares. Nothing for work without weights. */
function Overall({ result, unit }: { result: SessionComparison; unit: 'kg' | 'lb' }) {
  if (result.volumeAfter === null) return null;
  return (
    <Card tone="accent" radius="hero">
      <Ink on="accent" variant="label">
        {t('trainCompareVolume')}
      </Ink>
      <Ink on="accent" variant="headline">
        {formatLifted(result.volumeAfter, unit)}
      </Ink>
      <Ink on="accent">{overallText(result, unit)}</Ink>
    </Card>
  );
}

function overallText(result: SessionComparison, unit: 'kg' | 'lb'): string {
  const { volumeDelta: delta, volumePercent } = result;
  if (delta === null) return t('trainComparePercentNone');
  if (delta === 0) return t('trainCompareEqual');
  const words = tf(delta > 0 ? 'trainCompareMore' : 'trainCompareLess', {
    value: formatLifted(Math.abs(delta), unit),
  });
  return volumePercent === null ? words : `${words} (${signed(Math.round(volumePercent))}%)`;
}

/** One set as it is now, what it was last time under it, and the change beside it. */
function SetRow({
  set: s,
  comparison: { exercise, status },
  unit,
}: {
  set: SetDelta;
  comparison: ExerciseComparison;
  unit: 'kg' | 'lb';
}) {
  const { theme } = useTheme();
  const text = (f: SetFigures) => setValueText(f, exercise, unit);
  const now = tf('trainSetLine', { n: formatNumber(s.index), value: text((s.after ?? s.before)!) });
  // An exercise done only once says so above its sets.
  const only = status === 'both' && !(s.before && s.after);
  const under =
    s.before && s.after
      ? tf('trainCompareWas', { value: text(s.before) })
      : only
        ? t(s.after ? 'trainCompareOnlyAfter' : 'trainCompareOnlyBefore')
        : '';
  const change = s.before && s.after ? changesText(s, unit) : '';
  return (
    <View
      accessible
      accessibilityLabel={[now, under, change].filter(Boolean).join(', ')}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: theme.spacing.md,
      }}
    >
      <View>
        <AppText>{now}</AppText>
        {!!under && (
          <AppText variant="bodySmall" tone="muted">
            {under}
          </AppText>
        )}
      </View>
      {!!change && <AppText variant="label">{change}</AppText>}
    </View>
  );
}
