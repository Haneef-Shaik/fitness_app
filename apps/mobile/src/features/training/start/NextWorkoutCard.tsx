import { useRouter } from 'expo-router';
import { formatDate, t } from '@/lib/i18n';
import { AppButton } from '@/ui';
import { DayWorkoutCard } from '../parts/DayWorkoutCard';
import { ActionFailure } from '../parts/use-action';
import { plannedItems } from '../programmes/RoutineList';
import type { NextPlanned } from '../schedule/plan-schedule';
import { useStartDay } from './use-start-day';

/**
 * The next workout of the plan in use, with what is in it. Today's is the loud one and starts from here, as it does from Today; a
 * later one says when it is, so a rest day never looks like a broken plan.
 */
export function NextWorkoutCard({ next, today }: { next: NextPlanned; today: string }) {
  const router = useRouter();
  const { startPlanned, busy, failure } = useStartDay();
  const { day, occurrence, programme } = next;
  const due = occurrence.date === today;
  return (
    <DayWorkoutCard
      testID="next-workout"
      on={due ? 'accent' : 'tonal'}
      when={t(due ? 'today' : 'trainHubNextUp')}
      name={day.name}
      line={due ? undefined : formatDate(occurrence.date, 'weekdayDayMonth')}
      exercises={day.exercises}
      items={plannedItems(day.exercises)}
    >
      {due ? (
        <AppButton
          label={t('startWorkout')}
          icon="play_arrow"
          size="logger"
          loading={busy}
          onPress={() => startPlanned(next)}
        />
      ) : (
        <AppButton
          label={t('trainHubSeePlan')}
          variant="outline"
          onPress={() => router.push({ pathname: '/programme/[id]', params: { id: programme.id } })}
        />
      )}
      <ActionFailure failure={failure} />
    </DayWorkoutCard>
  );
}
