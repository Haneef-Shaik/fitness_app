import {
  E1RM_FORMULA,
  performedSetSchema,
  validateSetForExercise,
  type Exercise,
  type PerformedSet,
  type SessionInstance,
} from '@fitlog/domain';
import { KG_PER_LB, weightFromKg } from '@/lib/i18n';
import type { Prefill, WeightUnit } from './logger-model';

/**
 * The set being entered, as the member typed it (strings in their unit). It becomes a commit only
 * through `draftToInput`, which applies the PRD 7.2 rules with the domain's own schema, so the store
 * never sees a value it would refuse and a refusal never reaches the screen as raw text.
 */
export interface SetDraft {
  load: string;
  reps: string;
  duration: string;
  distance: string;
  rpe: string;
  rir: string;
  notes: string;
  type: PerformedSet['type'];
  /** The exact kilograms behind a suggested load. While the field still reads as that load, these are what is logged. */
  suggestedKg?: number | null;
}

export type SetInput = Omit<
  PerformedSet,
  'id' | 'mutationId' | 'performedAt' | 'revision' | 'deletedAt' | 'e1rmFormula'
>;

export type StepField = 'load' | 'reps' | 'duration' | 'distance';

const STEP: Record<StepField, Record<WeightUnit, number>> = {
  load: { kg: 2.5, lb: 5 },
  reps: { kg: 1, lb: 1 },
  duration: { kg: 5, lb: 5 },
  distance: { kg: 50, lb: 50 },
};
const FLOOR: Record<StepField, number> = { load: 0, reps: 1, duration: 1, distance: 1 };

/** Plain digits for an input field (no grouping), trimmed to two decimals. */
const plain = (value: number) => String(Math.round(value * 100) / 100);
const text = (value: number | null) => (value === null ? '' : plain(value));

export function draftFrom(prefill: Prefill, unit: WeightUnit): SetDraft {
  return {
    load: prefill.loadKg === null ? '' : plain(weightFromKg(prefill.loadKg, unit)),
    suggestedKg: prefill.loadKg,
    reps: text(prefill.reps),
    duration: text(prefill.durationSeconds),
    distance: text(prefill.distanceMetres),
    rpe: '',
    rir: '',
    notes: '',
    type: 'working',
  };
}

const parse = (value: string): number | null => {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : Number.NaN;
};

export function stepDraft(
  draft: SetDraft,
  field: StepField,
  direction: 1 | -1,
  unit: WeightUnit,
): SetDraft {
  const current = parse(draft[field]);
  // An empty field shows a 0 to type over, so the first step counts from it.
  const start = current === null || Number.isNaN(current) ? 0 : current;
  const next = Math.max(FLOOR[field], start + direction * STEP[field][unit]);
  return { ...draft, [field]: plain(next) };
}

const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';

/** Why a draft cannot be logged, as the copy that names the field to fill or fix. */
export type DraftProblem = (typeof NEEDED)[keyof typeof NEEDED] | (typeof CHECK)[CheckedField];

type CheckedField =
  | 'loadKg'
  | 'reps'
  | 'durationSeconds'
  | 'distanceMetres'
  | 'rpe'
  | 'rir'
  | 'notes';

const NEEDED = {
  loadKg: 'loggerNeedWeight',
  reps: 'loggerNeedReps',
  durationSeconds: 'loggerNeedTime',
  distanceMetres: 'loggerNeedDistance',
} as const;

const CHECK = {
  loadKg: 'loggerCheckWeight',
  reps: 'loggerCheckReps',
  durationSeconds: 'loggerCheckTime',
  distanceMetres: 'loggerCheckDistance',
  rpe: 'loggerCheckEffort',
  rir: 'loggerCheckLeft',
  notes: 'loggerCheckNotes',
} as const satisfies Record<CheckedField, string>;

/** What the domain requires of each exercise type (`validateSetForExercise`), in the order the pad shows it. */
const REQUIRED: Record<Exercise['type'], readonly (keyof typeof NEEDED)[]> = {
  resistance: ['loadKg', 'reps'],
  bodyweight: ['reps'],
  timed: ['durationSeconds'],
  distance: ['durationSeconds', 'distanceMetres'],
};

/**
 * The load in kilograms. The field rounds to two decimals in the member's unit, so 12 kg reads 26.46 lb, and 26.46 lb is a hair
 * over 12 kg: logged as typed, repeating a weight would be a false record.
 */
function loadKgOf(draft: SetDraft, unit: WeightUnit): number | null {
  const typed = parse(draft.load);
  if (typed === null || Number.isNaN(typed)) return typed;
  const suggested = draft.suggestedKg ?? null;
  if (suggested !== null && plain(typed) === plain(weightFromKg(suggested, unit))) return suggested;
  return unit === 'lb' ? typed * KG_PER_LB : typed;
}

export function draftToInput(
  draft: SetDraft,
  instance: SessionInstance,
  unit: WeightUnit,
): { ok: true; input: SetInput } | { ok: false; problem: DraftProblem } {
  const { type } = instance.exercise;
  const lifts = type === 'resistance' || type === 'bodyweight';
  const timed = type === 'timed' || type === 'distance';
  const input: SetInput = {
    instanceId: instance.id,
    loadKg: lifts ? loadKgOf(draft, unit) : null,
    reps: lifts ? parse(draft.reps) : null,
    durationSeconds: timed ? parse(draft.duration) : null,
    distanceMetres: type === 'distance' ? parse(draft.distance) : null,
    rpe: parse(draft.rpe),
    rir: parse(draft.rir),
    type: draft.type,
    notes: draft.notes,
  };
  const missing = REQUIRED[type].find((field) => input[field] === null);
  if (missing) return { ok: false, problem: NEEDED[missing] };
  const candidate = performedSetSchema.safeParse({
    ...input,
    id: PLACEHOLDER_ID,
    mutationId: PLACEHOLDER_ID,
    performedAt: new Date(0).toISOString(),
    revision: 1,
    deletedAt: null,
  });
  if (!candidate.success) return { ok: false, problem: problemOf(candidate.error.issues) };
  try {
    validateSetForExercise(candidate.data, instance.exercise);
  } catch {
    return { ok: false, problem: NEEDED[REQUIRED[type][0]!] };
  }
  return { ok: true, input };
}

/** The first refused field the member can see; the other fields of the set are never typed. */
function problemOf(issues: readonly { path: readonly PropertyKey[] }[]): DraftProblem {
  const refused = new Set(issues.map((issue) => String(issue.path[0])));
  const field = (Object.keys(CHECK) as CheckedField[]).find((key) => refused.has(key));
  return CHECK[field ?? 'reps'];
}

/** The draft as a set, for previews (the next set on the rest screen, the record pace), or null when it is not valid. */
export function draftPreview(
  draft: SetDraft,
  instance: SessionInstance,
  unit: WeightUnit,
): PerformedSet | null {
  const parsed = draftToInput(draft, instance, unit);
  return parsed.ok
    ? {
        ...parsed.input,
        id: PLACEHOLDER_ID,
        mutationId: PLACEHOLDER_ID,
        performedAt: new Date(0).toISOString(),
        revision: 1,
        deletedAt: null,
        e1rmFormula: E1RM_FORMULA,
      }
    : null;
}
