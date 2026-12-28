import { useRouter } from 'expo-router';
import { localDateAt, type PlanDay, type Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useAction } from '../parts/use-action';
import { scratchName, type NextPlanned } from '../schedule/plan-schedule';
import { activeWorkout, startOffers } from './start-model';

/**
 * Starts a workout with as few steps as the rules allow (docs/24, T5 and T6). A plan day that could complete a planned date
 * asks which one first (PRD 6.3: never guessed); with nothing to choose, the press is the start.
 */
export function useStartDay() {
  const { data, store, profile } = useMember();
  const router = useRouter();
  const { run, busy, failure } = useAction();

  const open = (id: string) => router.push({ pathname: '/workout/[id]', params: { id } });

  const startDay = (programme: Programme, day: PlanDay) => {
    const asks =
      activeWorkout(data.sessions) !== null ||
      startOffers(data.occurrences, programme.id, day.id, new Date().toISOString()).length > 0;
    if (asks)
      return router.push({
        pathname: '/workout-start',
        params: { programmeId: programme.id, dayId: day.id },
      });
    void run(async () => {
      const id = await store.startWorkout(day.name, day, programme);
      void store.sync();
      open(id);
    });
  };

  /**
   * A planned workout, by name: nothing is left to ask. Today's whose day has passed since it was drawn is asked about; one the
   * member picked by its own date (`chosen`) is the one they mean.
   */
  const startPlanned = (
    { occurrence, programme, day }: NextPlanned,
    { chosen = false }: { chosen?: boolean } = {},
  ) => {
    if (activeWorkout(data.sessions)) return router.push('/workout-start');
    if (!chosen && occurrence.date !== localDateAt(new Date(), profile.timezone))
      return router.push({
        pathname: '/workout-start',
        params: { occurrenceId: occurrence.id },
      });
    void run(async () => {
      const id = await store.startWorkout(day.name, day, programme, occurrence);
      void store.sync();
      open(id);
    });
  };

  /** A workout with no plan: the exercise list opens with it, since that is the only thing to do next. */
  const startScratch = () => {
    if (activeWorkout(data.sessions)) return router.push('/workout-start');
    void run(async () => {
      const id = await store.startWorkout(scratchName(new Date(), profile.timezone));
      void store.sync();
      open(id);
      router.push({ pathname: '/exercises', params: { sessionId: id } });
    });
  };

  return { startDay, startPlanned, startScratch, busy, failure };
}
