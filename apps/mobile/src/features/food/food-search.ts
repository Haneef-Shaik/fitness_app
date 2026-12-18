import type { Food } from '@fitlog/domain';
import type { FoodFavourite, Recipe } from '@/data/food-reads';

// H-04 search over the foods and recipes already on the device. Order (PRD 9.1): the member's own foods and recipes,
// then exact names and aliases, then prefixes, then other matches; the catalogue after. Archived items are not listed, except in the 'archived' scope, which lists
// only the member's own archived foods so they can be found and restored (AP-1).

export type SearchScope = 'all' | 'mine' | 'recipes' | 'favourites' | 'archived';
export type Subject = { kind: 'food'; food: Food } | { kind: 'recipe'; recipe: Recipe };

export const MAX_QUERY = 100;
export const MAX_RESULTS = 50;

export const subjectId = (s: Subject) => (s.kind === 'food' ? s.food.id : s.recipe.id);
export const subjectName = (s: Subject) => (s.kind === 'food' ? s.food.name : s.recipe.name);
const isMine = (s: Subject) => (s.kind === 'recipe' ? true : s.food.ownerId !== null);
const archived = (s: Subject) => (s.kind === 'food' ? s.food.archived : s.recipe.archived);
const words = (s: Subject) =>
  s.kind === 'food' ? [s.food.name, ...s.food.aliases, s.food.brand] : [s.recipe.name];

const norm = (text: string) => text.toLocaleLowerCase().replace(/\s+/g, ' ').trim();

/** 0 exact name or alias, 1 prefix, 2 a word starts with it, 3 contains it, null no match. */
function tier(subject: Subject, query: string): number | null {
  let best: number | null = null;
  for (const raw of words(subject)) {
    const word = norm(raw);
    if (!word) continue;
    const at = word.indexOf(query);
    const t =
      word === query ? 0 : at === 0 ? 1 : at > 0 && word[at - 1] === ' ' ? 2 : at > 0 ? 3 : null;
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

export interface SearchInput {
  foods: readonly Food[];
  recipes: readonly Recipe[];
  favourites: readonly FoodFavourite[];
  query: string;
  scope: SearchScope;
  limit?: number;
}

export function searchSubjects({
  foods,
  recipes,
  favourites,
  query,
  scope,
  limit = MAX_RESULTS,
}: SearchInput): Subject[] {
  const needle = norm(query.slice(0, MAX_QUERY));
  const favourite = new Set(favourites.map((f) => `${f.kind}:${f.id}`));
  const isFavourite = (s: Subject) => favourite.has(`${s.kind}:${subjectId(s)}`);
  const all: Subject[] = [
    ...foods.map((food): Subject => ({ kind: 'food', food })),
    ...recipes.map((recipe): Subject => ({ kind: 'recipe', recipe })),
  ].filter((s) =>
    scope === 'archived' ? s.kind === 'food' && isMine(s) && archived(s) : !archived(s),
  );
  const inScope = all.filter((s) =>
    scope === 'mine'
      ? isMine(s)
      : scope === 'recipes'
        ? s.kind === 'recipe'
        : scope === 'favourites'
          ? isFavourite(s)
          : true,
  );
  const ranked = inScope.flatMap((subject) => {
    const t = needle ? tier(subject, needle) : 0;
    return t === null ? [] : [{ subject, t }];
  });
  ranked.sort(
    (a, b) =>
      (needle ? 0 : Number(isFavourite(b.subject)) - Number(isFavourite(a.subject))) ||
      Number(isMine(b.subject)) - Number(isMine(a.subject)) ||
      a.t - b.t ||
      subjectName(a.subject).localeCompare(subjectName(b.subject)),
  );
  return ranked.slice(0, limit).map((r) => r.subject);
}
