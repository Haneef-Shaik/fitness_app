import type { MealItem } from '@fitlog/domain';

/** The household portion an item was logged by, such as 2 × katori. */
export interface LoggedPortion {
  readonly name: string;
  readonly count: number;
}
/** A meal item as the diary holds it. `portion` is null for a plain quantity, and missing on one read by an older version. */
export type LoggedMeal = MealItem & { readonly portion?: LoggedPortion | null };

/** Reads the server's stored portion; anything this version cannot read counts as a plain quantity. */
export function loggedPortion(raw: unknown): LoggedPortion | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { name, count } = raw as { name?: unknown; count?: unknown };
  return typeof name === 'string' && name && typeof count === 'number' && count > 0
    ? { name, count }
    : null;
}
