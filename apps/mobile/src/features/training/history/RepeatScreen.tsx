import { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useMember } from '@/data/MemberProvider';
import { formatDate, formatNumber, formatCount, formatWeight, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, StatePanel } from '@/ui';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { RecoveryCard } from '../start/RecoveryCard';
import { activeWorkout } from '../start/start-model';
import { ActionFailure, useAction } from '../parts/use-action';
import { repeatPlan } from './history-model';

/** F-05: an earlier workout as a plan. Each set names the workout and set it came from; none is logged until the member logs it (PRD 7.1). */
export function RepeatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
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
      <AppText tone="muted">{t('trainRepeatBody')}</AppText>
      {plan.exercises.map((e) => (
        <Card key={e.exercise.id + e.prescription.sets + e.sets[0]!.source.setNumber}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {e.exercise.name}
          </AppText>
          {e.sets.map((s) => (
            <View key={s.source.setNumber} style={{ gap: theme.spacing.xs }}>
              <AppText variant="bodyLarge">
                {s.loadKg === null
                  ? t('trainRepeatLoadUnset')
                  : formatWeight(s.loadKg, profile.weightUnit)}{' '}
                × {s.reps === null ? '–' : formatCount('repCount', s.reps)}
              </AppText>
              <AppText variant="bodySmall" tone="muted">
                {tf('trainRepeatSource', {
                  date: formatDate(s.source.localDate),
                  n: formatNumber(s.source.setNumber),
                })}
                {s.deltaLoadKg !== null && s.deltaLoadKg !== 0
                  ? ` · ${tf('trainRepeatDelta', { delta: (s.deltaLoadKg > 0 ? '+' : '') + formatWeight(s.deltaLoadKg, profile.weightUnit) })}`
                  : ''}
              </AppText>
            </View>
          ))}
        </Card>
      ))}
      <ActionFailure failure={failure} />
      {active ? (
        <RecoveryCard workout={active} />
      ) : (
        <AppButton
          label={t('trainRepeatStart')}
          loading={busy}
          onPress={() => {
            void start();
          }}
        />
      )}
    </TrainFrame>
  );
}
