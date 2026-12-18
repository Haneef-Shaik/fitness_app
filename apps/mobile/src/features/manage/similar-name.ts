import type { Exercise } from '@fitlog/domain';

/** A simple plural off a word: presses to press, squats to squat; a word ending in ss (press) and short words (abs) stay. */
const stem = (word: string) =>
  word.endsWith('sses')
    ? word.slice(0, -2)
    : word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
      ? word.slice(0, -1)
      : word;

/** The words of a name as one comparable key: case, accents, punctuation, spacing, word order and a simple plural are not differences. */
export function nameKey(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]+/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean)
    .map(stem)
    .sort();
  return words.join(' ');
}

/** True when the two keys differ by one inserted, removed or changed letter (a typo), for names long enough that this means something. */
function oneLetterApart(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && long[i] === short[i]) i += 1;
  if (long.length === short.length) return long.slice(i + 1) === short.slice(i + 1);
  return long.slice(i + 1) === short.slice(i);
}

export interface SimilarExercise {
  exercise: Exercise;
  /** The name is the same word for word (apart from case and edge spaces), not only alike. */
  exact: boolean;
}

const sameWords = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * The exercise a name would most likely duplicate (PRD 6.1: a similar name warns but is allowed). Looks through the whole library,
 * archived ones included, never the exercise being edited. An exact name beats a near one and an active exercise beats an archived one.
 */
export function findSimilarExercise(
  typed: string,
  library: readonly Exercise[],
  editingId: string | null,
): SimilarExercise | null {
  const key = nameKey(typed);
  if (key === '') return null;
  const hits = library
    .filter((e) => e.id !== editingId)
    .map((exercise) => ({
      exercise,
      exact: sameWords(exercise.name, typed),
      key: nameKey(exercise.name),
    }))
    .filter((h) => h.key === key || oneLetterApart(h.key, key));
  const rank = (h: (typeof hits)[number]) =>
    (h.exact ? 0 : h.key === key ? 1 : 2) * 2 + (h.exercise.archived ? 1 : 0);
  const best = [...hits].sort((a, b) => rank(a) - rank(b))[0];
  return best ? { exercise: best.exercise, exact: best.exact } : null;
}
