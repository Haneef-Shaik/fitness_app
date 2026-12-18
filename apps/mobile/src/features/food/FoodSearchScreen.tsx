import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Field, Header, ListRow, Screen, StatePanel } from '@/ui';
import { categoryLabel, readCategories } from './food-categories';
import {
  searchSubjects,
  subjectId,
  subjectName,
  type SearchScope,
  type Subject,
} from './food-search';
import { PortionSheet } from './PortionSheet';

const SCOPES: readonly {
  scope: SearchScope;
  label:
    | 'foodScopeAll'
    | 'foodScopeMine'
    | 'foodScopeRecipes'
    | 'foodScopeFavourites'
    | 'manageFoodArchivedChip';
}[] = [
  { scope: 'all', label: 'foodScopeAll' },
  { scope: 'mine', label: 'foodScopeMine' },
  { scope: 'recipes', label: 'foodScopeRecipes' },
  { scope: 'favourites', label: 'foodScopeFavourites' },
  { scope: 'archived', label: 'manageFoodArchivedChip' },
];

function supporting(subject: Subject): string {
  if (subject.kind === 'recipe') return t('foodScopeRecipes');
  const { food } = subject;
  const unit =
    food.referenceUnit === 'serving'
      ? t('foodUnitServing')
      : food.referenceUnit === 'ml'
        ? t('foodUnitMl')
        : t('unitG');
  const per = tf('foodPer', { quantity: food.referenceQuantity, unit });
  return food.brand ? `${food.brand} · ${per}` : per;
}

/**
 * H-04 Search: foods and recipes on this device, the member's own first. A search with no result is the filtered-empty
 * state with a way out; a library with nothing in it offers to create a food. Adding goes through the H-05 portion sheet.
 */
export function FoodSearchScreen() {
  const { data, profile, drafts } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{
      category?: string;
      date?: string;
    }>();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [picked, setPicked] = useState<Subject | null>(null);
  const categories = readCategories(drafts);
  const results = searchSubjects({
    foods: data.foods,
    recipes: data.recipes,
    favourites: data.favourites,
    query,
    scope,
  });
  const favourite = (s: Subject) =>
    data.favourites.some((f) => f.kind === s.kind && f.id === subjectId(s));
  const nothingAtAll =
    !data.foods.some((f) => !f.archived) && !data.recipes.some((r) => !r.archived);
  const searching = query.trim().length > 0;

  return (
    <Screen>
      <Header title={tf('foodAddTo', { category: categoryLabel(category) })} back />
      <Field label={t('foodSearch')} value={query} onChangeText={setQuery} autoCapitalize="none" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {SCOPES.map(({ scope: s, label }) => (
          <Chip key={s} label={t(label)} selected={scope === s} onPress={() => setScope(s)} />
        ))}
      </View>
      {scope === 'archived' && (
        <AppText variant="caption" tone="muted">
          {t('manageFoodArchivedNote')}
        </AppText>
      )}
      {scope === 'archived' && results.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t('manageFoodArchivedEmptyTitle')}
          body={t('manageFoodArchivedEmptyBody')}
          icon="history"
        />
      ) : results.length === 0 ? (
        nothingAtAll ? (
          <StatePanel
            kind="empty"
            title={t('foodNoFoodsTitle')}
            body={t('foodNoFoodsBody')}
            icon="restaurant"
            action={{
              label: t('foodCreateFood'),
              onPress: () => router.push({ pathname: '/food-custom', params: { category, date } }),
            }}
          />
        ) : (
          <StatePanel
            kind="filteredEmpty"
            title={
              searching ? tf('foodNoMatchTitle', { query: query.trim() }) : t('foodNoFoodsTitle')
            }
            body={t('foodNoMatchBody')}
            action={{
              label: t('foodClearSearch'),
              onPress: () => {
                setQuery('');
                setScope('all');
              },
            }}
          />
        )
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          {results.map((subject) => {
            const kcal =
              subject.kind === 'food' ? subject.food.nutrients.kcal : subject.recipe.nutrients.kcal;
            return (
              <ListRow
                key={`${subject.kind}:${subjectId(subject)}`}
                title={subjectName(subject)}
                supporting={supporting(subject)}
                trailingText={formatMeasure(kcal, 'kcal')}
                onPress={() =>
                  subject.kind === 'food' && subject.food.archived
                    ? router.push({
                        pathname: '/food-custom',
                        params: { id: subject.food.id, category, date },
                      })
                    : setPicked(subject)
                }
              />
            );
          })}
        </View>
      )}
      <AppButton
        label={t('foodCreateFood')}
        variant="outline"
        onPress={() => router.push({ pathname: '/food-custom', params: { category, date } })}
      />
      {picked && (
        <PortionSheet
          key={`${picked.kind}:${subjectId(picked)}`}
          subject={picked}
          category={category}
          categories={categories}
          date={date}
          favourite={favourite(picked)}
          {...(picked.kind === 'food' && picked.food.ownerId === profile.id
            ? {
                onEdit: () => {
                  setPicked(null);
                  router.push({
                    pathname: '/food-custom',
                    params: { id: picked.food.id, category, date },
                  });
                },
              }
            : {})}
          onDismiss={() => setPicked(null)}
          onAdded={() => {
            setPicked(null);
            router.back();
          }}
        />
      )}
    </Screen>
  );
}
