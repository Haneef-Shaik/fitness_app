import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { readCategories } from './food-categories';
import { isDate } from './food-diary';
import { localHour, mealForAdding } from './meal-choice';

export interface MealDestination {
  readonly category: string;
  readonly date: string;
  /** Whether that day is today; a screen names any other day. */
  readonly isToday: boolean;
  readonly categories: readonly string[];
  /** Leaves after adding, to a screen that confirms it: the diary or meal the member came from, or else the diary. */
  readonly finish: () => void;
}

/**
 * The meal and day a screen adds to: the ones it was opened for, otherwise today and the meal for the time of day. They are
 * settled when the screen opens, so an entry being typed never moves to another meal.
 */
export function useMealDestination(): MealDestination {
  const { data, profile, drafts } = useMember();
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string; date?: string }>();
  const categories = readCategories(drafts);
  const [opened] = useState(() => {
    const now = new Date();
    const today = localDateAt(now, profile.timezone);
    const date = params.date && isDate(params.date) ? params.date : today;
    const hour = localHour(now, profile.timezone);
    return {
      date,
      today,
      category: mealForAdding({ categories, items: data.meals, day: date, today, hour }),
    };
  });
  const finish = () => {
    if (params.category && router.canGoBack()) router.back();
    else router.dismissTo('/food');
  };
  return {
    category: params.category || opened.category,
    date: opened.date,
    isToday: opened.date === opened.today,
    categories,
    finish,
  };
}
