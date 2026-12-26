import {
  addDays,
  adherence,
  epley,
  trainingRecords,
  trainingSummary,
  weekStart,
  type Occurrence,
  type WorkoutSession,
} from '@fitlog/domain';
import type { StrengthOption } from './goal-model';

// Training analytics (G-01…G-07; PRD 8.2, AC03). Every figure comes from the packages/domain formulas: volume in kg·reps
// with warm-ups excluded, Epley v1 e1RM for 1 to 30 reps, adherence as completed of due occurrences. A range with no
// counted work gives null, never an invented 0.

export const ANALYTICS_VIEWS = [
  'volume',
  'progression',
  'records',
  'balance',
  'adherence',
  'formula',
] as const;
export type AnalyticsView = (typeof ANALYTICS_VIEWS)[number];
export const viewFromParam = (value: string | undefined): AnalyticsView | null =>
  ANALYTICS_VIEWS.find((v) => v === value) ?? null;

export interface Range {
  from: string;
  to: string;
}
const live = (sessions: readonly WorkoutSession[]) =>
  sessions.filter((s) => s.status === 'completed' && s.deletedAt === null);

/** G-01: sessions, working sets and volume in the range; records held now; adherence or null (Not scheduled). */
export function analyticsOverview(
  data: { sessions: readonly WorkoutSession[]; occurrences: readonly Occurrence[] },
  range: Range,
  today: string,
) {
  const summary = trainingSummary(data.sessions, range);
  return {
    sessions: summary.sessions,
    workingSets: summary.workingSets,
    volumeKgReps: summary.volumeKgReps,
    records: trainingRecords(data.sessions).length,
    adherence: adherence(data.occurrences, today, range),
  };
}

/** G-02 by session: each completed session in the range with counted work, newest first. */
export function sessionVolumes(sessions: readonly WorkoutSession[], range: Range) {
  return live(sessions)
    .filter((s) => s.localDate >= range.from && s.localDate <= range.to)
    .map((s) => {
      const one = trainingSummary([s], { from: s.localDate, to: s.localDate });
      return {
        sessionId: s.id,
        localDate: s.localDate,
        name: s.name,
        workingSets: one.workingSets,
        volumeKgReps: one.volumeKgReps,
      };
    })
    .filter((row) => row.workingSets > 0)
    .sort(
      (a, b) => b.localDate.localeCompare(a.localDate) || b.sessionId.localeCompare(a.sessionId),
    );
}

/** G-02 by week (Monday start): every week the range touches, a week with no counted work as null. */
export function weeklyVolumes(sessions: readonly WorkoutSession[], range: Range) {
  const weeks: { week: string; sessions: number; volumeKgReps: number | null }[] = [];
  for (let week = weekStart(range.from); week <= range.to; week = addDays(week, 7)) {
    const from = week < range.from ? range.from : week;
    const end = addDays(week, 6);
    const to = end > range.to ? range.to : end;
    const s = trainingSummary(sessions, { from, to });
    weeks.push({ week, sessions: s.sessions, volumeKgReps: s.sessions ? s.volumeKgReps : null });
  }
  return weeks;
}

export interface ProgressionSet {
  setId: string;
  date: string;
  loadKg: number | null;
  reps: number | null;
  e1rm: number | null;
}
/** G-03: daily maximum e1RM and load for one exercise version and load basis, each day of the range (null = gap). */
export function progressionSeries(
  sessions: readonly WorkoutSession[],
  option: Pick<StrengthOption, 'exerciseId' | 'exerciseVersion' | 'loadBasis'>,
  range: Range,
) {
  const sets: ProgressionSet[] = [];
  for (const s of live(sessions)) {
    if (s.localDate < range.from || s.localDate > range.to) continue;
    for (const set of s.sets) {
      const ex = s.instances.find((i) => i.id === set.instanceId)?.exercise;
      if (!ex || set.deletedAt !== null || set.type === 'warmup') continue;
      if (
        ex.id !== option.exerciseId ||
        ex.version !== option.exerciseVersion ||
        ex.loadBasis !== option.loadBasis
      )
        continue;
      sets.push({
        setId: set.id,
        date: s.localDate,
        loadKg: set.loadKg,
        reps: set.reps,
        e1rm: epley(set, ex),
      });
    }
  }
  const max = (values: (number | null)[]) => {
    const real = values.filter((v): v is number => v !== null && v > 0);
    return real.length ? Math.max(...real) : null;
  };
  const days: { date: string; e1rm: number | null; load: number | null }[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    const today = sets.filter((x) => x.date === date);
    days.push({ date, e1rm: max(today.map((x) => x.e1rm)), load: max(today.map((x) => x.loadKg)) });
  }
  return { days, sets: [...sets].reverse().sort((a, b) => b.date.localeCompare(a.date)) };
}
