import type { Exercise, Food, WorkoutSession } from '@fitlog/domain';

// B-05 global search over the member's own data already on the device: exercises, foods and finished workouts. Nothing
// is sent anywhere; a blank query finds nothing.

export type SearchScope = 'all' | 'exercises' | 'foods' | 'sessions';
export const SEARCH_SCOPES: readonly SearchScope[] = ['all', 'exercises', 'foods', 'sessions'];
const LIMIT = 20;

export function searchLocal(
  data: {
    exercises: readonly Exercise[];
    foods: readonly Food[];
    sessions: readonly WorkoutSession[];
  },
  query: string,
  scope: SearchScope,
) {
  const q = query.trim().toLocaleLowerCase();
  const has = (...texts: readonly string[]) => texts.some((x) => x.toLocaleLowerCase().includes(q));
  const want = (kind: SearchScope) => q.length > 0 && (scope === 'all' || scope === kind);
  return {
    exercises: want('exercises')
      ? data.exercises.filter((e) => !e.archived && has(e.name)).slice(0, LIMIT)
      : [],
    foods: want('foods')
      ? data.foods.filter((f) => !f.archived && has(f.name, f.brand, ...f.aliases)).slice(0, LIMIT)
      : [],
    sessions: want('sessions')
      ? data.sessions
          .filter(
            (s) =>
              s.status === 'completed' &&
              s.deletedAt === null &&
              has(s.name, ...s.instances.map((i) => i.exercise.name)),
          )
          .sort((a, b) => b.localDate.localeCompare(a.localDate))
          .slice(0, LIMIT)
      : [],
  };
}
