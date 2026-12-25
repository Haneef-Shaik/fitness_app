import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatCount, formatDate, t, tf } from '@/lib/i18n';
import { AppButton, Card } from '@/ui';
import { Ink } from '../parts/Ink';
import { ActionFailure } from '../parts/use-action';
import type { NextPlanned } from '../schedule/plan-schedule';
import { useStartDay } from './use-start-day';

/**
 * The next workout of the plan in use, with what is in it. Today's is the loud one and starts from here, as it does from Today;
 * a later one says when it is, so a rest day never looks like a broken plan.
 */
export function NextWorkoutCard({ next, today }: { next: NextPlanned; today: string }) {
  const router = useRouter();
  const { startPlanned, busy, failure } = useStartDay();
  const { day, occurrence, programme } = next;
  const due = occurrence.date === today;
  const on = due ? 'accent' : 'tonal';
  return (
    <Card tone={on} radius="hero" testID="next-workout">
      <Ink on={on} variant="label">
        {t(due ? 'trainHubToday' : 'trainHubNextUp')}
      </Ink>
      <View>
        <Ink on={on} variant="headline">
          {day.name}
        </Ink>
        <Ink on={on}>
          {tf('loggerPair', {
            first: formatDate(occurrence.date, 'weekdayDayMonth'),
            second: formatCount('exerciseCount', day.exercises.length),
          })}
        </Ink>
      </View>
      <Ink on={on} variant="bodySmall">
        {day.exercises.map((e) => e.exercise.name).join(', ')}
      </Ink>
      {due ? (
        <AppButton
          label={tf('trainHubStartDay', { name: day.name })}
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
    </Card>
  );
}
