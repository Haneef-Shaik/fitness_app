import { z } from 'zod';
import { addDays, adherence, localDateAt, weekStart } from './calculations.ts';
import { CANONICAL_DECIMAL } from './encoding.ts';
import { id, localDate } from './models.ts';
import { LATE_WINDOW_DAYS, statusAfterRelease, type OccurrenceState } from './plans.ts';

// session.relink (PRD 6.3, 20.3, AC38): an explicit, reviewed move of a finished workout to the planned day it really belonged to.
// The same rules as the database's private.apply_session_relink; packages/domain/fixtures/ac38-occurrences.v1.json runs them
// in TypeScript and against the real command.

/** The command's payload: the target occurrence and the revision of it the member saw. The session's own revision is the command's base. */
export const relinkPayloadSchema = z.strictObject({
  occurrenceId: id,
  occurrenceRevision: z.number().int().positive(),
});
export type RelinkPayload = z.infer<typeof relinkPayloadSchema>;

const wireDecimal = z.string().regex(CANONICAL_DECIMAL);
/** One affected week, Monday to Sunday, as the server recomputed it in the same transaction. Null: nothing was due that week. */
export const relinkWeekSchema = z.strictObject({
  from: localDate,
  to: localDate,
  adherence: z
    .strictObject({
      completed: z.number().int().min(0),
      due: z.number().int().min(0),
      percent: wireDecimal,
    })
    .nullable(),
});
/** What the server returns for session.relink, and replays for a repeated command. One week when both days are in the same week. */
export const relinkOutcomeSchema = z.strictObject({
  id,
  revision: z.number().int().positive(),
  fromOccurrenceId: id.nullable(),
  toOccurrenceId: id,
  weeks: z.array(relinkWeekSchema).min(1).max(2),
});
export type RelinkOutcome = z.infer<typeof relinkOutcomeSchema>;

export type RelinkOccurrence = OccurrenceState & { id: string; revision: number };
/** Why a workout may not move to an occurrence. `occupied` is the only one the member can resolve (the 409 review choices). */
export type RelinkProblem = 'same' | 'cancelled' | 'outside-window' | 'occupied';

/** The Monday-to-Sunday week (PRD 1) holding `date`. */
export function weekBounds(date: string): { from: string; to: string } {
  const from = weekStart(date);
  return { from, to: addDays(from, 6) };
}

/**
 * Null when a workout started at `startedAt` may move to `target`; otherwise the first rule it breaks: already there, cancelled,
 * its start date in the occurrence's own zone not within the occurrence date to seven days later (a window measured from the
 * workout, never from today, so time passing never undoes a valid late completion), or held by another workout.
 */
export function relinkProblem(
  target: OccurrenceState,
  startedAt: string,
  sessionId: string,
): RelinkProblem | null {
  if (target.sessionId === sessionId) return 'same';
  if (target.status === 'cancelled') return 'cancelled';
  const date = localDateAt(startedAt, target.timezone);
  if (date < target.date || date > addDays(target.date, LATE_WINDOW_DAYS)) return 'outside-window';
  return target.sessionId === null ? null : 'occupied';
}

/** The occurrences after the move: the old one released as deleting its workout releases it, the new one completed and held. */
export function applyRelink<T extends RelinkOccurrence>(
  occurrences: readonly T[],
  sessionId: string,
  targetId: string,
  today: string,
): T[] {
  return occurrences.map((o) => {
    if (o.id === targetId)
      return { ...o, status: 'completed' as const, sessionId, revision: o.revision + 1 };
    if (o.sessionId === sessionId)
      return {
        ...o,
        status: statusAfterRelease(o, today),
        sessionId: null,
        revision: o.revision + 1,
      };
    return o;
  });
}

export interface WeekChange {
  week: { from: string; to: string };
  before: { completed: number; due: number; percent: number } | null;
  after: { completed: number; due: number; percent: number } | null;
}
export interface RelinkPreview {
  /** The week of the workout's present day; null when it is not linked to one. */
  from: WeekChange | null;
  /** The week of the target day. */
  to: WeekChange;
  /** Both days in one week: `to` is that week, and `from` repeats it. */
  sameWeek: boolean;
}

/** What the move does to each affected week's adherence (PRD 8.2: completed over due through today), before the member confirms it. */
export function relinkPreview(
  occurrences: readonly RelinkOccurrence[],
  sessionId: string,
  targetId: string,
  today: string,
): RelinkPreview {
  const target = occurrences.find((o) => o.id === targetId);
  if (!target) throw new Error('Occurrence not found');
  const current = occurrences.find((o) => o.sessionId === sessionId) ?? null;
  const after = applyRelink(occurrences, sessionId, targetId, today);
  const change = (date: string): WeekChange => {
    const week = weekBounds(date);
    return {
      week,
      before: adherence(occurrences, today, week),
      after: adherence(after, today, week),
    };
  };
  const to = change(target.date);
  const from = current ? change(current.date) : null;
  return { from, to, sameWeek: from !== null && from.week.from === to.week.from };
}

export type RelinkReason =
  | 'occupied'
  | 'changed'
  | 'cancelled'
  | 'outside-window'
  | 'same'
  | 'not-completed'
  | 'not-found'
  | 'unknown';
const REASONS: readonly (readonly [RegExp, RelinkReason])[] = [
  [/already has a workout/i, 'occupied'],
  [/changed; review/i, 'changed'],
  [/cancelled day/i, 'cancelled'],
  [/outside that planned day/i, 'outside-window'],
  [/already on that day/i, 'same'],
  [/completed workout required/i, 'not-completed'],
  [/(workout|planned day) not found/i, 'not-found'],
];
/** Why the server refused a relink, from the message it stored on the operation; the screen words each reason itself. */
export function relinkReasonOf(message: string | null): RelinkReason {
  return REASONS.find(([pattern]) => pattern.test(message ?? ''))?.[1] ?? 'unknown';
}
