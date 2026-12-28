import type { Exercise } from '@fitlog/domain';
import { t, tf, type CopyKey } from '@/lib/i18n';

// What a workout trains, in words a beginner knows. A plan calls its days "Lower 2" or "Pull B"; the exercises say which part of
// the body that is, so a screen can lead with it (docs/24 §4). Nothing is stored: it is read from the exercises each time.

export type Area = 'chest' | 'back' | 'shoulders' | 'arms' | 'core' | 'legs';

/** The catalogue's muscles and regions (content/exercises/muscles.json), and the older names records still carry. */
const AREAS: Readonly<Record<Area, readonly string[]>> = {
  chest: ['chest'],
  back: ['back', 'lats', 'upper back', 'traps', 'lower back'],
  shoulders: ['shoulders', 'front delts', 'side delts', 'rear delts', 'rotator cuff'],
  arms: ['arms', 'biceps', 'triceps', 'forearms'],
  core: ['core', 'abs', 'obliques'],
  legs: [
    'legs',
    'quadriceps',
    'quads',
    'hamstrings',
    'calves',
    'posterior chain',
    'hips',
    'glutes',
    'outer hips',
    'inner thighs',
    'hip flexors',
  ],
};
const COPY: Readonly<Record<Area, CopyKey>> = {
  chest: 'areaChest',
  back: 'areaBack',
  shoulders: 'areaShoulders',
  arms: 'areaArms',
  core: 'areaCore',
  legs: 'areaLegs',
};
const AREA_OF = new Map(
  (Object.keys(AREAS) as Area[]).flatMap((area) => AREAS[area].map((name) => [name, area])),
);
const UPPER: readonly Area[] = ['chest', 'back', 'shoulders', 'arms'];
const PUSH: readonly Area[] = ['chest', 'shoulders'];
const LISTED = 3;

const capitalised = (words: string) => words.charAt(0).toLocaleUpperCase() + words.slice(1);
const clean = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** The part of the body a stored muscle name belongs to; null for one nobody listed, which is then left out. */
export const areaOf = (muscle: string): Area | null => AREA_OF.get(clean(muscle)) ?? null;

type Works = { readonly exercise: Pick<Exercise, 'primaryMuscles'> };

/** Areas by how many of the exercises train them, most first. An exercise counts once for each area. */
function rankedAreas(items: readonly Works[]): Area[] {
  const trained = items.flatMap((item) => [
    ...new Set(item.exercise.primaryMuscles.map(areaOf).filter((a) => a !== null)),
  ]);
  const count = (area: Area) => trained.filter((a) => a === area).length;
  return [...new Set(trained)].sort((a, b) => count(b) - count(a));
}

/** Legs with both sides of the upper body. A pull day whose deadlift also works the legs is not one. */
const isFullBody = (areas: readonly Area[], upper: number) =>
  areas.includes('legs') &&
  (upper >= LISTED || (areas.includes('back') && areas.some((a) => PUSH.includes(a))));

function phrase(areas: readonly Area[]): string {
  const upper = areas.filter((a) => UPPER.includes(a)).length;
  if (isFullBody(areas, upper)) return t('areaFull');
  if (upper === UPPER.length) return t('areaUpper');
  const [a, b, c] = areas.slice(0, LISTED).map((area) => t(COPY[area]));
  if (c) return tf('listThree', { a: a!, b: b!, c });
  return b ? tf('listTwo', { a: a!, b }) : a!;
}

/** "Legs and core", from the exercises; null when none of their muscles is known. */
export function focusText(items: readonly Works[]): string | null {
  const areas = rankedAreas(items);
  if (areas.length === 0) return null;
  return capitalised(phrase(areas));
}

/** "Shoulders, legs": the parts of the body some muscles belong to, once each; a name nobody listed stays as it is. */
export const areasText = (muscles: readonly string[]): string =>
  capitalised([...new Set(muscles.map(areaName))].join(', '));

const areaName = (muscle: string): string => {
  const area = areaOf(muscle);
  return area === null ? muscle : t(COPY[area]);
};

/** What to call a workout: the plain words first, with its own name beside them when that adds something. */
export function dayTitle(
  name: string,
  items: readonly Works[],
): { title: string; name: string | null } {
  const focus = focusText(items);
  if (focus === null || clean(focus) === clean(name)) return { title: name, name: null };
  return { title: focus, name };
}
