import { t, type CopyKey } from '@/lib/i18n';
import { DEFAULT_CATEGORIES } from './food-diary';

// H-16: the member's meal categories. The server keeps each meal item's category as text, so a past item keeps its
// label whatever happens to this list. There is no category table yet, so the list lives in this device's local cache
// (a draft key), not on the server: it is not synced between devices (request recorded in the SC-4 handoff).

export const CATEGORIES_KEY = 'food-categories';
export const MAX_CATEGORIES = 12;
export const MAX_CATEGORY_LENGTH = 40;

const isDefault = (category: string) =>
  (DEFAULT_CATEGORIES as readonly string[]).includes(category);

/** The label to draw: a default category by its translated name, a custom one as the member wrote it. */
export function categoryLabel(category: string): string {
  return isDefault(category) ? t(category as CopyKey) : category;
}

/** The saved list, or the four defaults when nothing valid is saved. */
export function readCategories(drafts: Record<string, unknown>): string[] {
  const saved = drafts[CATEGORIES_KEY];
  if (!Array.isArray(saved)) return [...DEFAULT_CATEGORIES];
  const clean = saved.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
  return clean.length ? [...new Set(clean)].slice(0, MAX_CATEGORIES) : [...DEFAULT_CATEGORIES];
}

export type CategoryChange =
  | { kind: 'add'; name: string }
  | { kind: 'rename'; from: string; name: string }
  | { kind: 'move'; name: string; by: -1 | 1 }
  | { kind: 'remove'; name: string };

/** The list after a change, as a new array. A name is trimmed, at most 40 characters and never a duplicate. */
export function changeCategories(list: readonly string[], change: CategoryChange): string[] {
  const clean = (name: string) => name.trim().slice(0, MAX_CATEGORY_LENGTH);
  switch (change.kind) {
    case 'add': {
      const name = clean(change.name);
      if (!name || list.includes(name) || list.length >= MAX_CATEGORIES) return [...list];
      return [...list, name];
    }
    case 'rename': {
      const name = clean(change.name);
      // The words already shown (a default's label) are no change: the key stays so earlier meals stay in this group.
      if (
        !name ||
        name === categoryLabel(change.from) ||
        (name !== change.from && list.includes(name))
      )
        return [...list];
      return list.map((c) => (c === change.from ? name : c));
    }
    case 'move': {
      const at = list.indexOf(change.name);
      const to = at + change.by;
      if (at < 0 || to < 0 || to >= list.length) return [...list];
      const next = [...list];
      [next[at], next[to]] = [next[to]!, next[at]!];
      return next;
    }
    case 'remove':
      // The last category cannot go: a meal always has somewhere to be logged.
      return list.length > 1 ? list.filter((c) => c !== change.name) : [...list];
  }
}
