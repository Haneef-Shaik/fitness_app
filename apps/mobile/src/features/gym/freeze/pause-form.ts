import { addDays } from '@fitlog/domain';
import type { GymAccount } from '@/data/gym-api';
import type { CopyKey } from '@/lib/i18n';

type Term = GymAccount['memberships'][number];
type Freeze = GymAccount['freezes'][number];
const DAY_MS = 86_400_000;

/** Whole days from one date to another; the last one is not counted. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export interface PauseRoom {
  readonly total: number;
  readonly left: number;
}

/** The pause days a membership was sold with, and what its approved pauses leave of them. */
export function pauseRoom(
  term: Pick<Term, 'id' | 'snapshot'>,
  freezes: readonly Pick<Freeze, 'membership_id' | 'status' | 'starts_on' | 'ends_on'>[],
): PauseRoom {
  const sold = Number((term.snapshot as { freeze_days?: unknown } | null)?.freeze_days ?? 0);
  const total = Number.isFinite(sold) ? sold : 0;
  const used = freezes
    .filter((f) => f.membership_id === term.id && f.status === 'approved')
    .reduce((days, f) => days + daysBetween(f.starts_on, f.ends_on), 0);
  return { total, left: Math.max(0, total - used) };
}

export interface PauseDates {
  readonly startsOn: string;
  /** The first day back, so it is not a day off. */
  readonly endsOn: string;
}
interface PauseRules extends PauseDates {
  readonly term: Pick<Term, 'starts_on' | 'ends_on'>;
  readonly left: number;
  readonly today: string;
  /** Owner or manager: only they may record a pause that has already begun. */
  readonly manager: boolean;
}

/** Why the gym's records would refuse these dates, or null. The server decides again. */
export function pauseProblem(rules: PauseRules): CopyKey | null {
  const { startsOn, endsOn, term, left, today, manager } = rules;
  if (left <= 0) return 'deskPauseNoneLeft';
  if (startsOn < term.starts_on || startsOn >= term.ends_on) return 'deskPauseOutside';
  if (!manager && startsOn < today) return 'deskPausePast';
  if (endsOn <= startsOn) return 'deskPauseBackAfter';
  return daysBetween(startsOn, endsOn) > left ? 'deskPauseTooLong' : null;
}

/** A new first day off keeps the length of the pause, so the day back never ends up before it. */
export const moveStart = (dates: PauseDates, startsOn: string): PauseDates => ({
  startsOn,
  endsOn: addDays(startsOn, Math.max(1, daysBetween(dates.startsOn, dates.endsOn))),
});
