import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { localDateAt, type NutrientKey } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { cachedState } from '@/features/progress/cached-state';
import { CachedContent } from '@/states/CachedContent';
import { formatDate, formatMeasure, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Header, ListRow, Screen, StatePanel } from '@/ui';
import { CopySheet } from './CopySheet';
import { categoryLabel, readCategories } from './food-categories';
import { failureText, mealStateOperation, submitFoodOperation } from './food-commands';
import { mealTotals } from './food-diary';
import { itemKind, MealItemSheet } from './MealItemSheet';
import { AddFoodSheet } from './AddFoodSheet';

const TILES: readonly { key: NutrientKey; label: CopyKey; unit: 'kcal' | 'g' }[] = [
  { key: 'kcal', label: 'calories', unit: 'kcal' },
  { key: 'protein', label: 'protein', unit: 'g' },
  { key: 'carbs', label: 'carbs', unit: 'g' },
  { key: 'fat', label: 'fat', unit: 'g' },
];

/** H-02 Meal: one meal's items and total (a value an item lacks stays unknown), with edit, delete and undo, copy and add. */
export function MealScreen() {
  const member = useMember();
  const { data, profile, store, drafts, syncing } = member;
  const { theme } = useTheme();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{
      category?: string;
      date?: string;
    }>();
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
    <Screen>
      <Header title={categoryLabel(category)} back />
      <AppText tone="muted">{formatDate(date, 'weekdayDayMonth')}</AppText>
      <CachedContent {...cachedState(member)} refreshing={syncing}>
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
                <AppText variant="title">{formatMeasure(totals[key].known, unit)}</AppText>
              </View>
            ))}
          </View>
          {TILES.some(({ key }) => totals[key].incomplete) && (
            <AppText variant="caption" tone="muted">
              {t('incomplete')}
            </AppText>
          )}
        </Card>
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
              <Card key={item.id} tone="high">
                <ListRow
                  title={item.label}
                  supporting={`${formatMeasure(item.nutrients.kcal, 'kcal')} · ${formatMeasure(item.nutrients.protein, 'g')} ${t('protein')}${item.estimate ? ` · ${t('estimate')}` : ''}`}
                />
                {itemKind(item) === 'recipe' && (
                  <AppText variant="caption" tone="muted">
                    {t('foodRecipeItemNote')}
                  </AppText>
                )}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
                  {itemKind(item) !== 'recipe' && (
                    <Chip
                      label={`${t('foodEditItem')} ${item.label}`}
                      icon="edit"
                      onPress={() => setEditing(item.id)}
                    />
                  )}
                  <Chip
                    label={`${t('foodDeleteItem')} ${item.label}`}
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
          icon="history"
          onPress={() => setCopying(true)}
        />
      )}
      {editingItem && (
        <MealItemSheet key={editingItem.id} item={editingItem} onDismiss={() => setEditing(null)} />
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
  );
}
