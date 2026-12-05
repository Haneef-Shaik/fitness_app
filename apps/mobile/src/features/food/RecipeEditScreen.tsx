import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { type Food, type FoodUnit } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import type { Recipe } from '@/data/food-reads';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Banner,
  Card,
  Field,
  Header,
  ListRow,
  Screen,
  Sheet,
  StatePanel,
} from '@/ui';
import {
  failureText,
  recipeArchiveOperation,
  recipeDraftFrom,
  recipeSaveOperation,
  submitFoodOperation,
  type RecipeForm,
} from './food-commands';
import { searchSubjects } from './food-search';

interface Ingredient {
  id: string;
  foodId: string;
  foodVersion: number | null;
  name: string;
  quantity: string;
  unit: FoodUnit;
}
interface FormState {
  operation: string;
  name: string;
  servings: string;
  notes: string;
  cookedYield: RecipeForm['cookedYield'];
  ingredients: Ingredient[];
}

const UNITS: readonly FoodUnit[] = ['g', 'ml', 'serving'];
const UNIT_COPY = { g: 'unitG', ml: 'foodUnitMl', serving: 'foodUnitServing' } as const;
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);

function parseIngredient(raw: unknown): Ingredient | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (
    typeof r.id !== 'string' ||
    typeof r.foodId !== 'string' ||
    !UNITS.includes(r.unit as FoodUnit)
  )
    return null;
  return {
    id: r.id,
    foodId: r.foodId,
    foodVersion: typeof r.foodVersion === 'number' ? r.foodVersion : null,
    name: text(r.name),
    quantity: text(r.quantity),
    unit: r.unit as FoodUnit,
  };
}

/** Restores a saved draft field by field; anything that is not the right type falls back to the starting value. */
function parseDraft(raw: unknown, start: FormState): FormState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const ingredients = Array.isArray(r.ingredients)
    ? r.ingredients.map(parseIngredient).filter((i): i is Ingredient => i !== null)
    : start.ingredients;
  return {
    operation: text(r.operation, start.operation),
    name: text(r.name, start.name),
    servings: text(r.servings, start.servings),
    notes: text(r.notes, start.notes),
    cookedYield: start.cookedYield,
    ingredients,
  };
}

const startFrom = (recipe: Recipe | null, operation: string): FormState => ({
  operation,
  name: recipe?.name ?? '',
  servings: String(recipe?.yieldServings ?? 1),
  notes: recipe?.notes ?? '',
  cookedYield: recipe?.cookedYield ?? null,
  // Every stored ingredient stays on the form. One in a unit the form cannot send fails the save with the generic
  // message rather than being dropped from the recipe without the member knowing.
  ingredients: (recipe?.ingredients ?? []).map((i) => ({
    id: i.id,
    foodId: i.foodId,
    foodVersion: i.foodVersion,
    name: i.name,
    quantity: String(i.quantity),
    unit: i.unit as FoodUnit,
  })),
});

/**
 * H-11 Recipe editor: a recipe is a name, the servings it makes and ingredients (a food and an amount). The server
 * prices it and keeps a version; an edit is saved against the version seen and meals already logged keep theirs. The
 * form is a draft on this device; Save needs a connection.
 */
export function RecipeEditScreen() {
  const { data, profile, store, offline } = useMember();
  const router = useRouter();
  const { id: editId } = useLocalSearchParams<{ id?: string }>();
  const existing = editId ? (data.recipes.find((r) => r.id === editId) ?? null) : null;
  if (editId && !existing)
    return (
      <Screen>
        <Header title={t('recipeEditTitle')} back />
        <StatePanel kind="unauthorized" title={t('foodErrNotFound')} />
      </Screen>
    );
  return (
    <Form
      existing={existing}
      foods={data.foods}
      offline={offline}
      store={store}
      profileId={profile.id}
      router={router}
    />
  );
}

interface FormProps {
  existing: Recipe | null;
  foods: readonly Food[];
  offline: boolean;
  store: ReturnType<typeof useMember>['store'];
  profileId: string;
  router: ReturnType<typeof useRouter>;
}

function Form({ existing, foods, offline, store, profileId, router }: FormProps) {
  const { theme } = useTheme();
  const [newId] = useState(() => Crypto.randomUUID());
  const id = existing?.id ?? newId;
  const start = startFrom(existing, Crypto.randomUUID());
  const draft = useDraft<FormState>(`recipe:${id}`, start, (raw) => parseDraft(raw, start));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const form = draft.value;
  const set = (patch: Partial<FormState>) =>
    draft.setValue((d) => ({ ...d, ...patch, operation: Crypto.randomUUID() }));
  const edit = (index: number, patch: Partial<Ingredient>) =>
    set({
      ingredients: form.ingredients.map((ing, i) => (i === index ? { ...ing, ...patch } : ing)),
    });
  const matches = searchSubjects({
    foods: foods.filter((f) => !f.archived),
    recipes: [],
    favourites: [],
    query,
    scope: 'all',
    limit: 20,
  });

  function add(food: Food) {
    set({
      ingredients: [
        ...form.ingredients,
        {
          id: Crypto.randomUUID(),
          foodId: food.id,
          foodVersion: food.version,
          name: food.name,
          quantity: String(food.referenceQuantity),
          unit: food.referenceUnit,
        },
      ],
    });
    setPicking(false);
    setQuery('');
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const recipe = recipeDraftFrom(id, form as RecipeForm);
      await submitFoodOperation(
        store,
        sendOperation,
        recipeSaveOperation(profileId, form.operation, recipe, existing?.version ?? 0),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!existing) return;
    setBusy(true);
    setError('');
    try {
      await submitFoodOperation(
        store,
        sendOperation,
        recipeArchiveOperation(
          profileId,
          Crypto.randomUUID(),
          id,
          existing.version,
          !existing.archived,
        ),
      );
      router.back();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t(existing ? 'recipeEditTitle' : 'recipeNew')} back />
      {existing && (
        <>
          <AppText variant="caption" tone="muted">
            {tf('foodVersionLine', { version: existing.version })}
          </AppText>
          <AppText variant="titleMedium">
            {`${t('recipePerServing')}: ${formatMeasure(existing.nutrients.kcal, 'kcal')}`}
          </AppText>
          {existing.incomplete && <Banner kind="info" message={t('recipeIncomplete')} />}
        </>
      )}
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      <Field label={t('recipeName')} value={form.name} onChangeText={(name) => set({ name })} />
      <Field
        label={t('recipeServings')}
        value={form.servings}
        inputMode="decimal"
        onChangeText={(servings) => set({ servings })}
      />
      <AppText variant="titleMedium">{t('recipeIngredients')}</AppText>
      {form.ingredients.map((ingredient, index) => (
        <Card key={ingredient.id} tone="high">
          <AppText variant="bodyMedium">{ingredient.name}</AppText>
          <Field
            label={tf('recipeIngredientAmount', {
              name: ingredient.name,
              unit: t(UNIT_COPY[ingredient.unit]),
            })}
            value={ingredient.quantity}
            inputMode="decimal"
            onChangeText={(quantity) => edit(index, { quantity })}
          />
          <AppButton
            label={tf('recipeRemoveIngredient', { name: ingredient.name })}
            variant="outline"
            onPress={() => set({ ingredients: form.ingredients.filter((_, i) => i !== index) })}
          />
        </Card>
      ))}
      <AppButton
        label={t('recipeAddIngredient')}
        variant="secondary"
        icon="add"
        onPress={() => setPicking(true)}
      />
      <Field
        label={t('recipeNotesOptional')}
        value={form.notes}
        onChangeText={(notes) => set({ notes })}
      />
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
      {existing && (
        <AppButton
          label={t(existing.archived ? 'recipeRestore' : 'recipeArchive')}
          variant="outline"
          onPress={() => void archive()}
        />
      )}
      <Sheet
        visible={picking}
        title={t('recipePickTitle')}
        closeLabel={t('close')}
        onDismiss={() => setPicking(false)}
      >
        <Field
          label={t('recipePickSearch')}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
        />
        {matches.length === 0 ? (
          <AppText tone="muted">{t('recipePickNone')}</AppText>
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            {matches.map((subject) =>
              subject.kind === 'food' ? (
                <ListRow
                  key={subject.food.id}
                  title={subject.food.name}
                  trailingText={formatMeasure(subject.food.nutrients.kcal, 'kcal')}
                  onPress={() => add(subject.food)}
                />
              ) : null,
            )}
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
