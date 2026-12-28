import { useState } from 'react';
import { View } from 'react-native';
import { addDays, type TodaySummary } from '@fitlog/domain';
import type { useMember } from '@/data/MemberProvider';
import { formatCount, formatNumber, t, tf } from '@/lib/i18n';
import { followedPlan } from '@/features/training/schedule/plan-schedule';
import { planWeek, weekDays, weekTally } from '@/features/training/schedule/plan-week';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';
import { PickedDay } from './PickedDay';
import { WeekStrip } from './WeekStrip';
import { WorkoutCard } from './WorkoutCard';

type Member = ReturnType<typeof useMember>;

/**
 * The top of Today: the week in one row, and one card with the day that is picked, today unless the member presses another. The
 * week and the workout are one thing, so there is one place to look.
 */
export function PlanCard({
  summary,
  member,
  date,
}: {
  summary: TodaySummary;
  member: Member;
  date: string;
}) {
  const { theme } = useTheme();
  // Kept with the day it was picked on, so that at midnight the card is today's again.
  const [pick, setPick] = useState({ on: date, date });
  const week = shownWeek(member, date);
  const day = pick.on === date && pick.date !== date ? pickedOf(week.days, pick.date) : undefined;
  const line = weekLine(summary, week);
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ gap: theme.spacing.xs }}>
        <AppText variant="titleMedium" tone={line.reached ? 'accent' : 'default'}>
          {line.text}
        </AppText>
        <WeekStrip
          days={week.days}
          today={date}
          picked={day?.date ?? date}
          planned={week.planned}
          onPick={(picked) => setPick({ on: date, date: picked })}
        />
      </View>
      {day ? (
        <>
          <PickedDay key={day.date} day={day} member={member} today={date} planned={week.planned} />
          <AppButton
            label={t('dayBackToday')}
            variant="outline"
            onPress={() => setPick({ on: date, date })}
          />
        </>
      ) : (
        <WorkoutCard summary={summary} member={member} />
      )}
    </View>
  );
}

const pickedOf = (days: ReturnType<typeof weekDays>, date: string) =>
  days.find((d) => d.date === date);

/** This week, or next week when a new plan starts then and this one holds nothing at all. */
function shownWeek({ data }: Member, date: string) {
  const plan = followedPlan(data.programmes, data.occurrences, date);
  const weekOf = (day: string) => planWeek(plan, data.occurrences, data.sessions, date, day);
  const rows = weekOf(date);
  const ahead = plan && rows.every((r) => r.state === 'free') ? weekOf(addDays(date, 7)) : [];
  const next = weekTally(ahead).planned > 0;
  const shown = next ? ahead : rows;
  return { days: weekDays(shown), tally: weekTally(shown), planned: plan !== null, next };
}

/** One count for the week: the plan's workouts, or without a plan the member's own goal. */
function weekLine(
  { week }: TodaySummary,
  { tally, next }: ReturnType<typeof shownWeek>,
): { text: string; reached: boolean } {
  if (next)
    return {
      text: tf('weekNext', { count: formatCount('sessionCount', tally.planned) }),
      reached: false,
    };
  const { done, goal } =
    tally.planned > 0
      ? { done: tally.done, goal: tally.planned }
      : { done: week.completed, goal: week.goal };
  if (goal === null) return { text: t('trainSchedThisWeek'), reached: false };
  if (done >= goal && done > 0)
    return { text: t(tally.planned > 0 ? 'weekAllDone' : 'todayWeekClosed'), reached: true };
  return {
    text: tf('weekProgress', { done: formatNumber(done), goal: formatNumber(goal) }),
    reached: false,
  };
}
