import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { t, tf } from '@/lib/i18n';
import type { LoggedMeal } from '@/data/logged-portion';
import { AppButton, AppText, Field, Sheet } from '@/ui';
import { showDiaryNotice } from './diary-notice';
import { readCategories } from './food-categories';
import {
  FieldError,
  failureText,
  foodAmountMealDraft,
  mealEditOperation,
  parseNumber,
  quickMealDraft,
  submitFoodOperation,
} from './food-commands';
import { MealChips } from './MealChips';
import { NutrientFields, type NutrientValues } from './NutrientFields';
import { UNIT_COPY } from './portions';

export type ItemKind = 'quick' | 'food' | 'recipe';
export const itemKind = (item: LoggedMeal): ItemKind =>
  item.source.startsWith('recipe:') ? 'recipe' : item.foodId ? 'food' : 'quick';

const show = (value: number | null) => (value === null ? '' : String(value));

/**
 * Edits one logged item against the revision the member saw. A quick item changes its label and values; a food item
 * changes its quantity (the server recomputes from the version it used); both can move to another meal. A recipe item is
 * deleted and logged again.
 */
export function MealItemSheet({ item, onDismiss }: { item: LoggedMeal; onDismiss: () => void }) {
  const { profile, store, drafts } = useMember();
  const kind = itemKind(item);
  const [values, setValues] = useState<NutrientValues>({
    kcal: show(item.nutrients.kcal),
    protein: show(item.nutrients.protein),
    carbs: show(item.nutrients.carbs),
    fat: show(item.nutrients.fat),
    fibre: show(item.nutrients.fibre),
  });
  const [label, setLabel] = useState(item.label);
  const [meal, setMeal] = useState(item.category);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [operation, setOperation] = useState(() => Crypto.randomUUID());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const touch = () => setOperation(Crypto.randomUUID());

  async function save() {
    setBusy(true);
    setError('');
    try {
      const when = {
        id: item.id,
        category: meal,
        consumedAt: item.consumedAt,
        localDate: item.localDate,
        timezone: item.timezone,
      };
      let draft;
      if (kind === 'food') {
        const amount = parseNumber(quantity);
        if (amount === null) throw new FieldError(t('enterQuantity'));
        // foodVersion null keeps the version the item already used; the unit is the food's own reference unit. An amount
        // left alone stays the portion it was logged by, so moving "2 × katori" to another meal keeps it.
        draft = foodAmountMealDraft(
          when,
          { id: item.foodId!, version: null },
          item.portion && amount === item.quantity
            ? { kind: 'portion', name: item.portion.name, count: item.portion.count }
            : { kind: 'reference', quantity: amount, unit: item.unit as 'g' | 'ml' | 'serving' },
        );
      } else {
        draft = quickMealDraft(when, label.trim() || item.label, values);
        if (Object.values(draft.nutrients).every((v) => v === null))
          throw new FieldError(t('nutritionRequired'));
      }
      await submitFoodOperation(
        store,
        sendOperation,
        mealEditOperation(profile.id, operation, draft, item.revision),
      );
      if (meal !== item.category)
        showDiaryNotice({
          kind: 'moved',
          ownerId: profile.id,
          category: meal,
          date: item.localDate,
        });
      onDismiss();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      visible
      title={tf('foodEditItemTitle', { name: item.label })}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      testID="meal-item-sheet"
    >
      {kind === 'food' ? (
        <Field
          label={tf('foodAmountIn', { unit: t(UNIT_COPY[item.unit as keyof typeof UNIT_COPY]) })}
          value={quantity}
          inputMode="decimal"
          onChangeText={(v) => {
            touch();
            setQuantity(v);
          }}
        />
      ) : (
        <>
          <Field
            label={t('foodLabelOptional')}
            value={label}
            onChangeText={(v) => {
              touch();
              setLabel(v);
            }}
          />
          <NutrientFields
            values={values}
            onChange={(key, v) => {
              touch();
              setValues((current) => ({ ...current, [key]: v }));
            }}
          />
        </>
      )}
      <MealChips
        categories={readCategories(drafts)}
        value={meal}
        onChange={(name) => {
          touch();
          setMeal(name);
        }}
      />
      {!!error && (
        <AppText tone="error" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
    </Sheet>
  );
}
