import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import type { MealItem, NutrientKey } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { cachedState } from '@/features/progress/cached-state';
import { CachedContent } from '@/states/CachedContent';
import { formatDate, formatMeasure, formatNumber, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Header, Screen, StatePanel } from '@/ui';
import { CopySheet } from './CopySheet';
import { categoryLabel, readCategories } from './food-categories';
import { failureText, mealStateOperation, submitFoodOperation } from './food-commands';
import { mealTotals, wholeFigure } from './food-diary';
import { itemKind, MealItemSheet } from './MealItemSheet';
import { AddFoodSheet } from './AddFoodSheet';
import { DiaryNoticeBar } from './DiaryNoticeBar';
import { UNIT_COPY } from './portions';
import { useMealDestination } from './useMealDestination';

const TILES: readonly { key: NutrientKey; label: CopyKey; unit: 'kcal' | 'g' }[] = [
  { key: 'kcal', label: 'calories', unit: 'kcal' },
  { key: 'protein', label: 'protein', unit: 'g' },
  { key: 'carbs', label: 'carbs', unit: 'g' },
  { key: 'fat', label: 'fat', unit: 'g' },
];

/** One item in a line: how much of it, its calories and its protein. A quick add has no amount of its own. */
function itemSummary(item: MealItem): string {
  const unit = t(UNIT_COPY[item.unit as keyof typeof UNIT_COPY] ?? 'foodUnitServing');
  return [
    itemKind(item) === 'quick' ? null : `${formatNumber(item.quantity)} ${unit}`,
    formatMeasure(item.nutrients.kcal, 'kcal'),
    `${t('protein')} ${formatMeasure(item.nutrients.protein, 'g')}`,
    item.estimate ? t('estimate') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** H-02 Meal: one meal's items and total (a value an item lacks stays unknown), with edit, delete and undo, copy and add. */
export function MealScreen() {
  const member = useMember();
  const { data, profile, store, drafts, syncing } = member;
  const { theme } = useTheme();
  const { category, date } = useMealDestination();
  const [editing, setEditing] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleted, setDeleted] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const categories = readCategories(drafts);
  const items = data.meals.filter(
    (m) => !m.deletedAt && m.localDate === date && m.category === category,
  );
  const totals = mealTotals(items);
  const editingItem = items.find((m) => m.id === editing) ?? null;

  async function change(
    kind: 'meal.delete' | 'meal.restore',
    id: string,
    name: string,
    revision: number,
  ) {
    setError('');
    try {
      await submitFoodOperation(
        store,
        sendOperation,
        mealStateOperation(kind, profile.id, Crypto.randomUUID(), id, revision),
      );
      setDeleted(kind === 'meal.delete' ? { id, name } : null);
    } catch (e) {
      setError(failureText(e));
    }
  }
  const undo = () => {
    if (!deleted) return;
    const current = data.meals.find((m) => m.id === deleted.id);
    if (current) void change('meal.restore', current.id, current.label, current.revision);
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Header title={categoryLabel(category)} back />
        <AppText tone="muted">{formatDate(date, 'weekdayDayMonth')}</AppText>
        <CachedContent {...cachedState(member)} refreshing={syncing}>
          {items.length > 0 && (
            <Card>
              <AppText variant="label" tone="muted">
                {t('foodMealTotals')}
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.lg }}>
                {TILES.map(({ key, label, unit }) => (
                  <View key={key} testID={`meal-total-${key}`}>
                    <AppText variant="caption" tone="muted">
                      {t(label)}
                    </AppText>
                    <AppText variant="title">
                      {formatMeasure(wholeFigure(totals[key].known), unit)}
                    </AppText>
                  </View>
                ))}
              </View>
              {TILES.some(({ key }) => totals[key].incomplete) && (
                <AppText variant="caption" tone="muted">
                  {t('incomplete')}
                </AppText>
              )}
            </Card>
          )}
          {deleted && (
            <Banner
              kind="success"
              message={tf('foodItemDeleted', { name: deleted.name })}
              actionLabel={t('undo')}
              onAction={undo}
            />
          )}
          {!!error && (
            <AppText tone="error" accessibilityRole="alert">
              {error}
            </AppText>
          )}
          {items.length === 0 ? (
            <StatePanel
              kind="empty"
              title={t('foodMealNone')}
              body={t('foodMealNoneBody')}
              icon="restaurant"
            />
          ) : (
            <View style={{ gap: theme.spacing.md }}>
              {items.map((item) => (
                <Card key={item.id}>
                  <View>
                    <AppText variant="titleMedium">{item.label}</AppText>
                    <AppText tone="muted">{itemSummary(item)}</AppText>
                  </View>
                  {itemKind(item) === 'recipe' && (
                    <AppText variant="caption" tone="muted">
                      {t('foodRecipeItemNote')}
                    </AppText>
                  )}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
                    {itemKind(item) !== 'recipe' && (
                      <Chip
                        label={t('foodEditItem')}
                        accessibilityLabel={`${t('foodEditItem')} ${item.label}`}
                        icon="edit"
                        onPress={() => setEditing(item.id)}
                      />
                    )}
                    <Chip
                      label={t('foodDeleteItem')}
                      accessibilityLabel={`${t('foodDeleteItem')} ${item.label}`}
                      tone="neutral"
                      icon="delete"
                      onPress={() => void change('meal.delete', item.id, item.label, item.revision)}
                    />
                  </View>
                </Card>
              ))}
            </View>
          )}
        </CachedContent>
        <AppButton label={t('addFood')} icon="add" onPress={() => setAdding(true)} />
        {items.length > 0 && (
          <AppButton
            label={t('foodCopyMeal')}
            variant="secondary"
            onPress={() => setCopying(true)}
          />
        )}
        {editingItem && (
          <MealItemSheet
            key={editingItem.id}
            item={editingItem}
            onDismiss={() => setEditing(null)}
          />
        )}
        {copying && (
          <CopySheet
            category={category}
            date={date}
            categories={categories}
            onDismiss={() => setCopying(false)}
            onCopied={() => setCopying(false)}
          />
        )}
        <AddFoodSheet
          visible={adding}
          category={category}
          categories={categories}
          date={date}
          onDismiss={() => setAdding(false)}
        />
      </Screen>
      <DiaryNoticeBar />
    </View>
  );
}
