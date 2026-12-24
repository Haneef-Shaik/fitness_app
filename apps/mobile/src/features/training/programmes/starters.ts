import type { Exercise, PlanDay, Programme } from '@fitlog/domain';
import type { WeightUnit } from '../logger/logger-model';
import templates from './starter-programmes.generated.json';

// The three starter programmes (PRD 6.1), bundled from content/ (scripts/content/starter-bundle.test.mjs holds the file to
// it). Adding one makes an ordinary programme of the member's own, saved like any they build, so it works offline and is
// theirs to edit. Its exercises must be in their library, so a starter is offered only when all of them are.

export interface Starter {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly level: 'introductory' | 'intermediate';
  readonly days: readonly PlanDay[];
}

export const STARTERS = templates as unknown as readonly Starter[];

const key = (exercise: Pick<Exercise, 'id' | 'version'>) => `${exercise.id}:${exercise.version}`;
const usable = (library: readonly Exercise[]) =>
  new Map(library.filter((e) => !e.archived).map((e) => [key(e), e]));

export function availableStarters(library: readonly Exercise[]): readonly Starter[] {
  const have = usable(library);
  return STARTERS.filter((starter) =>
    starter.days.every((day) => day.exercises.every((rx) => have.has(key(rx.exercise)))),
  );
}

/** The member's copy: fresh ids, the exercises as their library holds them, and weight steps in their unit. */
export function starterProgramme(
  starter: Starter,
  library: readonly Exercise[],
  own: { uuid: () => string; now: string; unit: WeightUnit; current: boolean },
): Programme {
  const have = usable(library);
  return {
    id: own.uuid(),
    name: starter.name,
    description: starter.description,
    version: 1,
    current: own.current,
    archived: false,
    createdAt: own.now,
    updatedAt: own.now,
    days: starter.days.map((day) => ({
      ...day,
      id: own.uuid(),
      weekdays: [...day.weekdays],
      exercises: day.exercises.map((rx) => ({
        ...rx,
        id: own.uuid(),
        exercise: have.get(key(rx.exercise))!,
        ...(rx.progression ? { progression: { ...rx.progression, incrementUnit: own.unit } } : {}),
      })),
    })),
  };
}
