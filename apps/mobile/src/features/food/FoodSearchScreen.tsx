import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Field, Header, ListRow, Screen, StatePanel } from '@/ui';
import { productDraft } from './barcode/saved-food';
import { useProductIds, type ProductIds } from './barcode/useProductIds';
import { categoryLabel, readCategories } from './food-categories';
import { foodSaveOperation, submitFoodOperation } from './food-commands';
import { searchSubjects, subjectId, type SearchScope, type Subject } from './food-search';
import { FoodResultRow } from './FoodResultRow';
import { packagedRows } from './packaged/packaged-food';
import { PackagedResults } from './packaged/PackagedResults';
import { usePackagedSearch } from './packaged/usePackagedSearch';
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

interface Picked {
  readonly subject: Subject;
  /** The ids of a packaged product that is not the member's own food yet: it is saved as one on Add, before the meal. */
  readonly unsaved: ProductIds | null;
}

/**
 * H-04 Search: foods and recipes on this device, the member's own first. A search with no result is the filtered-empty
 * state with a way out; a library with nothing in it offers to create a food. Under them, a search of everything also lists
 * the catalogue's packaged products, asked of the server. Adding goes through the H-05 portion sheet.
 */
export function FoodSearchScreen() {
  const { data, profile, drafts, store, offline } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{
      category?: string;
      date?: string;
    }>();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [picked, setPicked] = useState<Picked | null>(null);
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
  const idsFor = useProductIds();
  const packaged = usePackagedSearch(query, scope === 'all' && !offline);
  const products = packagedRows(
    packaged.items,
    data.foods,
    profile.id,
    new Set(results.map(subjectId)),
  );
  // Nothing may be called missing while the products are still being looked up, or when that failed.
  const productsSettled = packaged.status === 'idle' || packaged.status === 'ready';
  const pickSubject = (subject: Subject) => setPicked({ subject, unsaved: null });
  /** What the portion sheet needs beyond the food: saving a packaged product first, or editing the member's own food. */
  const sheetExtras = ({ subject, unsaved }: Picked) => {
    if (subject.kind !== 'food') return {};
    const { food } = subject;
    if (unsaved)
      return {
        attribution: t('barcodeFromOff'),
        save: () =>
          submitFoodOperation(
            store,
            sendOperation,
            foodSaveOperation(profile.id, unsaved.operation, productDraft(food), 0),
          ),
      };
    if (food.ownerId !== profile.id) return {};
    return {
      onEdit: () => {
        setPicked(null);
        router.push({ pathname: '/food-custom', params: { id: food.id, category, date } });
      },
    };
  };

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
        products.length > 0 || !productsSettled ? null : nothingAtAll ? (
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
            const key = `${subject.kind}:${subjectId(subject)}`;
            if (subject.kind === 'recipe')
              return (
                <ListRow
                  key={key}
                  title={subject.recipe.name}
                  supporting={t('foodScopeRecipes')}
                  trailingText={formatMeasure(subject.recipe.nutrients.kcal, 'kcal')}
                  onPress={() => pickSubject(subject)}
                />
              );
            return (
              <FoodResultRow
                key={key}
                food={subject.food}
                onPress={() =>
                  subject.food.archived
                    ? router.push({
                        pathname: '/food-custom',
                        params: { id: subject.food.id, category, date },
                      })
                    : pickSubject(subject)
                }
              />
            );
          })}
        </View>
      )}
      {scope === 'all' && searching && (
        <PackagedResults
          search={packaged}
          rows={products}
          offline={offline}
          ownerId={profile.id}
          idsFor={idsFor}
          onPick={(food, unsaved) => setPicked({ subject: { kind: 'food', food }, unsaved })}
        />
      )}
      <AppButton
        label={t('foodCreateFood')}
        variant="outline"
        onPress={() => router.push({ pathname: '/food-custom', params: { category, date } })}
      />
      {picked && (
        <PortionSheet
          key={`${picked.subject.kind}:${subjectId(picked.subject)}`}
          subject={picked.subject}
          category={category}
          categories={categories}
          date={date}
          favourite={favourite(picked.subject)}
          {...sheetExtras(picked)}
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
