import { addDays, weekStart } from './calculations.ts';
import { summariseDiary, type DaySummary, type DiaryItem, type DiaryTarget } from './diary.ts';
import type { Goal, Occurrence, WorkoutSession } from './models.ts';
import {
  bodyLatest,
  bodyMovingAverage,
  numericGoalStatus,
  strengthFacts,
  strengthGoalStatus,
  type BodyRecord,
  type DailyValue,
  type NumericGoalStatus,
  type Span,
  type StrengthFact,
  type StrengthGoalStatus,
} from './progress.ts';
import { isEmptyWorkout } from './training.ts';

// Today (PRD 11.3, AC05). Every card is computed from the member's records on read with the same functions the source
// screens use (summariseDiary, bodyLatest, bodyMovingAverage, numericGoalStatus, strengthGoalStatus), so an edit or a
// delete of a meal, a body entry, a set, a session or a goal changes Today exactly as it changes the source screen.

export type TodayWorkout =
  | { action: 'resume'; sessionId: string }
  | { action: 'start'; occurrenceId: string; programmeId: string; dayId: string }
  | { action: 'choose' };
export type TodayGoalProgress = NumericGoalStatus | StrengthGoalStatus | { state: 'manual' };
export interface TodayGoal {
  id: string;
  name: string;
  type: Goal['type'];
  metric: Goal['metric'];
  progress: TodayGoalProgress;
}
export interface TodayInput {
  /** The member's local date. */
  date: string;
  weeklyGoal: number | null;
  sessions: readonly WorkoutSession[];
  occurrences: readonly Occurrence[];
  meals: readonly DiaryItem[];
  targets: readonly DiaryTarget[];
  body: readonly BodyRecord[];
  goals: readonly Goal[];
}
export interface TodaySummary {
  date: string;
  workout: TodayWorkout;
  nutrition: DaySummary;
  body: { latest: DailyValue | null; sevenDay: Span | null };
  goals: TodayGoal[];
  week: { from: string; to: string; completed: number; days: string[]; goal: number | null };
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Resume the latest active workout, else start today's pending scheduled one, else choose (PRD 11.3). */
function todayWorkout(input: TodayInput): TodayWorkout {
  const active = input.sessions
    .filter((s) => s.status === 'in_progress' && s.deletedAt === null && !isEmptyWorkout(s))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || (a.id < b.id ? 1 : -1))[0];
  if (active) return { action: 'resume', sessionId: active.id };
  const scheduled = input.occurrences
    .filter((o) => o.date === input.date && o.status === 'pending' && o.sessionId === null)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  if (scheduled)
    return {
      action: 'start',
      occurrenceId: scheduled.id,
      programmeId: scheduled.programmeId,
      dayId: scheduled.dayId,
    };
  return { action: 'choose' };
}

function goalProgressOn(
  goal: Goal,
  latestWeight: DailyValue | null,
  facts: readonly StrengthFact[],
  date: string,
): TodayGoalProgress {
  if (goal.type === 'custom') return { state: 'manual' };
  if (goal.type !== 'strength')
    return numericGoalStatus({ ...goal, type: goal.type }, latestWeight);
  const { exerciseId, exerciseVersion, loadBasis, metric } = goal;
  // The server never stores a strength goal without these; a record that lacks them cannot be measured honestly.
  if (
    exerciseId === null ||
    exerciseVersion === null ||
    loadBasis === null ||
    !(metric === 'max_load' || metric === 'e1rm' || metric === 'reps')
  )
    return { state: 'baseline_needs_review' };
  return strengthGoalStatus(
    { ...goal, metric, exerciseId, exerciseVersion, loadBasis },
    facts,
    date,
  );
}

/** The Today cards for `date` from the member's records (PRD 11.3). */
export function todaySummary(input: TodayInput): TodaySummary {
  const { date } = input;
  if (
    !LOCAL_DATE.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  )
    throw new Error('Invalid date');
  const latestWeight = bodyLatest(input.body, 'weight');
  const facts = strengthFacts(input.sessions);
  const from = weekStart(date);
  const to = addDays(from, 6);
  const completed = input.sessions.filter(
    (s) =>
      s.status === 'completed' &&
      s.deletedAt === null &&
      s.localDate >= from &&
      s.localDate <= date,
  );
  return {
    date,
    workout: todayWorkout(input),
    nutrition: summariseDiary(input.meals, input.targets, date, date).days[0]!,
    body: { latest: latestWeight, sevenDay: bodyMovingAverage(input.body, 'weight', date) },
    goals: input.goals
      .filter((g) => g.status === 'active' && g.deletedAt === null)
      .map((g) => ({
        id: g.id,
        name: g.name,
        type: g.type,
        metric: g.metric,
        progress: goalProgressOn(g, latestWeight, facts, date),
      })),
    week: {
      from,
      to,
      completed: completed.length,
      days: [...new Set(completed.map((s) => s.localDate))].sort(),
      goal: input.weeklyGoal,
    },
  };
}
