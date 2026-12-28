import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { addDays, effectiveStatus, type Occurrence, type Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { rescheduleOccurrence } from '@/data/api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, DateField, StatePanel } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { withName } from '../parts/DayWorkoutCard';
import { sessionTitle } from '../parts/format';
import { TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { dayTitle } from '../programmes/focus';
import { isSchedulable } from '../programmes/programme-model';
import { MoveSheet } from './MoveSheet';
import { PlannedRow } from './PlannedRow';
import { followedPlan, plannedWeeks, planCalendar, type PlannedWeek } from './plan-schedule';
import { PlanCalendarNotice } from './PlanCalendarNotice';
import { putOnCalendar } from './use-adopt-plan';

const DAYS_AHEAD = 30;
const DAYS_BACK = 7;
/** How far ahead a plan may start: a year, the length of calendar the server fills. */
const START_WITHIN = 365;

/**
 * C-08 calendar: what is coming up in the next month, week by week, then the past week with what was done or missed. Starting one goes
 * through the Counts toward step, so a missed Monday is completed only when chosen (PRD 6.3, AC38). Moving a workout and
 * choosing when a plan starts need a connection: offline it says so and keeps the plan.
 */
export function ScheduleScreen() {
  const { programmeId } = useLocalSearchParams<{ programmeId?: string }>();
  const { data, profile, offline, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const today = useLocalToday(profile.timezone);
  const [movingId, setMovingId] = useState<string | null>(null);
  const programme =
    data.programmes.find((p) => p.id === programmeId && !p.archived) ??
    (programmeId ? null : followedPlan(data.programmes, data.occurrences, today));
  const shown = data.occurrences
    .filter(
      (o) =>
        o.status !== 'cancelled' &&
        o.date >= addDays(today, -DAYS_BACK) &&
        o.date <= addDays(today, DAYS_AHEAD) &&
        (!programmeId || o.programmeId === programmeId),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const upcoming = shown.filter((o) => o.date >= today);
  const past = shown.filter((o) => o.date < today).reverse();
  const manyPlans = new Set(shown.map((o) => o.programmeId)).size > 1;
  const move = (o: Occurrence, date: string) => {
    setMovingId(null);
    void run(() =>
      store.onlineWrite(async () => {
        // A finished workout still waiting to go out may already hold this one: the server decides after it arrives.
        await store.sync();
        await rescheduleOccurrence(o.id, o.revision, date);
      }),
    );
  };
  const moving = shown.find((o) => o.id === movingId) ?? null;
  const row = (o: Occurrence) => {
    const plan = data.programmes.find((x) => x.id === o.programmeId);
    const status = effectiveStatus(o, today);
    const session = data.sessions.find((s) => s.id === o.sessionId);
    const day = plan?.days.find((d) => d.id === o.dayId);
    // A finished workout is named by what was logged, as in history.
    const { title, name } =
      status === 'completed' && session
        ? sessionTitle(session)
        : dayTitle(day?.name ?? '', day?.exercises ?? []);
    const planName = manyPlans ? (plan?.name ?? null) : null;
    const open = (status === 'pending' || status === 'missed') && o.sessionId === null;
    return (
      <PlannedRow
        key={o.id}
        occurrence={o}
        title={title}
        name={name === null ? planName : withName(name, planName)}
        session={session}
        today={today}
        sharesDate={shown.filter((x) => x.date === o.date).length > 1}
        moveDisabled={offline || busy}
        {...(open && o.date <= today
          ? {
              onStart: () =>
                router.push({ pathname: '/workout-start', params: { occurrenceId: o.id } }),
            }
          : {})}
        {...(open ? { onMove: () => setMovingId(o.id) } : {})}
      />
    );
  };
  const section = (title: string, rows: readonly Occurrence[]) =>
    rows.length > 0 && (
      <View key={title} style={{ gap: theme.spacing.sm }}>
        <AppText variant="titleMedium" accessibilityRole="header">
          {title}
        </AppText>
        <Card style={{ paddingVertical: theme.spacing.sm, gap: 0 }}>{rows.map(row)}</Card>
      </View>
    );
  return (
    <TrainFrame title={t('calendar')}>
      {offline && <Banner kind="offline" message={t('trainSchedNeedsConnection')} />}
      <ActionFailure failure={failure} />
      {programme && !programmeId && <PlanCalendarNotice programme={programme} />}
      {programme && programmeId && isSchedulable(programme) && (
        <StartFrom
          programme={programme}
          today={today}
          again={planCalendar(programme, data.occurrences, today) === 'scheduled'}
        />
      )}
      {plannedWeeks(upcoming, today).map((week) => section(weekTitle(week), week.rows))}
      {section(t('trainSchedPast'), past)}
      {shown.length === 0 && !programmeId && (
        <StatePanel
          kind="empty"
          title={t('trainSchedNothing')}
          body={t(programme ? 'trainSchedNothingPlan' : 'trainSchedNothingBody')}
          {...(programme
            ? {}
            : {
                action: {
                  label: t('todaySeePlans'),
                  onPress: () => router.push('/programmes'),
                },
              })}
        />
      )}
      <MoveSheet
        occurrence={moving}
        today={today}
        onDismiss={() => setMovingId(null)}
        onPick={move}
      />
    </TrainFrame>
  );
}

const weekTitle = ({ when, start }: PlannedWeek) =>
  when === 'later'
    ? tf('trainSchedWeekOf', { date: formatDate(start, 'dayMonth') })
    : t(when === 'this' ? 'trainSchedThisWeek' : 'trainSchedNextWeek');

/** Which day a plan starts on. Choosing again replaces the workouts still to come, and never touches what was done. */
function StartFrom({
  programme,
  today,
  again,
}: {
  programme: Programme;
  today: string;
  again: boolean;
}) {
  const { store, profile, offline } = useMember();
  const { run, busy, failure } = useAction();
  const [picked, setPicked] = useState(today);
  // Left open past midnight, the day first offered is over: the plan starts today at the earliest.
  const from = picked < today ? today : picked;
  if (planCalendar(programme, [], today) === 'needs_days')
    return <PlanCalendarNotice programme={programme} />;
  return (
    <Card>
      <AppText variant="titleMedium">{programme.name}</AppText>
      <AppText tone="muted">{t(again ? 'trainSchedAgainHint' : 'scheduleHint')}</AppText>
      <DateField
        label={t('scheduleFrom')}
        value={from}
        onChange={setPicked}
        placeholder={t('scheduleFrom')}
        openYear={Number(today.slice(0, 4))}
        min={today}
        max={addDays(today, START_WITHIN)}
      />
      <ActionFailure failure={failure} />
      <AppButton
        label={t(again ? 'trainSchedAgain' : 'planAddToCalendar')}
        variant={again ? 'secondary' : 'primary'}
        loading={busy}
        disabled={offline}
        onPress={() => void run(() => putOnCalendar(store, programme.id, from, profile.timezone))}
      />
    </Card>
  );
}
