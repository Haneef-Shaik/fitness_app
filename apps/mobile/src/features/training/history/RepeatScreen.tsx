import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useMember } from '@/data/MemberProvider';
import { formatNumber, formatWeight, t, tf } from '@/lib/i18n';
import { AppButton, StatePanel } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { setValueText } from '../logger/logger-model';
import { DayWorkoutCard } from '../parts/DayWorkoutCard';
import { longDay } from '../parts/format';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { RecoveryCard } from '../start/RecoveryCard';
import { activeWorkout } from '../start/start-model';
import { ActionFailure, useAction } from '../parts/use-action';
import type { RoutineItem } from '../programmes/RoutineList';
import { repeatPlan, type RepeatExercise, type RepeatSet } from './history-model';

/** F-05: an earlier workout as a plan. The date it came from is said once, over the sets in the order they were done; none is logged until the member logs it (PRD 7.1). */
export function RepeatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, profile, store } = useMember();
  const today = useLocalToday(profile.timezone);
  const router = useRouter();
  const { run, busy, failure } = useAction();
  const source = data.sessions.find((s) => s.id === id && s.status === 'completed' && !s.deletedAt);
  const plan = useMemo(() => (source ? repeatPlan(source) : null), [source]);
  if (!source || !plan) return <NotAvailable />;
  // Starting a workout while one is in progress returns that one, and the plan would replace its exercises: so the plan
  // stays readable, and the workout in progress is offered in place of the start button.
  const active = activeWorkout(data.sessions);
  if (!plan.exercises.length)
    return (
      <TrainFrame title={t('trainRepeatTitle')}>
        <StatePanel kind="empty" title={t('trainRepeatNone')} body={t('trainRepeatNoneBody')} />
      </TrainFrame>
    );
  const start = () =>
    run(async () => {
      const sessionId = await store.startWorkout(plan.name);
      await store.updateWorkout(sessionId, (s) => ({
        ...s,
        instances: plan.exercises.map((e) => ({
          id: Crypto.randomUUID(),
          exercise: e.exercise,
          prescription: { ...e.prescription, id: Crypto.randomUUID() },
          skipped: false,
        })),
      }));
      void store.sync();
      router.replace({ pathname: '/workout/[id]', params: { id: sessionId } });
    });
  return (
    <TrainFrame title={t('trainRepeatTitle')}>
      {active && <RecoveryCard workout={active} />}
      <DayWorkoutCard
        on={active ? 'tonal' : 'accent'}
        when={longDay(source.localDate, today)}
        name={plan.name}
        line={t('trainRepeatBody')}
        exercises={plan.exercises}
        items={plan.exercises.map((e, i) => setsItem(e, i, profile.weightUnit))}
      >
        {!active && (
          <AppButton
            label={t('trainStartAction')}
            icon="play_arrow"
            size="logger"
            loading={busy}
            onPress={() => void start()}
          />
        )}
        <ActionFailure failure={failure} />
      </DayWorkoutCard>
    </TrainFrame>
  );
}

/** One exercise with every set it had, a line each: "Set 2 · 62.5 kg × 6 (+2.5 kg)". */
const setsItem = (e: RepeatExercise, index: number, unit: 'kg' | 'lb'): RoutineItem => ({
  key: `${index}-${e.exercise.id}`,
  exerciseId: e.exercise.id,
  name: e.exercise.name,
  line: e.sets.map((s) => setLine(s, e, unit)).join('\n'),
  done: false,
});

function setLine(s: RepeatSet, e: RepeatExercise, unit: 'kg' | 'lb'): string {
  const line = tf('trainSetLine', {
    n: formatNumber(s.source.setNumber),
    value: setValueText(s, e.exercise, unit),
  });
  if (!s.deltaLoadKg) return line;
  const delta = `${s.deltaLoadKg > 0 ? '+' : '\u2212'}${formatWeight(Math.abs(s.deltaLoadKg), unit)}`;
  return `${line} (${delta})`;
}
