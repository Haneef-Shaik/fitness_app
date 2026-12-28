import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { previousOccurrence, type PreviousQuery, type WorkoutSession } from '@fitlog/domain';
import { useScreenEvent } from '@/data/analytics';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Chip, StatePanel } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { Ink } from '../parts/Ink';
import { withName } from '../parts/DayWorkoutCard';
import { longDay, sessionTitle, summaryLine } from '../parts/format';
import { TrainFrame } from '../parts/TrainFrame';

type By = 'exercise' | 'muscle' | 'day';

/** F-05: the last time the member did an exercise, a muscle or a plan day, found without knowing the date (PRD 8.1, AC02). */
export function PreviousScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId?: string }>();
  const { data, profile } = useMember();
  const today = useLocalToday(profile.timezone);
  useScreenEvent('history_previous_opened', profile.id);
  const router = useRouter();
  const { theme } = useTheme();
  const [by, setBy] = useState<By>('exercise');
  const [pick, setPick] = useState<string | null>(null);
  const live = data.sessions.filter((s) => s.status !== 'discarded' && !s.deletedAt);
  const reference = sessionId ? data.sessions.find((s) => s.id === sessionId) : undefined;
  const options = useMemo(() => {
    const planDays = new Map(
      data.programmes.flatMap((p) => p.days.map((d) => [d.id, `${p.name} · ${d.name}`] as const)),
    );
    // Only what the member has trained: nothing else has a last time to find.
    const exercises = new Map<string, string>();
    const muscles = new Set<string>();
    const days = new Map<string, string>();
    for (const s of live) {
      for (const i of s.instances) {
        if (!s.sets.some((x) => x.instanceId === i.id && !x.deletedAt)) continue;
        exercises.set(i.exercise.id, i.exercise.name);
        i.exercise.primaryMuscles.forEach((m) => muscles.add(m));
      }
      if (s.dayId && s.sets.some((x) => !x.deletedAt))
        days.set(s.dayId, planDays.get(s.dayId) ?? s.name);
    }
    const byName = (a: [string, string], b: [string, string]) => (a[1] < b[1] ? -1 : 1);
    return {
      exercise: [...exercises].sort(byName),
      day: [...days].sort(byName),
      muscle: [...muscles].sort().map((m): [string, string] => [m, m]),
    };
  }, [data.programmes, live]);
  const found: WorkoutSession | null | undefined = useMemo(() => {
    if (!pick) return undefined;
    const query: PreviousQuery = {
      before: reference?.startedAt ?? new Date().toISOString(),
      ...(sessionId ? { excludeSessionId: sessionId } : {}),
      ...(by === 'exercise'
        ? { exerciseId: pick }
        : by === 'day'
          ? { dayId: pick }
          : { muscle: pick }),
    };
    return previousOccurrence(data.sessions, query);
  }, [by, pick, data.sessions, reference, sessionId]);
  const kinds: [By, string][] = [
    ['exercise', t('trainPreviousByExercise')],
    ['muscle', t('trainPreviousByMuscle')],
    ['day', t('trainPreviousByDay')],
  ];
  return (
    <TrainFrame title={t('trainPreviousTitle')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {kinds.map(([kind, label]) => (
          <Choice
            key={kind}
            label={label}
            selected={by === kind}
            onPress={() => {
              setBy(kind);
              setPick(null);
            }}
          />
        ))}
      </View>
      {/* Above the list, so the answer is on screen however long the list is. */}
      {found === null && (
        <StatePanel kind="empty" title={t('trainPreviousNone')} body={t('trainPreviousNoneBody')} />
      )}
      {found && (
        <Card tone="tonal">
          <Ink on="tonal" variant="label">
            {t('trainPreviousFound')}
          </Ink>
          <Ink on="tonal" variant="titleMedium">
            {sessionTitle(found).title}
          </Ink>
          <Ink on="tonal">
            {withName(longDay(found.localDate, today), sessionTitle(found).name)}
          </Ink>
          <Ink on="tonal">{summaryLine(found)}</Ink>
          <AppButton
            label={t('trainPreviousOpen')}
            variant="secondary"
            onPress={() => router.push({ pathname: '/session/[id]', params: { id: found.id } })}
          />
          <AppButton
            label={t('trainSessionRepeat')}
            onPress={() => router.push({ pathname: '/repeat', params: { id: found.id } })}
          />
        </Card>
      )}
      {options[by].length === 0 ? (
        <AppText tone="muted">{t('trainPreviousNoneBody')}</AppText>
      ) : (
        <>
          <AppText variant="label">{t('trainPreviousPick')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
            {options[by].map(([id, name]) => (
              <Chip
                key={id}
                label={name}
                tone="neutral"
                selected={pick === id}
                onPress={() => setPick(id)}
              />
            ))}
          </View>
        </>
      )}
    </TrainFrame>
  );
}
