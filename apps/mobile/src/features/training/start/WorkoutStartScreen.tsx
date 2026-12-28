import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import type { PlanDay, Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, ListRow } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { DayWorkoutCard, withName } from '../parts/DayWorkoutCard';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { dayTitle } from '../programmes/focus';
import { activeDays } from '../programmes/programme-model';
import { plannedItems } from '../programmes/RoutineList';
import { StarterList } from '../programmes/StarterList';
import { nextPlanned } from '../schedule/plan-schedule';
import { RecoveryCard } from './RecoveryCard';
import { activeWorkout, defaultChoice, startOffers, type Offered } from './start-model';
import { useStartDay } from './use-start-day';

interface Picked {
  programme: Programme;
  day: PlanDay;
}

/**
 * E-01: choose what to train, then confirm with Start (PRD 6.3, AC38). A plan day that could complete a planned date asks
 * which: starting from an exact date preselects it; any other start defaults to an extra workout and offers today's and
 * missed days up to seven days back. With no such date there is nothing to ask. A Tuesday workout completes Monday only when
 * Monday is picked; nothing is inferred from the exercises.
 */
export function WorkoutStartScreen() {
  const params = useLocalSearchParams<{
    occurrenceId?: string;
    programmeId?: string;
    dayId?: string;
  }>();
  const { data } = useMember();
  const fromOccurrence = params.occurrenceId
    ? data.occurrences.find((o) => o.id === params.occurrenceId)
    : undefined;
  const programmeId = fromOccurrence?.programmeId ?? params.programmeId;
  const dayId = fromOccurrence?.dayId ?? params.dayId;
  const [picked, setPicked] = useState<Picked | null>(() => {
    const programme = data.programmes.find((p) => p.id === programmeId && !p.archived);
    const day = programme ? activeDays(programme).find((d) => d.id === dayId) : undefined;
    return programme && day ? { programme, day } : null;
  });
  const active = activeWorkout(data.sessions);
  if (params.occurrenceId && !fromOccurrence) return <NotAvailable />;
  if (active)
    return (
      <TrainFrame title={t('trainStartTitle')}>
        <RecoveryCard workout={active} />
      </TrainFrame>
    );
  if (!picked) return <PickWorkout onPick={setPicked} />;
  return (
    <ConfirmStart
      picked={picked}
      occurrenceId={
        // Another day picked from the list is a start of its own, whatever the screen was opened for.
        fromOccurrence?.dayId === picked.day.id ? fromOccurrence.id : null
      }
    />
  );
}

/** The chosen plan day: what is in it, which planned date it completes when there is a choice, and Start. */
function ConfirmStart({ picked, occurrenceId }: { picked: Picked; occurrenceId: string | null }) {
  const { data, store } = useMember();
  const router = useRouter();
  const { run, busy, failure } = useAction();
  const [choice, setChoice] = useState(() => defaultChoice(occurrenceId));
  const { programme, day } = picked;
  const offers = startOffers(data.occurrences, programme.id, day.id, new Date().toISOString());
  const begin = () =>
    run(async () => {
      const chosen = data.occurrences.find(
        (o) => o.id === choice && offers.some((x) => x.id === o.id),
      );
      const id = await (chosen
        ? store.startWorkout(day.name, day, programme, chosen)
        : store.startWorkout(day.name, day, programme));
      void store.sync();
      router.replace({ pathname: '/workout/[id]', params: { id } });
    });
  return (
    <TrainFrame title={t('trainStartTitle')}>
      {offers.length > 0 && <CountsToward offers={offers} choice={choice} onChoose={setChoice} />}
      <DayWorkoutCard
        when={programme.name}
        name={day.name}
        exercises={day.exercises}
        items={plannedItems(day.exercises)}
      >
        <AppButton
          label={t('trainStartAction')}
          icon="play_arrow"
          size="logger"
          loading={busy}
          onPress={() => void begin()}
        />
        <ActionFailure failure={failure} />
      </DayWorkoutCard>
    </TrainFrame>
  );
}

function CountsToward({
  offers,
  choice,
  onChoose,
}: {
  offers: readonly Offered[];
  choice: string;
  onChoose: (id: string) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('trainStartCountsToward')}
      </AppText>
      {offers.map((o) => (
        <Choice
          key={o.id}
          label={tf(o.offer === 'today' ? 'trainStartToday' : 'trainStartMissed', {
            date: formatDate(o.date, 'weekdayDayMonth'),
          })}
          selected={choice === o.id}
          onPress={() => onChoose(o.id)}
        />
      ))}
      <Choice
        label={t('trainStartUnscheduled')}
        selected={choice === 'unscheduled' || !offers.some((o) => o.id === choice)}
        onPress={() => onChoose('unscheduled')}
      />
      <AppText variant="caption" tone="muted">
        {t('trainStartUnscheduledHint')}
      </AppText>
    </View>
  );
}

/** Nothing chosen yet: the plan's days first, or the ready-made plans for a member with none; and always a start without one. */
function PickWorkout({ onPick }: { onPick: (picked: Picked) => void }) {
  const { data, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { startScratch, busy, failure } = useStartDay();
  const today = useLocalToday(profile.timezone);
  const next = nextPlanned(data.programmes, data.occurrences, today);
  const plans = [...data.programmes.filter((p) => !p.archived)]
    .sort((a, b) => Number(b.current) - Number(a.current))
    .map((programme) => ({
      programme,
      days: activeDays(programme).filter((d) => d.exercises.length > 0),
    }))
    .filter(({ days }) => days.length > 0);
  return (
    <TrainFrame title={t('trainStartTitle')}>
      {plans.map(({ programme, days }) => (
        <View key={programme.id} style={{ gap: theme.spacing.sm }}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {programme.name}
          </AppText>
          {days.map((day) => (
            <PlanDayRow
              key={day.id}
              day={day}
              next={next?.programme.id === programme.id && next.day.id === day.id}
              onPress={() => onPick({ programme, day })}
            />
          ))}
        </View>
      ))}
      <AppButton
        label={t('trainStartScratch')}
        variant={plans.length > 0 ? 'secondary' : 'primary'}
        icon="play_arrow"
        loading={busy}
        onPress={startScratch}
      />
      <AppText variant="caption" tone="muted">
        {t('trainStartScratchHint')}
      </AppText>
      <ActionFailure failure={failure} />
      {plans.length === 0 && (
        <StarterList
          onChosen={(id) => router.replace({ pathname: '/programme/[id]', params: { id } })}
        />
      )}
    </TrainFrame>
  );
}

/** What a plan day trains, its own name and its size; the one the calendar has next says so. */
function PlanDayRow({ day, next, onPress }: { day: PlanDay; next: boolean; onPress: () => void }) {
  const { title, name } = dayTitle(day.name, day.exercises);
  const count = formatCount('exerciseCount', day.exercises.length);
  return (
    <ListRow
      title={title}
      supporting={name === null ? count : withName(name, count)}
      {...(next ? { trailingText: t('trainStartNext') } : {})}
      onPress={onPress}
    />
  );
}
