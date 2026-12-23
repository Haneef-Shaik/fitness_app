import { z } from 'zod';
import type { Exercise, PerformedSet, Prescription, WorkoutSession } from './models.ts';

// AP-3, PRD 24.1: next session's targets, by rule. The rules come from general strength-training practice as PRD 24.1
// states it; no code from another training app was used. supabase/migrations/20261231090000_ap3_progression.sql holds the
// SQL mirror (private.progression_next), and fixtures/progression.v1.json is run against both.
// This module imports only types from models.ts, which imports its schemas.

export const PROGRESSION_RULE_VERSION = 1;
export const PROGRESSION_KINDS = ['linear', 'double', 'amrap', 'timed', 'bodyweight'] as const;
export type ProgressionKind = (typeof PROGRESSION_KINDS)[number];
/** PRD 24.1: consecutive failed attempts at one load or target before a deload is proposed. */
export const STALL_ATTEMPTS = 3;
/** PRD 24.1: a timed hold grows by this much. */
export const TIMED_STEP_SECONDS = 5;
const DELOAD_PERCENT = 90;
const KG_PER_UNIT = { kg: 1, lb: 0.45359237 } as const;
/** Two loads this close are the same load: a pounds member's entry is shown to 0.01 lb. */
const SAME_LOAD_KG = 0.005;
const MAX_LOAD_KG = 2000;

const uuid = z.uuid();
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const load = z.number().finite().min(0).max(MAX_LOAD_KG);

/** The rule on one prescription. `step` is the equipment's smallest step as the member confirmed it; null until they do. */
export const progressionRuleSchema = z.strictObject({
  kind: z.enum(PROGRESSION_KINDS),
  version: z.literal(1),
  /** How much to add, in `incrementUnit`; null means one step. */
  increment: z.number().finite().positive().max(100).nullable(),
  step: z.number().finite().positive().max(100).nullable(),
  incrementUnit: z.enum(['kg', 'lb']),
  /** AMRAP only: the reps the all-out set must reach; null means the upper bound. */
  threshold: whole(1, 1000).nullable(),
  /** Timed only: the longest hold to build to; null means no limit. */
  maxSeconds: whole(1, 86400).nullable(),
});
export type ProgressionRule = z.infer<typeof progressionRuleSchema>;

export const progressionTargetSchema = z.strictObject({
  loadKg: load.nullable(),
  reps: whole(1, 1000).nullable(),
  durationSeconds: whole(1, 86400).nullable(),
});
export type ProgressionTarget = z.infer<typeof progressionTargetSchema>;

export const PROGRESSION_REASONS = [
  'no_history',
  'met_all',
  'add_reps',
  'below_minimum',
  'missed_sets',
  'load_short',
  'mixed_loads',
  'no_load',
  'no_top_set',
  'top_short',
  'confirm_step',
  'increment_unsupported',
  'at_maximum',
  'no_target_time',
  'assistance',
  'not_applicable',
  'stall',
  'deload_floor',
] as const;
export type ProgressionReason = (typeof PROGRESSION_REASONS)[number];

const outcome = {
  action: z.enum(['start', 'increase', 'hold', 'deload']),
  reason: z.enum(PROGRESSION_REASONS),
  target: progressionTargetSchema,
  /** What the latest attempt did; null with no history. */
  base: progressionTargetSchema.nullable(),
  evidenceSessionIds: z.array(uuid).max(10),
  evidenceSetIds: z.array(uuid).max(200),
};

/**
 * What one exercise of a workout was told and what the member did about it. It travels with the workout's instance, so the
 * next workout can read it back. Nothing here is applied to a plan or to a performed set: `proposed` only prefills the next
 * set once `decision` is accepted.
 */
export const progressionStateSchema = z.strictObject({
  ruleVersion: z.literal(1),
  action: outcome.action,
  reason: outcome.reason,
  proposed: progressionTargetSchema,
  base: outcome.base,
  decision: z.enum(['pending', 'accepted', 'overridden']),
  evidenceSessionIds: outcome.evidenceSessionIds,
  evidenceSetIds: outcome.evidenceSetIds,
  /** AMRAP only: the set the member marked as their all-out set. */
  amrapSetId: uuid.nullable(),
});
export type ProgressionState = z.infer<typeof progressionStateSchema>;

export interface ProgressionSet {
  id: string;
  type: PerformedSet['type'];
  reps: number | null;
  loadKg: number | null;
  durationSeconds: number | null;
}
/** One completed earlier instance of the exercise, oldest first in the input. */
export interface ProgressionAttempt {
  sessionId: string;
  /** The target the member accepted for that workout, or null. */
  accepted: ProgressionTarget | null;
  overridden: boolean;
  /** The accepted target was a deload. */
  deload: boolean;
  amrapSetId: string | null;
  sets: ProgressionSet[];
}
export interface ProgressionInput {
  rule: ProgressionRule;
  exercise: Pick<Exercise, 'type' | 'loadBasis'>;
  prescription: Pick<Prescription, 'sets' | 'repsMin' | 'repsMax' | 'loadKg' | 'durationSeconds'>;
  attempts: ProgressionAttempt[];
}
export interface ProgressionOutcome {
  action: ProgressionState['action'];
  reason: ProgressionReason;
  target: ProgressionTarget;
  base: ProgressionTarget | null;
  evidenceSessionIds: string[];
  evidenceSetIds: string[];
}

type Mode = 'load' | 'seconds' | 'reps';

const target = (values: Partial<ProgressionTarget>): ProgressionTarget => ({
  loadKg: null,
  reps: null,
  durationSeconds: null,
  ...values,
});
const rounded = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
/** Whole multiples of `step` that fit in `value`, as a value. */
const stepsIn = (value: number, step: number) => Math.floor(value / step + 1e-9) * step;
const min = (values: readonly number[]) => Math.min(...values);
/** How far `a` is above `b` without floating-point dust, so TypeScript and SQL agree at the tolerance itself. */
const above = (a: number, b: number) => rounded(a - b, 6);

/** The rule's kind against the exercise: the reason it cannot apply, or null. */
function refusal(kind: ProgressionKind, exercise: ProgressionInput['exercise']) {
  if (kind === 'timed') return exercise.type === 'timed' ? null : 'not_applicable';
  if (exercise.loadBasis === 'assistance') return 'assistance';
  if (kind === 'bodyweight') return exercise.type === 'bodyweight' ? null : 'not_applicable';
  const lifts = exercise.type === 'resistance' || exercise.type === 'bodyweight';
  return lifts && exercise.loadBasis !== 'none' ? null : 'not_applicable';
}

/** The rule kinds that apply to an exercise, for the editor: exactly those the rules do not refuse. */
export function progressionKindsFor(exercise: ProgressionInput['exercise']): ProgressionKind[] {
  return PROGRESSION_KINDS.filter((kind) => refusal(kind, exercise) === null);
}

const working = (a: ProgressionAttempt) =>
  a.sets.filter((s) => s.type === 'working' || s.type === 'failure');

interface Read {
  attempt: ProgressionAttempt;
  /** The prescribed working sets: the first `sets` of them. */
  sets: ProgressionSet[];
  complete: boolean;
  /** A performed value fell short of what was required, or a set went below the accepted load. */
  failed: boolean;
  /** What a stall compares: the load for loaded work, the required reps or seconds otherwise. */
  key: number | null;
  required: number;
}

function read(input: ProgressionInput, mode: Mode, attempt: ProgressionAttempt): Read {
  const { prescription } = input;
  const sets = working(attempt).slice(0, prescription.sets);
  const required =
    mode === 'seconds'
      ? (attempt.accepted?.durationSeconds ?? prescription.durationSeconds!)
      : mode === 'reps'
        ? (attempt.accepted?.reps ?? prescription.repsMin)
        : prescription.repsMin;
  const done = sets.map((s) => (mode === 'seconds' ? s.durationSeconds : s.reps) ?? 0);
  const loads = sets.map((s) => s.loadKg);
  const complete = sets.length >= prescription.sets;
  const lowest =
    mode === 'load' && sets.length && !loads.some((l) => l === null)
      ? rounded(min(loads as number[]), 6)
      : null;
  const asked = attempt.accepted?.loadKg ?? null;
  // A set below the accepted load has not met the target, so the attempt counts at that load.
  const light = lowest !== null && asked !== null && above(asked, lowest) > SAME_LOAD_KG;
  return {
    attempt,
    sets,
    complete,
    failed: complete && (light || done.some((value) => value < required)),
    key: mode !== 'load' ? required : light ? asked : lowest,
    required,
  };
}

const evidence = (reads: readonly Read[]) => ({
  evidenceSessionIds: reads.map((r) => r.attempt.sessionId),
  evidenceSetIds: reads.flatMap((r) => r.sets.map((s) => s.id)),
});

/** The latest run of failures at one load or target since the last override or accepted deload, oldest first. */
function stalled(reads: readonly Read[], tolerance: number): Read[] {
  const last = reads.at(-1)!;
  const run: Read[] = [];
  for (let i = reads.length - 1; i >= 0 && run.length < STALL_ATTEMPTS; i -= 1) {
    const r = reads[i]!;
    // PRD 24.1: an override starts a new baseline. The declined session is not itself a miss.
    if (r.attempt.overridden) break;
    // An attempt with a set left out neither counts towards a stall nor ends one.
    if (r.complete) {
      if (!r.failed || r.key === null || Math.abs(above(r.key, last.key!)) > tolerance) break;
      run.unshift(r);
    }
    // Accepting a deload reset the streak: that session is the first that can count.
    if (r.attempt.deload) break;
  }
  return run;
}

/** Loaded work: linear, double progression and the AMRAP top set. */
function nextLoad(input: ProgressionInput, reads: Read[]): ProgressionOutcome {
  const { rule, prescription } = input;
  const { repsMin, repsMax } = prescription;
  const last = reads.at(-1)!;
  const reps = min(last.sets.map((s) => s.reps ?? 0));
  const loads = last.sets.map((s) => s.loadKg);
  const asked = last.attempt.accepted?.loadKg ?? null;
  const out = (
    action: ProgressionOutcome['action'],
    reason: ProgressionReason,
    loadKg: number | null,
    targetReps: number,
    baseKg: number | null,
    used: readonly Read[] = [last],
  ): ProgressionOutcome => ({
    action,
    reason,
    target: target({ loadKg, reps: targetReps }),
    base: target({ loadKg: baseKg, reps: Math.max(reps, 1) }),
    ...evidence(used),
  });
  if (loads.some((l) => l === null)) return out('hold', 'no_load', null, repsMin, null);
  const lifted = loads as number[];
  const least = rounded(min(lifted), 6);
  // A load within rounding of the target is the target, so the next step is taken from the target's own figure.
  const lowest = asked !== null && Math.abs(above(least, asked)) <= SAME_LOAD_KG ? asked : least;
  const light = asked !== null && above(asked, lowest) > SAME_LOAD_KG;
  // The load the attempt was at: the accepted one when a set fell below it.
  const at = light ? asked : lowest;
  if (asked === null && above(Math.max(...lifted), lowest) > SAME_LOAD_KG)
    return out('hold', 'mixed_loads', null, repsMin, lowest);
  if (!last.complete) return out('hold', light ? 'load_short' : 'missed_sets', at, repsMin, at);

  const factor = KG_PER_UNIT[rule.incrementUnit];
  const inUnit = rounded(at / factor, 4);
  const toKg = (value: number) => rounded(value * factor, 6);

  if (last.failed) {
    const run = stalled(reads, SAME_LOAD_KG);
    if (run.length < STALL_ATTEMPTS)
      return out('hold', light ? 'load_short' : 'below_minimum', at, repsMin, at);
    if (rule.step === null) return out('hold', 'confirm_step', at, repsMin, at, run);
    const down = rounded(stepsIn((inUnit * DELOAD_PERCENT) / 100, rule.step), 4);
    if (down <= 0) return out('hold', 'deload_floor', at, repsMin, at, run);
    return out('deload', 'stall', toKg(down), repsMin, at, run);
  }
  if (rule.kind === 'double' && reps < repsMax)
    return out('hold', 'add_reps', lowest, Math.min(repsMax, Math.max(repsMin, reps + 1)), lowest);
  if (rule.kind === 'amrap') {
    const all = working(last.attempt);
    const top = all.at(-1)!;
    if (last.attempt.amrapSetId !== top.id)
      return out('hold', 'no_top_set', lowest, repsMin, lowest);
    if (all.slice(0, -1).some((s) => (s.reps ?? 0) < repsMin))
      return out('hold', 'below_minimum', lowest, repsMin, lowest);
    // An extra all-out set is outside the prescribed ones, so its load is checked here.
    if (top.loadKg === null || above(lowest, top.loadKg) > SAME_LOAD_KG)
      return out('hold', 'top_short', lowest, repsMin, lowest);
    if ((top.reps ?? 0) < (rule.threshold ?? repsMax))
      return out('hold', 'top_short', lowest, repsMin, lowest);
  }
  const atTop = rule.kind === 'double' ? repsMax : repsMin;
  if (rule.step === null) return out('hold', 'confirm_step', lowest, atTop, lowest);
  const add = stepsIn(rule.increment ?? rule.step, rule.step);
  if (add <= 0) return out('hold', 'increment_unsupported', lowest, atTop, lowest);
  const up = toKg(rounded(inUnit + add, 4));
  if (up > MAX_LOAD_KG) return out('hold', 'at_maximum', lowest, atTop, lowest);
  return out('increase', 'met_all', up, repsMin, lowest);
}

/** Timed holds and bodyweight reps: one number that grows, up to a limit. */
function nextCount(input: ProgressionInput, mode: 'seconds' | 'reps', reads: Read[]) {
  const { rule, prescription } = input;
  const last = reads.at(-1)!;
  const done = Math.max(
    min(last.sets.map((s) => (mode === 'seconds' ? s.durationSeconds : s.reps) ?? 0)),
    1,
  );
  const value = (n: number) => target(mode === 'seconds' ? { durationSeconds: n } : { reps: n });
  const out = (
    action: ProgressionOutcome['action'],
    reason: ProgressionReason,
    next: number,
    used: readonly Read[] = [last],
  ): ProgressionOutcome => ({
    action,
    reason,
    target: value(next),
    base: value(done),
    ...evidence(used),
  });
  if (!last.complete) return out('hold', 'missed_sets', last.required);
  if (last.failed) {
    const run = stalled(reads, 0);
    if (run.length < STALL_ATTEMPTS) return out('hold', 'below_minimum', last.required);
    const down = Math.max(1, Math.floor((last.required * DELOAD_PERCENT) / 100));
    return out('deload', 'stall', down, run);
  }
  const limit = mode === 'seconds' ? (rule.maxSeconds ?? 86400) : prescription.repsMax;
  if (done >= limit) return out('hold', 'at_maximum', limit);
  const step = mode === 'seconds' ? TIMED_STEP_SECONDS : 1;
  return out('increase', 'met_all', Math.min(limit, done + step));
}

/** The rule's answer for the next workout. Pure: the SQL mirror takes and returns the same JSON. */
export function nextTarget(input: ProgressionInput): ProgressionOutcome {
  const { rule, prescription } = input;
  const nothing = (reason: ProgressionReason): ProgressionOutcome => ({
    action: 'hold',
    reason,
    target: target({}),
    base: null,
    evidenceSessionIds: [],
    evidenceSetIds: [],
  });
  const refused = refusal(rule.kind, input.exercise);
  if (refused) return nothing(refused);
  const mode: Mode =
    rule.kind === 'timed' ? 'seconds' : rule.kind === 'bodyweight' ? 'reps' : 'load';
  if (mode === 'seconds' && prescription.durationSeconds === null) return nothing('no_target_time');
  const attempts = input.attempts.filter((a) => working(a).length > 0);
  if (!attempts.length)
    return {
      action: 'start',
      reason: 'no_history',
      target:
        mode === 'seconds'
          ? target({ durationSeconds: prescription.durationSeconds })
          : mode === 'reps'
            ? target({ reps: prescription.repsMin })
            : target({ loadKg: prescription.loadKg, reps: prescription.repsMin }),
      base: null,
      evidenceSessionIds: [],
      evidenceSetIds: [],
    };
  const reads = attempts.map((a) => read(input, mode, a));
  return mode === 'load' ? nextLoad(input, reads) : nextCount(input, mode, reads);
}

const byTime = (a: { at: string; id: string }, b: { at: string; id: string }) =>
  Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Whether an earlier ruled instance was on the plan as it stands: an edit to it starts a new baseline. */
function samePlan(earlier: Prescription, now: Prescription): boolean {
  return (
    earlier.progression!.kind === now.progression!.kind &&
    earlier.sets === now.sets &&
    earlier.repsMin === now.repsMin &&
    earlier.repsMax === now.repsMax &&
    earlier.loadKg === now.loadKg &&
    earlier.durationSeconds === now.durationSeconds
  );
}

/** Every instance of the exercise version that has sets, in completed workouts before `before`, oldest first. */
function performedBefore(sessions: readonly WorkoutSession[], exercise: Exercise, before: string) {
  return sessions
    .filter(
      (s) =>
        s.status === 'completed' && !s.deletedAt && Date.parse(s.startedAt) < Date.parse(before),
    )
    .sort((a, b) => byTime({ at: a.startedAt, id: a.id }, { at: b.startedAt, id: b.id }))
    .flatMap((s) =>
      s.instances
        .filter(
          (i) =>
            !i.skipped &&
            i.exercise.id === exercise.id &&
            i.exercise.version === exercise.version &&
            i.exercise.loadBasis === exercise.loadBasis,
        )
        .flatMap((instance) => {
          const sets = s.sets
            .filter((set) => set.instanceId === instance.id && !set.deletedAt)
            .sort((a, b) =>
              byTime({ at: a.performedAt, id: a.id }, { at: b.performedAt, id: b.id }),
            );
          return sets.length ? [{ sessionId: s.id, instance, sets }] : [];
        }),
    );
}

/**
 * The proposal for one exercise of a workout starting at `before`, from the completed workouts before it: null when the
 * prescription has no rule. It reads the history and writes nothing.
 *
 * Once the exercise has been done under a rule, only work under this plan as it stands counts, so ad hoc sets and another
 * day's rule are not mistaken for it. Before that, any earlier work of the exercise is the history (PRD 24.1).
 */
export function proposeProgression(
  sessions: readonly WorkoutSession[],
  prescription: Prescription,
  exercise: Exercise,
  before: string,
): ProgressionState | null {
  const rule = prescription.progression;
  if (!rule) return null;
  const performed = performedBefore(sessions, exercise, before);
  const ruled = performed.filter((h) => h.instance.prescription?.progression);
  const eligible = ruled.length
    ? ruled.filter((h) => samePlan(h.instance.prescription!, prescription))
    : performed;
  // One attempt per workout.
  const history = eligible.filter((h, i) => h.sessionId !== eligible[i - 1]?.sessionId);
  const attempts: ProgressionAttempt[] = history.map(({ sessionId, instance, sets }) => {
    const state = instance.progression;
    const accepted = state?.decision === 'accepted' ? state.proposed : null;
    return {
      sessionId,
      accepted,
      overridden: state?.decision === 'overridden',
      deload: accepted !== null && state?.action === 'deload',
      amrapSetId: state?.amrapSetId ?? null,
      sets,
    };
  });
  // A step the member confirmed in an earlier workout stays confirmed, unless the plan states its own. It travels with
  // its unit and increment, so pounds are never read as kilograms.
  const carried = ruled
    .map((h) => h.instance.prescription?.progression)
    .filter((r) => r?.step != null)
    .at(-1);
  const effective =
    rule.step === null && carried
      ? {
          ...rule,
          step: carried.step,
          incrementUnit: carried.incrementUnit,
          // The plan's own increment stands when it was written in the unit the step was confirmed in.
          increment:
            rule.incrementUnit === carried.incrementUnit
              ? (rule.increment ?? carried.increment)
              : carried.increment,
        }
      : rule;
  const next = nextTarget({ rule: effective, exercise, prescription, attempts });
  return {
    ruleVersion: PROGRESSION_RULE_VERSION,
    action: next.action,
    reason: next.reason,
    proposed: next.target,
    base: next.base,
    decision: 'pending',
    evidenceSessionIds: next.evidenceSessionIds,
    evidenceSetIds: next.evidenceSetIds,
    amrapSetId: null,
  };
}
