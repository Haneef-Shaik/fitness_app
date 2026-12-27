import { useRouter } from 'expo-router';
import type { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf } from '@/lib/i18n';
import { AppButton } from '@/ui';
import { DayWorkoutCard } from '@/features/training/parts/DayWorkoutCard';
import { ActionFailure } from '@/features/training/parts/use-action';
import { plannedItems, progressItems } from '@/features/training/programmes/RoutineList';
import type { WeekDay, WeekRow } from '@/features/training/schedule/plan-week';
import { useStartDay } from '@/features/training/start/use-start-day';
import { freeText } from './WeekStrip';
import { DoneCard } from './WorkoutCard';

type Member = ReturnType<typeof useMember>;

/** Another day of the week, as the same card as today's: what was done, what can still be done, or what is coming. */
export function PickedDay({
  day,
  ...shared
}: {
  day: WeekDay;
  member: Member;
  today: string;
  planned: boolean;
}) {
  const when = formatDate(day.date, 'weekdayDayMonth');
  return day.rows.map((row) => <Row key={row.key} row={row} when={when} {...shared} />);
}

interface RowProps {
  row: WeekRow;
  when: string;
  member: Member;
}

function Row({
  row,
  when,
  member,
  today,
  planned,
}: RowProps & { today: string; planned: boolean }) {
  const session = member.data.sessions.find((s) => s.id === row.sessionId);
  if (session && row.state !== 'active')
    return (
      <DoneCard
        done={session}
        when={when}
        testID="picked-day"
        line={
          session.localDate === row.date
            ? undefined
            : tf('dayDoneOn', { date: formatDate(session.localDate, 'weekdayDayMonth') })
        }
      />
    );
  if (session) return <Running workout={session} when={when} />;
  if (row.state === 'free') {
    const title = freeText(row.date, today, planned);
    return <DayWorkoutCard on="tonal" testID="picked-day" when={when} name={title} title={title} />;
  }
  return <Planned row={row} when={when} member={member} />;
}

function Running({
  workout,
  when,
}: {
  workout: NonNullable<Member['data']['sessions'][number]>;
  when: string;
}) {
  const router = useRouter();
  return (
    <DayWorkoutCard
      testID="picked-day"
      when={when}
      name={workout.name}
      line={t('activeWorkout')}
      exercises={workout.instances}
      items={progressItems(workout)}
    >
      <AppButton
        label={t('resumeWorkout')}
        variant="secondary"
        icon="play_arrow"
        onPress={() => router.push({ pathname: '/workout/[id]', params: { id: workout.id } })}
      />
    </DayWorkoutCard>
  );
}

/**
 * A planned workout with nothing of it on this phone: a missed one starts from here, one still to come is only shown (PRD 6.3:
 * never before its day). The start is offered only when it can work, so not while the day is held by a workout still to be
 * removed, by one that is on another phone, or once the day has left the plan.
 */
function Planned({ row, when, member }: RowProps) {
  const { startPlanned, busy, failure } = useStartDay();
  const occurrence = member.data.occurrences.find((o) => o.id === row.occurrenceId);
  const programme = member.data.programmes.find((p) => p.id === occurrence?.programmeId);
  const day = programme?.days.find((d) => d.id === occurrence?.dayId);
  const missed = row.state === 'missed' && day !== undefined;
  const held = missed && occurrence?.sessionId !== null;
  return (
    <DayWorkoutCard
      on="tonal"
      testID="picked-day"
      when={when}
      name={day?.name ?? t('relinkRemovedDay')}
      line={lineOf(row.state, missed, held)}
      exercises={day?.exercises ?? []}
      items={plannedItems(day?.exercises ?? [])}
    >
      {missed && !held && occurrence && programme && day && (
        <AppButton
          label={t('dayDoNow')}
          icon="play_arrow"
          loading={busy}
          onPress={() => startPlanned({ occurrence, programme, day }, { chosen: true })}
        />
      )}
      <ActionFailure failure={failure} />
    </DayWorkoutCard>
  );
}

function lineOf(state: WeekRow['state'], missed: boolean, held: boolean): string | undefined {
  if (state === 'done' || state === 'active') return t('dayElsewhere');
  if (held) return t('dayWaits');
  return missed ? t('dayMissed') : undefined;
}
