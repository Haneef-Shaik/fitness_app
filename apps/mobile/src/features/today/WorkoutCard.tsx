import { useRouter } from 'expo-router';
import type { TodaySummary, WorkoutSession } from '@fitlog/domain';
import type { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { AppButton, AppText } from '@/ui';
import { DayWorkoutCard } from '@/features/training/parts/DayWorkoutCard';
import { ActionFailure } from '@/features/training/parts/use-action';
import { completedSessions } from '@/features/training/history/history-model';
import { exerciseDone, trainedIn } from '@/features/training/logger/logger-model';
import { dayTitle } from '@/features/training/programmes/focus';
import { doneItems, plannedItems, progressItems } from '@/features/training/programmes/RoutineList';
import { followedPlan, nextPlanned } from '@/features/training/schedule/plan-schedule';
import { PlanCalendarNotice } from '@/features/training/schedule/PlanCalendarNotice';
import { useStartDay } from '@/features/training/start/use-start-day';
import { useWorkoutAction } from './use-workout-action';

type Member = ReturnType<typeof useMember>;
interface CardProps {
  summary: TodaySummary;
  member: Member;
}

/**
 * The one card that answers "what do I do today?" (docs/24, T2): carry on with what is running, start today's workout, see that
 * it is done, see when the next one is, or, with no plan, choose one or train without one.
 */
export function WorkoutCard({ summary, member }: CardProps) {
  const { data } = member;
  const { workout } = summary;
  if (workout.action !== 'choose') return <StartOrResume summary={summary} member={member} />;
  const done = completedSessions(data.sessions).find((s) => s.localDate === summary.date);
  if (done) return <DoneToday done={done} summary={summary} member={member} />;
  if (followedPlan(data.programmes, data.occurrences, summary.date))
    return <RestDay summary={summary} member={member} />;
  return <NoPlan member={member} />;
}

function StartOrResume({ summary, member }: CardProps) {
  const { run, error, busy } = useWorkoutAction(summary.workout);
  const w = summary.workout;
  const running =
    w.action === 'resume' ? member.data.sessions.find((s) => s.id === w.sessionId) : undefined;
  const day =
    w.action === 'start'
      ? member.data.programmes
          .find((p) => p.id === w.programmeId)
          ?.days.find((d) => d.id === w.dayId)
      : undefined;
  const exercises = day?.exercises ?? [];
  return (
    <DayWorkoutCard
      testID="today-hero"
      when={t(running ? 'activeWorkout' : 'today')}
      name={running?.name ?? day?.name ?? t('scratchWorkout')}
      line={running ? progressLine(running) : day && formatCount('exerciseCount', exercises.length)}
      exercises={running?.instances ?? exercises}
      items={running ? progressItems(running) : plannedItems(exercises)}
    >
      <AppButton
        label={t(running ? 'resumeWorkout' : 'startWorkout')}
        variant="secondary"
        icon="play_arrow"
        loading={busy}
        onPress={() => void run()}
      />
      {!!error && <AppText tone="error">{error}</AppText>}
    </DayWorkoutCard>
  );
}

/** "2 of 6 exercises done"; nothing for a workout with no plan, which has no end to count to. */
function progressLine(workout: WorkoutSession): string | undefined {
  const planned = workout.instances.filter((i) => !i.skipped && i.prescription !== null);
  if (planned.length === 0) return undefined;
  return tf('todayProgress', {
    done: formatNumber(planned.filter((i) => exerciseDone(workout, i)).length),
    total: formatNumber(planned.length),
  });
}

/** What comes after today, in one line; undefined when nothing is planned. */
function nextLine({ summary, member }: CardProps): string | undefined {
  const next = nextPlanned(member.data.programmes, member.data.occurrences, summary.date);
  if (!next) return undefined;
  return tf('todayNext', {
    name: dayTitle(next.day.name, next.day.exercises).title,
    date: formatDate(next.occurrence.date, 'weekdayDayMonth'),
  });
}

function DoneToday({ done, summary, member }: CardProps & { done: WorkoutSession }) {
  const router = useRouter();
  return (
    <DoneCard
      done={done}
      when={t('todayDone')}
      line={nextLine({ summary, member })}
      testID="today-hero"
    >
      <AppButton
        label={t('trainStartOther')}
        variant="outline"
        onPress={() => router.push('/workout-start')}
      />
    </DoneCard>
  );
}

/** A finished workout: what it trained, ticked off, and the way to its numbers. */
export function DoneCard({
  done,
  children,
  ...card
}: React.PropsWithChildren<{
  done: WorkoutSession;
  when: string;
  line?: string | undefined;
  testID?: string;
}>) {
  const router = useRouter();
  return (
    <DayWorkoutCard {...card} name={done.name} exercises={trainedIn(done)} items={doneItems(done)}>
      <AppButton
        label={t('todaySeeWorkout')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/session/[id]', params: { id: done.id } })}
      />
      {children}
    </DayWorkoutCard>
  );
}

/** A plan is in use and nothing is due: a rest day, or a plan whose workouts are not on the calendar yet. */
function RestDay({ summary, member }: CardProps) {
  const router = useRouter();
  const { programmes, occurrences } = member.data;
  const plan = followedPlan(programmes, occurrences, summary.date)!;
  const next = nextPlanned(programmes, occurrences, summary.date);
  return (
    <>
      {!next && <PlanCalendarNotice programme={plan} />}
      <DayWorkoutCard
        on="tonal"
        testID="today-rest"
        when={t(next ? 'today' : 'planYours')}
        name={plan.name}
        title={next ? t('todayRest') : plan.name}
        line={nextLine({ summary, member })}
        items={plannedItems(next?.day.exercises ?? [])}
        heading={t('routineNext')}
      >
        <AppButton
          label={t(next ? 'todayTrainAnyway' : 'todayChoose')}
          variant={next ? 'outline' : 'primary'}
          onPress={() => router.push('/workout-start')}
        />
      </DayWorkoutCard>
    </>
  );
}

/** No plan. Someone who has trained before most often wants the last one again; someone new needs a plan or an open start. */
function NoPlan({ member }: { member: Member }) {
  const router = useRouter();
  const { startScratch, busy, failure } = useStartDay();
  const last = completedSessions(member.data.sessions)[0];
  const title = t(last ? 'todayReady' : 'todayChoosePlan');
  return (
    <DayWorkoutCard
      testID="today-hero"
      when={t(last ? 'today' : 'todayStartHere')}
      name={title}
      title={title}
      line={last ? undefined : t('todayChoosePlanBody')}
    >
      {!last && (
        <AppButton
          label={t('todaySeePlans')}
          variant="secondary"
          onPress={() => router.push('/programmes')}
        />
      )}
      <AppButton
        label={t('trainStartNow')}
        variant={last ? 'secondary' : 'outline'}
        icon="play_arrow"
        loading={busy}
        onPress={startScratch}
      />
      {last && (
        <AppButton
          label={tf('todayRepeat', { name: last.name })}
          variant="outline"
          onPress={() => router.push({ pathname: '/repeat', params: { id: last.id } })}
        />
      )}
      <ActionFailure failure={failure} />
    </DayWorkoutCard>
  );
}
