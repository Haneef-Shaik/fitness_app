import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { previousOccurrence, type PreviousQuery, type WorkoutSession } from '@fitlog/domain';
import { useScreenEvent } from '@/data/analytics';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Chip, StatePanel } from '@/ui';
import { Ink } from '../parts/Ink';
import { summaryLine } from '../parts/format';
import { TrainFrame } from '../parts/TrainFrame';

type By = 'exercise' | 'muscle' | 'day';

/** F-05: the last time the member did an exercise, a muscle or a plan day, found without knowing the date (PRD 8.1, AC02). */
export function PreviousScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId?: string }>();
  const { data, profile } = useMember();
  useScreenEvent('history_previous_opened', profile.id);
  const router = useRouter();
  const { theme } = useTheme();
  const [by, setBy] = useState<By | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const live = data.sessions.filter((s) => s.status !== 'discarded' && !s.deletedAt);
  const reference = sessionId ? data.sessions.find((s) => s.id === sessionId) : undefined;
  const options = useMemo(() => {
    const exercises = new Map<string, string>();
    const muscles = new Set<string>();
    const days = new Map<string, string>();
    for (const e of data.exercises)
      if (!e.archived) {
        exercises.set(e.id, e.name);
        e.primaryMuscles.forEach((m) => muscles.add(m));
      }
    for (const p of data.programmes)
      for (const d of p.days) days.set(d.id, `${p.name} · ${d.name}`);
    for (const s of live) {
      for (const i of s.instances) {
        exercises.set(i.exercise.id, i.exercise.name);
        i.exercise.primaryMuscles.forEach((m) => muscles.add(m));
      }
      if (s.dayId && !days.has(s.dayId)) days.set(s.dayId, s.name);
    }
    const byName = (a: [string, string], b: [string, string]) => (a[1] < b[1] ? -1 : 1);
    return {
      exercise: [...exercises].sort(byName),
      day: [...days].sort(byName),
      muscle: [...muscles].sort().map((m): [string, string] => [m, m]),
    };
  }, [data.exercises, data.programmes, live]);
  const found: WorkoutSession | null | undefined = useMemo(() => {
    if (!by || !pick) return undefined;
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
      <AppText variant="label" tone="muted">
        {t('trainPreviousBy')}
      </AppText>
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
      {!by ? (
        <AppText tone="muted">{t('trainPreviousChoose')}</AppText>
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
      {found === null && (
        <StatePanel kind="empty" title={t('trainPreviousNone')} body={t('trainPreviousNoneBody')} />
      )}
      {found && (
        <Card tone="tonal">
          <Ink on="tonal" variant="label">
            {t('trainPreviousFound')}
          </Ink>
          <Ink on="tonal" variant="titleMedium">
            {found.name}
          </Ink>
          <Ink on="tonal">{formatDate(found.localDate)}</Ink>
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
    </TrainFrame>
  );
}
