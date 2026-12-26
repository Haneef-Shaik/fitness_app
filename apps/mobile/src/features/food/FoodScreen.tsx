import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { localDateAt, summariseDiary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { cachedState } from '@/features/progress/cached-state';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppButton, AppText, Header, ListRow, Screen } from '@/ui';
import { AddFoodSheet } from './AddFoodSheet';
import { DayPicker } from './DayPicker';
import { useDiaryNotice, type DiaryNotice } from './diary-notice';
import { DiaryCard, EmptyDayCard } from './DiaryCard';
import { DiaryNoticeBar } from './DiaryNoticeBar';
import { categoryLabel, readCategories } from './food-categories';
import { dayFigures, groupMeals, mealTotals, type MealGroup } from './food-diary';
import { localHour, mealForAdding } from './meal-choice';
import { DayMicronutrients } from './micronutrients/MicronutrientViews';

/** The meal's one-line summary: the first item names, and how many more. */
function mealSummary(group: MealGroup): string {
  if (!group.items.length) return t('foodMealEmpty');
  const names = group.items.slice(0, 2).map((item) => item.label);
  return group.items.length > 2
    ? `${names.join(', ')} +${group.items.length - 2}`
    : names.join(', ');
}

/** A meal's calories, said to be a lower bound when an item in it does not state its own. */
function mealCalories(group: MealGroup): string {
  const { kcal } = mealTotals(group.items);
  const value = formatMeasure(kcal.known, 'kcal');
  return kcal.incomplete && kcal.known !== null ? tf('foodAtLeast', { value }) : value;
}

/** The heading over the meals, with the way to change which meals there are. */
function MealsHeading() {
  const { theme } = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('meals')}
      </AppText>
      <Pressable
        onPress={() => router.push('/food-categories')}
        accessibilityRole="button"
        accessibilityLabel={t('foodCategoriesLink')}
        style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
      >
        <AppText tone="accent" variant="label">
          {t('foodCategoriesLink')}
        </AppText>
      </Pressable>
    </View>
  );
}

/**
 * The day on show and the add sheet. A link to `/food?add=1` opens the sheet on today once: the parameter is dropped as it is
 * used, so neither Back nor a refresh opens the sheet again, and the same link works a second time.
 */
function useDiaryDay(today: string) {
  const router = useRouter();
  const { add } = useLocalSearchParams<{ add?: string }>();
  // Null is today, so a diary left open past midnight moves on with the day.
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ category: string | null } | null>(null);
  const [asked, setAsked] = useState<string | undefined>(undefined);
  if (add !== asked) {
    setAsked(add);
    if (add) {
      setPicked(null);
      setAdding({ category: null });
    }
  }
  useEffect(() => {
    if (!add) return;
    // Opened by the link itself there is nowhere to go back to, and only replacing the route changes the address on the web.
    if (router.canGoBack()) router.setParams({ add: undefined });
    else router.replace('/food');
  }, [add, router]);
  return {
    day: picked ?? today,
    setDay: (day: string) => setPicked(day === today ? null : day),
    adding,
    setAdding,
  };
}

/** H-01 Food: the day's diary. An empty day says so, never zero (AC18); the saved diary stays visible offline. */
export function FoodScreen() {
  const member = useMember();
  const { data, profile, offline, syncing, store, drafts } = member;
  const { theme } = useTheme();
  const router = useRouter();
  const now = new Date();
  const today = localDateAt(now, profile.timezone);
  const { day, setDay, adding, setAdding } = useDiaryDay(today);
  // Food added from elsewhere may be for another day: the diary moves to it, so the confirmation is about what is shown.
  const notice = useDiaryNotice(profile.id);
  const [shown, setShown] = useState<DiaryNotice | null>(null);
  if (notice !== shown) {
    setShown(notice);
    if (notice?.kind === 'added') setDay(notice.date);
  }
  const categories = readCategories(drafts);
  const items = data.meals.filter((m) => !m.deletedAt && m.localDate === day);
  const summary = summariseDiary(items, data.targets, day, day).days[0]!;
  const figures = dayFigures(summary);
  const usual = mealForAdding({
    categories,
    items,
    day,
    today,
    hour: localHour(now, profile.timezone),
  });
  const openAdd = () => setAdding({ category: null });

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Header
          title={t('food')}
          action={t('foodAnalytics')}
          onAction={() => router.push('/food-analytics')}
        />
        <DayPicker day={day} today={today} onChange={setDay} />
        <CachedContent {...cachedState(member)} refreshing={syncing}>
          {offline && (
            <AppButton
              label={t('foodSyncRetry')}
              variant="outline"
              onPress={() => void store.sync()}
            />
          )}
          {summary.logged ? <DiaryCard figures={figures} /> : <EmptyDayCard figures={figures} />}
          <AppButton label={t('addFood')} icon="add" onPress={openAdd} />
          <MealsHeading />
          <View style={{ gap: theme.spacing.sm }}>
            {groupMeals(items, categories).map((group) => (
              <ListRow
                key={group.category}
                title={categoryLabel(group.category)}
                supporting={mealSummary(group)}
                {...(group.items.length ? { trailingText: mealCalories(group) } : {})}
                onPress={() =>
                  group.items.length
                    ? router.push({
                        pathname: '/food-meal',
                        params: { category: group.category, date: day },
                      })
                    : setAdding({ category: group.category })
                }
              />
            ))}
          </View>
        </CachedContent>
        <DayMicronutrients items={items} />
      </Screen>
      <AddFoodSheet
        visible={adding !== null}
        category={adding?.category ?? usual}
        categories={categories}
        date={day}
        onDismiss={() => setAdding(null)}
      />
      <DiaryNoticeBar />
    </View>
  );
}
