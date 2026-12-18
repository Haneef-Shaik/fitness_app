import { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { previousOccurrence, type WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import {
  formatDate,
  formatMeasure,
  formatNumber,
  formatWeight,
  t,
  tf,
  weightFromKg,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, StatePanel } from '@/ui';
import { signed } from '../parts/format';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { compareSessions, type SetFigures } from './history-model';

const figures = (s: SetFigures | null, unit: 'kg' | 'lb') =>
  s === null
    ? t('trainCompareNoSet')
    : `${s.loadKg === null ? '–' : formatWeight(s.loadKg, unit)} × ${s.reps === null ? '–' : formatNumber(s.reps)}`;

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
          {row.sets.map((s) => {
            const changes = [
              s.loadDelta !== null && s.loadDelta !== 0
                ? tf('trainCompareLoadDelta', {
                    delta: signed(
                      Math.round(weightFromKg(s.loadDelta, profile.weightUnit) * 100) / 100,
                    ),
                  })
                : null,
              s.repsDelta !== null && s.repsDelta !== 0
                ? tf('trainCompareRepsDelta', { delta: signed(s.repsDelta) })
                : null,
            ].filter(Boolean);
            return (
              <View key={s.index} style={{ gap: theme.spacing.xs }}>
                <AppText>
                  {tf('trainCompareSetRow', {
                    n: formatNumber(s.index),
                    before: figures(s.before, profile.weightUnit),
                    after: figures(s.after, profile.weightUnit),
                  })}
                </AppText>
                {s.before && s.after && (
                  <AppText variant="bodySmall" tone="muted">
                    {changes.length ? changes.join(' · ') : t('trainCompareSame')}
                  </AppText>
                )}
              </View>
            );
          })}
        </Card>
      ))}
      <Card tone="tonal">
        <AppText variant="titleMedium">
          {tf('trainCompareVolume', {
            before:
              result.volumeBefore === null ? '–' : formatMeasure(result.volumeBefore, 'kgReps'),
            after: result.volumeAfter === null ? '–' : formatMeasure(result.volumeAfter, 'kgReps'),
          })}
        </AppText>
        <AppText tone="muted">
          {result.volumePercent === null
            ? t('trainComparePercentNone')
            : tf('trainComparePercent', { value: `${signed(Math.round(result.volumePercent))}%` })}
        </AppText>
      </Card>
    </TrainFrame>
  );
}
