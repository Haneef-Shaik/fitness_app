import { localDateAt, todaySummary, type TodayInput } from '@fitlog/domain';
import { z } from 'zod';
import type { MemberData } from '@/data/types';
import { isDate } from '@/features/food/food-diary';
import { cardInput } from '@/features/today/today-model';
import { plannedForToday } from '@/features/training/schedule/plan-schedule';

// What the home-screen widget is drawn from (AP-8). The widget is drawn with the app closed, so it cannot open the
// member's encrypted store: the app keeps this small summary of the committed records, and nothing else, in the
// device's encrypted key store. Every figure carries the date it belongs to and the time it was read.

export const SNAPSHOT_VERSION = 1;
export const NAME_LIMIT = 40;

export type WorkoutFact =
  | { readonly state: 'planned'; readonly name: string | null; readonly exercises: number | null }
  | { readonly state: 'active' | 'done'; readonly name: string | null; readonly sets: number }
  | { readonly state: 'none' };

export interface ProteinFact {
  /** Null when nothing states it: never zero. */
  readonly grams: number | null;
  readonly target: number | null;
  /** Some of today's food states no protein, so `grams` is a lower bound. */
  readonly incomplete: boolean;
}

export interface WidgetSnapshot {
  readonly version: typeof SNAPSHOT_VERSION;
  readonly userId: string;
  /** The member's local date the figures belong to. */
  readonly date: string;
  readonly timezone: string;
  readonly locale: 'en' | 'hi';
  /** When the figures were read from the committed records. */
  readonly asOf: string;
  /** Null when the workout records could not be read. */
  readonly workout: WorkoutFact | null;
  readonly protein: ProteinFact | null;
  /** The member's choice to show details on a lock-screen widget. Off unless chosen. */
  readonly lockDetails: boolean;
}

export interface SnapshotInput {
  readonly userId: string;
  readonly data: MemberData;
  readonly timezone: string;
  readonly locale: 'en' | 'hi';
  readonly weeklyGoal: number | null;
  readonly now: Date;
  readonly lockDetails: boolean;
}

function shortName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const characters = Array.from(trimmed);
  return characters.length > NAME_LIMIT
    ? `${characters.slice(0, NAME_LIMIT - 1).join('')}…`
    : trimmed;
}

const liveSets = (sets: readonly { deletedAt: string | null }[]) =>
  sets.filter((set) => set.deletedAt === null).length;

function workoutFact(data: MemberData, input: TodayInput): WorkoutFact {
  const { workout } = todaySummary(cardInput('workout', input));
  if (workout.action === 'resume') {
    const running = data.sessions.find((s) => s.id === workout.sessionId);
    return { state: 'active', name: shortName(running?.name), sets: liveSets(running?.sets ?? []) };
  }
  if (workout.action === 'start') {
    const day = data.programmes
      .find((p) => p.id === workout.programmeId)
      ?.days.find((d) => d.id === workout.dayId);
    return {
      state: 'planned',
      name: shortName(day?.name),
      exercises: day ? day.exercises.length : null,
    };
  }
  const done = data.sessions
    .filter((s) => s.status === 'completed' && s.deletedAt === null && s.localDate === input.date)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  return done
    ? { state: 'done', name: shortName(done.name), sets: liveSets(done.sets) }
    : { state: 'none' };
}

function proteinFact(input: TodayInput): ProteinFact {
  const { protein } = todaySummary(cardInput('nutrition', input)).nutrition.nutrients;
  return { grams: protein.known, target: protein.target, incomplete: protein.incomplete };
}

/** One record that cannot be read blanks only its own half of the widget (PRD 11.3). */
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

export function buildSnapshot(input: SnapshotInput): WidgetSnapshot {
  const { data } = input;
  const date = localDateAt(input.now, input.timezone);
  const today: TodayInput = {
    date,
    weeklyGoal: input.weeklyGoal,
    sessions: data.sessions,
    occurrences: plannedForToday(data.programmes, data.occurrences),
    meals: data.meals,
    targets: data.targets,
    body: [],
    goals: [],
  };
  return {
    version: SNAPSHOT_VERSION,
    userId: input.userId,
    date,
    timezone: input.timezone,
    locale: input.locale,
    asOf: input.now.toISOString(),
    workout: orNull(() => workoutFact(data, today)),
    protein: orNull(() => proteinFact(today)),
    lockDetails: input.lockDetails,
  };
}

/** Whether two snapshots would draw the same widget but for the "as of" time. */
export function sameFigures(a: WidgetSnapshot, b: WidgetSnapshot): boolean {
  return JSON.stringify({ ...a, asOf: null }) === JSON.stringify({ ...b, asOf: null });
}

const knownZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

const amount = z.number().finite().min(0);
const name = z
  .string()
  .max(NAME_LIMIT * 2)
  .nullable();

const snapshotSchema = z.object({
  version: z.literal(SNAPSHOT_VERSION),
  userId: z.string().min(1),
  date: z.string().refine(isDate),
  timezone: z.string().refine(knownZone),
  locale: z.enum(['en', 'hi']),
  asOf: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
  workout: z
    .discriminatedUnion('state', [
      z.object({
        state: z.literal('planned'),
        name,
        exercises: z.number().int().min(0).nullable(),
      }),
      z.object({ state: z.literal('active'), name, sets: z.number().int().min(0) }),
      z.object({ state: z.literal('done'), name, sets: z.number().int().min(0) }),
      z.object({ state: z.literal('none') }),
    ])
    .nullable(),
  protein: z
    .object({ grams: amount.nullable(), target: amount.nullable(), incomplete: z.boolean() })
    .nullable(),
  lockDetails: z.boolean(),
});

/** The stored snapshot; null for nothing, or anything this build cannot trust. */
export function parseSnapshot(raw: string | null): WidgetSnapshot | null {
  if (raw === null) return null;
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
