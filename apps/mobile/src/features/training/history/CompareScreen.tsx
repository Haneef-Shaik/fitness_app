import { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { previousOccurrence, type Exercise, type WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import {
  formatCount,
  formatDate,
  formatLifted,
  formatNumber,
  t,
  tf,
  weightFromKg,
  withUnit,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, StatePanel } from '@/ui';
import { setValueText } from '../logger/logger-model';
import { signed } from '../parts/format';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { compareSessions, type SetDelta, type SetFigures } from './history-model';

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
  const { theme } = useTheme();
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
  const figures = (s: SetFigures, exercise: Exercise) =>
    setValueText(s, exercise, profile.weightUnit);
  return (
    <TrainFrame title={t('trainCompareTitle')}>
      <AppText tone="muted">
        {tf('trainCompareEarlier', { date: formatDate(before.localDate) })}
      </AppText>
      <AppText tone="muted">
        {tf('trainCompareLater', { date: formatDate(later.localDate) })}
      </AppText>
      {result.exercises.map((row) => (
        <Card key={`${row.exercise.id}-${row.occurrence}-${row.status}`}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {row.exercise.name}
            {row.occurrence > 1 ? ` · ${t('trainCompareSecond')}` : ''}
          </AppText>
          {row.status !== 'both' && (
            <AppText tone="muted">
              {t(row.status === 'only-before' ? 'trainCompareOnlyBefore' : 'trainCompareOnlyAfter')}
            </AppText>
          )}
          {row.sets.map((s) => (
            <View key={s.index} style={{ gap: theme.spacing.xs }}>
              <AppText>
                {s.before && s.after
                  ? tf('trainCompareSetRow', {
                      n: formatNumber(s.index),
                      before: figures(s.before, row.exercise),
                      after: figures(s.after, row.exercise),
                    })
                  : tf('trainSetLine', {
                      n: formatNumber(s.index),
                      value: figures((s.after ?? s.before)!, row.exercise),
                    })}
              </AppText>
              {s.before && s.after ? (
                <AppText variant="bodySmall" tone="muted">
                  {changesText(s, profile.weightUnit)}
                </AppText>
              ) : (
                // An exercise done only once says so above its sets.
                row.status === 'both' && (
                  <AppText variant="bodySmall" tone="muted">
                    {t(s.after ? 'trainCompareOnlyAfter' : 'trainCompareOnlyBefore')}
                  </AppText>
                )
              )}
            </View>
          ))}
        </Card>
      ))}
      {(result.volumeBefore !== null || result.volumeAfter !== null) && (
        <Card tone="tonal">
          <AppText variant="titleMedium">
            {tf('trainCompareVolume', {
              before:
                result.volumeBefore === null
                  ? '–'
                  : formatLifted(result.volumeBefore, profile.weightUnit),
              after:
                result.volumeAfter === null
                  ? '–'
                  : formatLifted(result.volumeAfter, profile.weightUnit),
            })}
          </AppText>
          <AppText tone="muted">
            {result.volumePercent === null
              ? t('trainComparePercentNone')
              : tf('trainComparePercent', {
                  value: `${signed(Math.round(result.volumePercent))}%`,
                })}
          </AppText>
        </Card>
      )}
    </TrainFrame>
  );
}
