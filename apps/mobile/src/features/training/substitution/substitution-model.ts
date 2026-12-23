import {
  previousPerformance,
  type Exercise,
  type PerformedSet,
  type WorkoutSession,
} from '@fitlog/domain';
import { movementOf as catalogueMovement, type Movement } from './movement';

export type MovementLookup = (exercise: Exercise) => Movement | null;

export interface SubstitutionFilter {
  /** Equipment the member cannot use now, lower-cased. */
  equipmentOff: readonly string[];
  /** Primary muscles of the replaced exercise to keep training; a suggestion shares at least one. */
  muscles: readonly string[];
  sameMovement: boolean;
}

export interface Substitute {
  exercise: Exercise;
  movement: Movement | null;
  /** True only when both movements are recorded and equal. */
  sameMovement: boolean;
  /** The selected muscles it trains as a primary, spelled as the replaced exercise spells them. */
  sharedMuscles: string[];
  sameEquipment: boolean;
  /** This exercise's own last completed performance, never the replaced one's. */
  history: { localDate: string; set: PerformedSet } | null;
}

const norm = (value: string) => value.trim().toLowerCase();
export const equipmentKey = norm;

export const toggleIn = <T>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

/** The equipment in use is the busy one, so it starts off; the movement is kept when it is known. */
export const defaultFilter = (
  current: Exercise,
  movement: MovementLookup = catalogueMovement,
): SubstitutionFilter => ({
  equipmentOff: [norm(current.equipment)],
  muscles: [...current.primaryMuscles],
  sameMovement: movement(current) !== null,
});

/** Everything the muscle and movement filters match, whatever the equipment. */
function matching(
  current: Exercise,
  library: readonly Exercise[],
  filter: SubstitutionFilter,
  movement: MovementLookup,
) {
  const wanted = movement(current);
  return library.flatMap((exercise) => {
    if (exercise.id === current.id || exercise.archived) return [];
    const primary = new Set(exercise.primaryMuscles.map(norm));
    const sharedMuscles = filter.muscles.filter((m) => primary.has(norm(m)));
    if (!sharedMuscles.length) return [];
    const own = movement(exercise);
    const sameMovement = wanted !== null && own === wanted;
    if (filter.sameMovement && wanted !== null && !sameMovement) return [];
    return [{ exercise, movement: own, sameMovement, sharedMuscles }];
  });
}

/** The equipment a member can choose between, spelled as the library spells it. */
export function equipmentChoices(
  current: Exercise,
  library: readonly Exercise[],
  filter: SubstitutionFilter,
  movement: MovementLookup = catalogueMovement,
): string[] {
  const names = new Map<string, string>();
  for (const { exercise } of matching(current, library, filter, movement))
    if (!names.has(norm(exercise.equipment)))
      names.set(norm(exercise.equipment), exercise.equipment);
  // The busy equipment is named as the replaced exercise names it, and stays a choice even when nothing else uses it,
  // so it can be switched back on.
  const busy = norm(current.equipment);
  if (names.has(busy) || filter.equipmentOff.includes(busy)) names.set(busy, current.equipment);
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

function lastDone(
  exercise: Exercise,
  sessions: readonly WorkoutSession[],
  before: string,
): Substitute['history'] {
  const previous = previousPerformance([...sessions], exercise, before);
  // A sync can return sets in any order, so the latest is found by when it was performed.
  const sets = [...(previous?.sets ?? [])].sort(
    (a, b) => Date.parse(a.performedAt) - Date.parse(b.performedAt),
  );
  const set = sets.filter((s) => s.type !== 'warmup').at(-1) ?? sets.at(-1);
  return previous && set ? { localDate: previous.session.localDate, set } : null;
}

/** Any instant after every stored workout, so the latest completed one counts. */
const EVER = '9999-12-31T00:00:00Z';

/**
 * PRD §24 substitution: exercises that train a selected primary muscle with equipment the member can use, ordered by the
 * same movement, then more shared muscles, the same way of logging, one the member has done before, fewer other muscles
 * and name. Nothing is chosen for the member.
 */
export function substitutesFor(
  current: Exercise,
  library: readonly Exercise[],
  filter: SubstitutionFilter,
  movement: MovementLookup = catalogueMovement,
  sessions: readonly WorkoutSession[] = [],
): Substitute[] {
  const found = matching(current, library, filter, movement)
    .filter(({ exercise }) => !filter.equipmentOff.includes(norm(exercise.equipment)))
    .map((match) => ({
      ...match,
      sameEquipment: norm(match.exercise.equipment) === norm(current.equipment),
      history: lastDone(match.exercise, sessions, EVER),
    }));
  const rank = (s: Substitute) => [
    s.sameMovement ? 0 : 1,
    -s.sharedMuscles.length,
    s.exercise.type === current.type ? 0 : 1,
    s.history ? 0 : 1,
    s.exercise.primaryMuscles.length - s.sharedMuscles.length,
  ];
  return found.sort((a, b) => {
    const left = rank(a);
    const right = rank(b);
    const at = left.findIndex((value, i) => value !== right[i]);
    return at < 0 ? a.exercise.name.localeCompare(b.exercise.name) : left[at]! - right[at]!;
  });
}
