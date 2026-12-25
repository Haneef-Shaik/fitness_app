import type { MemberData } from '@/data/types';
import { t, tf } from '@/lib/i18n';
import { categoryLabel } from './food-categories';
import { failureOf } from './food-commands';

interface DiaryStore {
  sync(): Promise<unknown>;
  getSnapshot(): { readonly data: Pick<MemberData, 'meals'> };
}

/**
 * The text for an add the server refused because this very item is already in the diary, or null for any other failure. It
 * happens when the first add arrived but its reply was lost, and the member then changed the amount or the meal: the item
 * keeps what it was first added with, so the member is told where it is instead of being refused for ever.
 */
export async function alreadyLoggedText(
  error: unknown,
  store: DiaryStore,
  itemId: string,
): Promise<string | null> {
  const { code, message } = failureOf(error);
  if (code !== '40001' || !/already exists/i.test(message)) return null;
  // The diary here may not hold the item yet; without a connection the message simply names no meal.
  await store.sync().catch(() => undefined);
  const item = store.getSnapshot().data.meals.find((m) => m.id === itemId && !m.deletedAt);
  return item
    ? tf('foodAlreadyAddedTo', { category: categoryLabel(item.category) })
    : t('foodAlreadyAdded');
}
