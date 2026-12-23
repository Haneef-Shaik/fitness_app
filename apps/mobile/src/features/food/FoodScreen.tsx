import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { localDateAt, summariseDiary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, formatMeasure, t } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Header, ListRow, Screen, StatePanel } from '@/ui';
import { AddFoodSheet } from './AddFoodSheet';
import { DiaryCard } from './DiaryCard';
import { DayMicronutrients } from './micronutrients/MicronutrientViews';
import { categoryLabel, readCategories } from './food-categories';
import { dayFigures, groupMeals, mealTotals, shiftDay, type MealGroup } from './food-diary';

/** The meal's one-line summary: the first item names, and how many more. */
function mealSummary(group: MealGroup): string {
  if (!group.items.length) return t('foodMealEmpty');
  const names = group.items.slice(0, 2).map((item) => item.label);
  return group.items.length > 2
    ? `${names.join(', ')} +${group.items.length - 2}`
    : names.join(', ');
}

/** H-01 Food: the day's diary. An empty day is "Not logged", never zero (AC18); the saved diary stays visible offline. */
export function FoodScreen() {
  const { data, profile, offline, syncing, store, drafts } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const today = localDateAt(new Date(), profile.timezone);
  const [day, setDay] = useState(today);
  const [adding, setAdding] = useState<string | null>(null);
  const categories = readCategories(drafts);
  const items = data.meals.filter((m) => !m.deletedAt && m.localDate === day);
  const summary = summariseDiary(items, data.targets, day, day).days[0]!;
  const groups = groupMeals(items, categories);
  const sheetCategory = adding ?? categories[0] ?? 'breakfast';

  return (
    <Screen>
      <Header
        title={t('food')}
        action={t('foodAnalytics')}
        onAction={() => router.push('/food-analytics')}
      />
      <AppText variant="titleMedium" accessibilityRole="header">
        {formatDate(day, 'weekdayDayMonth')}
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          flexWrap: 'wrap',
        }}
      >
        <Chip
          label={t('foodPrevDay')}
          icon="arrow_back"
          onPress={() => setDay(shiftDay(day, -1))}
        />
        <Chip
          label={t('foodNextDay')}
          icon="arrow_forward"
          onPress={() => setDay(shiftDay(day, 1))}
        />
        {day !== today && <Chip label={t('today')} tone="accent" onPress={() => setDay(today)} />}
      </View>
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={null}
        timeZone={profile.timezone}
        refreshing={syncing}
      >
        {offline && (
          <AppButton
            label={t('foodSyncRetry')}
            variant="outline"
            onPress={() => void store.sync()}
          />
        )}
        <DiaryCard figures={dayFigures(summary)} />
        {!summary.logged && (
          <StatePanel
            kind="empty"
            title={t('foodDayEmptyTitle')}
            body={t('foodDayEmptyBody')}
            icon="restaurant"
          />
        )}
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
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
        <View style={{ gap: theme.spacing.sm }}>
          {groups.map((group) => {
            const kcal = mealTotals(group.items).kcal.known;
            return (
              <ListRow
                key={group.category}
                title={categoryLabel(group.category)}
                supporting={mealSummary(group)}
                {...(group.items.length ? { trailingText: formatMeasure(kcal, 'kcal') } : {})}
                onPress={() =>
                  group.items.length
                    ? router.push({
                        pathname: '/food-meal',
                        params: { category: group.category, date: day },
                      })
                    : setAdding(group.category)
                }
              />
            );
          })}
        </View>
      </CachedContent>
      <DayMicronutrients items={items} />
      <AppButton label={t('addFood')} icon="add" onPress={() => setAdding(sheetCategory)} />
      <AddFoodSheet
        visible={adding !== null}
        category={sheetCategory}
        categories={categories}
        date={day}
        onDismiss={() => setAdding(null)}
      />
    </Screen>
  );
}
