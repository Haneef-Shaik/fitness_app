import { useRouter } from 'expo-router';
import { View } from 'react-native';
import type { PlanDay, TodaySummary, WorkoutSession } from '@fitlog/domain';
import type { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card } from '@/ui';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { ActionFailure } from '@/features/training/parts/use-action';
import { Ink } from '@/features/training/parts/Ink';
import { completedSessions } from '@/features/training/history/history-model';
import {
  plannedItems,
  progressItems,
  RoutineCard,
} from '@/features/training/programmes/RoutineList';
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
 * The one card that answers "what do I train today?" (docs/24, T2): resume what is running, start today's workout, see that
 * it is done, see when the next one is, or, with no plan, choose one or train without one.
 */
export function WorkoutCard({ summary, member }: CardProps) {
  const { data } = member;
  if (summary.workout.action !== 'choose')
    return <StartOrResume summary={summary} member={member} />;
  const done = completedSessions(data.sessions).find((s) => s.localDate === summary.date);
  if (done) return <DoneToday done={done} summary={summary} member={member} />;
  if (followedPlan(data.programmes, data.occurrences, summary.date))
    return <RestDay summary={summary} member={member} />;
  return <NoPlan member={member} />;
}

function StartOrResume({ summary, member }: CardProps) {
  const { run, error, busy } = useWorkoutAction(summary.workout);
  const w = summary.workout;
  const resuming =
    w.action === 'resume' ? member.data.sessions.find((s) => s.id === w.sessionId) : undefined;
  const day =
    w.action === 'start'
      ? member.data.programmes
          .find((p) => p.id === w.programmeId)
          ?.days.find((d) => d.id === w.dayId)
      : undefined;
  return (
    <WithRoutine
      title={t(resuming ? 'routineSoFar' : 'routineToday')}
      items={resuming ? progressItems(resuming) : plannedItems(day?.exercises ?? [])}
    >
      <Hero
        label={t(w.action === 'resume' ? 'activeWorkout' : 'todayPlanLabel')}
        title={resuming?.name ?? day?.name ?? t('scratchWorkout')}
        {...(day ? { line: sizeOf(day) } : {})}
      >
        <AppButton
          label={t(w.action === 'resume' ? 'resumeWorkout' : 'startWorkout')}
          variant="secondary"
          icon="play_arrow"
          loading={busy}
          onPress={() => void run()}
        />
        {!!error && <AppText tone="error">{error}</AppText>}
      </Hero>
    </WithRoutine>
  );
}

function DoneToday({ done, summary, member }: CardProps & { done: WorkoutSession }) {
  const router = useRouter();
  const next = nextPlanned(member.data.programmes, member.data.occurrences, summary.date);
  return (
    <Hero
      label={t('todayDone')}
      title={done.name}
      {...(next
        ? { line: tf('todayNext', { name: next.day.name, date: weekday(next.occurrence.date) }) }
        : {})}
    >
      <AppButton
        label={t('todaySeeWorkout')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/session/[id]', params: { id: done.id } })}
      />
      <AppButton
        label={t('trainStartOther')}
        variant="outline"
        onPress={() => router.push('/workout-start')}
      />
    </Hero>
  );
}

/** A plan is in use and nothing is due: a rest day, or a plan whose workouts are not on the calendar yet. */
function RestDay({ summary, member }: CardProps) {
  const router = useRouter();
  const { programmes, occurrences } = member.data;
  const plan = followedPlan(programmes, occurrences, summary.date)!;
  const next = nextPlanned(programmes, occurrences, summary.date);
  return (
    <WithRoutine
      title={next ? tf('routineIn', { name: next.day.name }) : ''}
      items={next ? plannedItems(next.day.exercises) : []}
    >
      {!next && <PlanCalendarNotice programme={plan} />}
      <Card tone="tonal" radius="hero" testID="today-rest">
        <Ink on="tonal" variant="label">
          {t(next ? 'todayChooseTitle' : 'planYours')}
        </Ink>
        <Ink on="tonal" variant="headline">
          {next ? t('todayRest') : plan.name}
        </Ink>
        {next && (
          <Ink on="tonal">
            {tf('todayNext', { name: next.day.name, date: weekday(next.occurrence.date) })}
          </Ink>
        )}
        <AppButton
          label={t(next ? 'todayTrainAnyway' : 'todayChoose')}
          variant={next ? 'outline' : 'primary'}
          onPress={() => router.push('/workout-start')}
        />
      </Card>
    </WithRoutine>
  );
}

/** No plan. Someone who has trained before most often wants the last one again; someone new needs a plan or an open start. */
function NoPlan({ member }: { member: Member }) {
  const router = useRouter();
  const { startScratch, busy, failure } = useStartDay();
  const last = completedSessions(member.data.sessions)[0];
  return (
    <Hero
      label={t(last ? 'todayChooseTitle' : 'todayStartHere')}
      title={t(last ? 'todayReady' : 'todayChoosePlan')}
      {...(last ? {} : { line: t('todayChoosePlanBody') })}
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
    </Hero>
  );
}

/** "5 exercises · 16 sets"; an empty day says only that it has no exercises. */
function sizeOf(day: PlanDay): string {
  const first = formatCount('exerciseCount', day.exercises.length);
  const sets = day.exercises.reduce((n, e) => n + e.sets, 0);
  return sets > 0 ? tf('loggerPair', { first, second: formatCount('setCount', sets) }) : first;
}

/** The loud card first, with its button in reach, then what is in that workout. */
function WithRoutine({
  children,
  ...routine
}: React.PropsWithChildren<React.ComponentProps<typeof RoutineCard>>) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      {children}
      <RoutineCard {...routine} />
    </View>
  );
}

const weekday = (date: string) => formatDate(date, 'weekdayDayMonth');

/** The loud card of the screen: what it is about, its name, and what to do. */
function Hero({
  label,
  title,
  line,
  children,
}: React.PropsWithChildren<{ label: string; title: string; line?: string }>) {
  const { theme } = useTheme();
  return (
    <Card
      testID="today-hero"
      tone="accent"
      style={{ padding: theme.spacing.xl, borderRadius: theme.radius.hero }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <View style={{ flex: 1, gap: theme.spacing.sm }}>
          <Ink on="accent" variant="label">
            {label}
          </Ink>
          <Ink on="accent" variant="headline">
            {title}
          </Ink>
          {!!line && <Ink on="accent">{line}</Ink>}
        </View>
        <MomentumAsset name="imgCookie12" size={theme.dimensions.heroArt} />
      </View>
      {children}
    </Card>
  );
}
