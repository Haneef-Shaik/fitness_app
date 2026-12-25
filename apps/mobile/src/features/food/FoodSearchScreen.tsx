import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Field, Header, Icon, Screen, StatePanel } from '@/ui';
import { productDraft } from './barcode/saved-food';
import { useProductIds, type ProductIds } from './barcode/useProductIds';
import { categoryLabel } from './food-categories';
import { foodSaveOperation, submitFoodOperation } from './food-commands';
import { searchSubjects, subjectId, type SearchScope, type Subject } from './food-search';
import { packagedRows } from './packaged/packaged-food';
import { PackagedResults } from './packaged/PackagedResults';
import { usePackagedSearch } from './packaged/usePackagedSearch';
import { PortionSheet } from './PortionSheet';
import { lastPortions, recentFoods, type LastPortion } from './recent-foods';
import { SearchResults } from './SearchResults';
import { useMealDestination } from './useMealDestination';

const SCOPES = [
  { scope: 'all', label: 'foodScopeAll' },
  { scope: 'mine', label: 'foodScopeMine' },
  { scope: 'recipes', label: 'foodScopeRecipes' },
  { scope: 'favourites', label: 'foodScopeFavourites' },
] as const satisfies readonly { scope: SearchScope; label: CopyKey }[];

interface Picked {
  readonly subject: Subject;
  /** What the member had last time, for a food opened from the recent list, whose row says it. */
  readonly last?: LastPortion | undefined;
  /** The ids of a packaged product that is not the member's own food yet: it is saved as one on Add, before the meal. */
  readonly unsaved: ProductIds | null;
}

/** Which foods to look through. Archived foods are the member's own, so that filter shows under "My foods". */
function Scopes({
  scope,
  hasArchived,
  onChange,
}: {
  readonly scope: SearchScope;
  readonly hasArchived: boolean;
  readonly onChange: (scope: SearchScope) => void;
}) {
  const { theme } = useTheme();
  const archived = scope === 'archived' || (scope === 'mine' && hasArchived);
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.spacing.sm }}>
        {SCOPES.map(({ scope: s, label }) => (
          <Chip key={s} label={t(label)} selected={scope === s} onPress={() => onChange(s)} />
        ))}
        {archived && (
          <Chip
            label={t('manageFoodArchivedChip')}
            selected={scope === 'archived'}
            onPress={() => onChange(scope === 'archived' ? 'mine' : 'archived')}
          />
        )}
      </View>
      {scope === 'archived' && (
        <AppText variant="caption" tone="muted">
          {t('manageFoodArchivedNote')}
        </AppText>
      )}
    </View>
  );
}

function ClearButton({ onPress }: { readonly onPress: () => void }) {
  const { theme } = useTheme();
  const side = theme.dimensions.touchTarget;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('foodClearSearch')}
      onPress={onPress}
      style={{ width: side, height: side, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name="close" role="onSurfaceVariant" size={theme.dimensions.icon} />
    </Pressable>
  );
}

/**
 * H-04 Search: foods and recipes on this device. Before anything is typed the foods logged lately come first. A search of
 * everything also lists the catalogue's packaged products, asked of the server. A search with no result offers the two ways
 * that always work. Adding goes through the H-05 portion sheet.
 */
export function FoodSearchScreen() {
  const { data, profile, store, offline } = useMember();
  const router = useRouter();
  const { category, date, categories, isToday, finish } = useMealDestination();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [picked, setPicked] = useState<Picked | null>(null);
  const searching = query.trim().length > 0;
  const results = searchSubjects({
    foods: data.foods,
    recipes: data.recipes,
    favourites: data.favourites,
    query,
    scope,
  });
  const recent: Subject[] =
    scope === 'all' && !searching
      ? recentFoods(data.meals, data.foods).map((food) => ({ kind: 'food', food }))
      : [];
  const lastTime = lastPortions(data.meals);
  const recentIds = new Set(recent.map(subjectId));
  const others = results.filter((subject) => !recentIds.has(subjectId(subject)));
  const idsFor = useProductIds();
  const packaged = usePackagedSearch(query, scope === 'all' && !offline);
  const products = packagedRows(
    packaged.items,
    data.foods,
    profile.id,
    new Set(results.map(subjectId)),
  );
  // Nothing may be called missing while the products are still being looked up, or when that failed.
  const settled = packaged.status === 'idle' || packaged.status === 'ready';
  const nothing = !results.length && !products.length && settled;
  const meal = { category, date };
  const create = () => router.push({ pathname: '/food-custom', params: meal });
  const editFood = (id: string) =>
    router.push({ pathname: '/food-custom', params: { ...meal, id } });
  const pick = (subject: Subject, last?: LastPortion) =>
    subject.kind === 'food' && subject.food.archived
      ? editFood(subject.food.id)
      : setPicked({ subject, last, unsaved: null });

  /** What the portion sheet needs beyond the food: saving a packaged product first, or editing the member's own. */
  const sheetExtras = ({ subject, unsaved }: Picked) => {
    const leaveFor = (open: () => void) => ({
      onEdit: () => {
        setPicked(null);
        open();
      },
    });
    if (subject.kind === 'recipe')
      return leaveFor(() =>
        router.push({ pathname: '/food-recipe-edit', params: { id: subject.recipe.id } }),
      );
    const { food } = subject;
    if (unsaved)
      return {
        save: () =>
          submitFoodOperation(
            store,
            sendOperation,
            foodSaveOperation(profile.id, unsaved.operation, productDraft(food), 0),
          ),
      };
    return food.ownerId === profile.id ? leaveFor(() => editFood(food.id)) : {};
  };

  return (
    <Screen>
      <Header title={tf('foodAddTo', { category: categoryLabel(category) })} back />
      {!isToday && <AppText tone="muted">{formatDate(date, 'weekdayDayMonth')}</AppText>}
      <Field
        label={t('foodSearch')}
        placeholder={t('foodSearchExample')}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        trailing={searching ? <ClearButton onPress={() => setQuery('')} /> : undefined}
      />
      <Scopes
        scope={scope}
        hasArchived={data.foods.some((food) => food.archived && food.ownerId === profile.id)}
        onChange={setScope}
      />
      <SearchResults
        title={t('foodRecent')}
        subjects={recent}
        last={lastTime}
        onPick={(subject) => pick(subject, lastTime.get(subjectId(subject)))}
      />
      <SearchResults
        {...(recent.length ? { title: t('foodAllFoods') } : {})}
        subjects={others}
        onPick={pick}
      />
      {nothing && (
        <NothingFound
          query={query.trim()}
          scope={scope}
          onCreate={create}
          onQuickAdd={() => router.replace({ pathname: '/food-quick', params: meal })}
        />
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
      {!nothing && <AppButton label={t('foodCreateFood')} variant="outline" onPress={create} />}
      {picked && (
        <PortionSheet
          key={`${picked.subject.kind}:${subjectId(picked.subject)}`}
          subject={picked.subject}
          last={picked.last}
          category={category}
          categories={categories}
          date={date}
          favourite={data.favourites.some(
            (f) => f.kind === picked.subject.kind && f.id === subjectId(picked.subject),
          )}
          {...sheetExtras(picked)}
          onDismiss={() => setPicked(null)}
          onAdded={() => {
            setPicked(null);
            finish();
          }}
        />
      )}
    </Screen>
  );
}

/** An empty list with the two ways that always work: making the food, or typing its numbers. */
function NothingFound({
  query,
  scope,
  onCreate,
  onQuickAdd,
}: {
  readonly query: string;
  readonly scope: SearchScope;
  readonly onCreate: () => void;
  readonly onQuickAdd: () => void;
}) {
  if (scope === 'archived' && !query)
    return (
      <StatePanel
        kind="empty"
        title={t('manageFoodArchivedEmptyTitle')}
        body={t('manageFoodArchivedEmptyBody')}
        icon="history"
      />
    );
  return (
    <StatePanel
      kind={query ? 'filteredEmpty' : 'empty'}
      title={query ? tf('foodNoMatchTitle', { query }) : t('foodNoFoodsTitle')}
      body={t(query ? 'foodNoMatchBody' : 'foodNoFoodsBody')}
      {...(query ? {} : { icon: 'restaurant' as const })}
      action={{ label: t('foodCreateShort'), onPress: onCreate }}
      secondaryAction={{ label: t('quickAdd'), onPress: onQuickAdd }}
    />
  );
}
