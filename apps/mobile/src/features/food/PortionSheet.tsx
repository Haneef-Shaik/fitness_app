import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import {
  instantForDiaryDate,
  scaleNutrients,
  scaleMicronutrients,
  type Food,
  type Micronutrients,
  scalePortion,
  type FoodAmount,
  type Nutrients,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { formatMeasure, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Field, Sheet } from '@/ui';
import { categoryLabel } from './food-categories';
import {
  FieldError,
  failureText,
  favouriteOperation,
  foodAmountMealDraft,
  mealLogOperation,
  parseNumber,
  recipeMealDraft,
  submitFoodOperation,
} from './food-commands';
import { subjectId, subjectName, type Subject } from './food-search';
import { FoodMicronutrients } from './micronutrients/MicronutrientViews';

interface Choice {
  key: string;
  label: string;
  /** What the amount field holds when this measure is chosen. */
  start: string;
}

const UNIT_COPY: Record<'g' | 'ml' | 'serving', CopyKey> = {
  g: 'unitG',
  ml: 'foodUnitMl',
  serving: 'foodUnitServing',
};

/** The measures a food or recipe can be logged in: its reference unit, and the household portions given in that unit. */
export function choicesFor(subject: Subject): Choice[] {
  if (subject.kind === 'recipe') {
    const { cookedYield } = subject.recipe;
    return [
      { key: 'serving', label: t('foodUnitServings'), start: '1' },
      ...(cookedYield
        ? [
            {
              key: cookedYield.unit,
              label: t(UNIT_COPY[cookedYield.unit]),
              start: String(cookedYield.quantity),
            },
          ]
        : []),
    ];
  }
  const { food } = subject;
  return [
    {
      key: 'reference',
      label: t(UNIT_COPY[food.referenceUnit]),
      start: String(food.referenceQuantity),
    },
    ...food.servings
      .filter((s) => s.unit === food.referenceUnit)
      .map((s) => ({ key: `portion:${s.name}`, label: s.name, start: '1' })),
  ];
}

/** The values for an amount, or null when the amount cannot be read: the preview never guesses. */
export function previewNutrients(
  subject: Subject,
  choice: string,
  amount: string,
): Nutrients | null {
  try {
    const n = parseNumber(amount);
    if (n === null || n <= 0) return null;
    if (subject.kind === 'recipe') {
      const { recipe } = subject;
      const servings =
        choice === 'serving' || !recipe.cookedYield
          ? n
          : (n / recipe.cookedYield.quantity) * recipe.yieldServings;
      return scaleNutrients(recipe.nutrients, servings);
    }
    return scalePortion(subject.food, amountOfChoice(subject.food, choice, n)).nutrients;
  } catch {
    return null;
  }
}

const amountOfChoice = (food: Food, choice: string, count: number): FoodAmount =>
  choice.startsWith('portion:')
    ? { kind: 'portion', name: choice.slice('portion:'.length), count }
    : { kind: 'reference', quantity: count, unit: food.referenceUnit };

/** What the chosen amount of a food states beyond the macros. A recipe's are worked out by the server on Add. */
function previewMicronutrients(
  subject: Subject,
  choice: string,
  amount: string,
): Micronutrients | undefined {
  if (subject.kind === 'recipe' || !subject.food.micronutrients) return undefined;
  try {
    const n = parseNumber(amount);
    if (n === null || n <= 0) return undefined;
    const { ratio } = scalePortion(subject.food, amountOfChoice(subject.food, choice, n));
    return scaleMicronutrients(subject.food.micronutrients, ratio);
  } catch {
    return undefined;
  }
}

const TILES = [
  ['kcal', 'calories', 'kcal'],
  ['protein', 'protein', 'g'],
  ['carbs', 'carbs', 'g'],
  ['fat', 'fat', 'g'],
] as const;

export interface PortionSheetProps {
  subject: Subject;
  category: string;
  categories: readonly string[];
  date: string;
  favourite: boolean;
  onDismiss: () => void;
  onAdded: () => void;
  /** Edit the food itself (only the member's own foods): a new version, past meals unchanged. */
  onEdit?: () => void;
  /**
   * A food that is not on the server yet (a scanned product, AP-7): runs on Add, before the meal is logged, and must be
   * safe to repeat. Such a food cannot be a favourite until it exists, so that button is not shown.
   */
  save?: () => Promise<void>;
  /** A line under the preview saying where the values came from. */
  attribution?: string;
}

/** H-05: how much, in which measure, to which meal. The values are a preview; the server prices the item on Add. */
export function PortionSheet({
  subject,
  category,
  categories,
  date,
  favourite,
  onDismiss,
  onAdded,
  onEdit,
  save,
  attribution,
}: PortionSheetProps) {
  const { profile, store, offline } = useMember();
  const { theme } = useTheme();
  const id = subjectId(subject);
  const choices = choicesFor(subject);
  const first = choices[0]!;
  const draft = useDraft(`portion:${date}:${id}`, {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    at: new Date().toISOString(),
    choice: first.key,
    amount: first.start,
  });
  const [meal, setMeal] = useState(category);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = choices.find((c) => c.key === draft.value.choice) ?? first;
  const preview = previewNutrients(subject, chosen.key, draft.value.amount);
  const micros = previewMicronutrients(subject, chosen.key, draft.value.amount);
  const edit = (patch: Partial<typeof draft.value>) =>
    draft.setValue((d) => ({ ...d, ...patch, operation: Crypto.randomUUID() }));

  async function add() {
    setBusy(true);
    setError('');
    try {
      const when = {
        id: draft.value.id,
        category: meal,
        consumedAt: instantForDiaryDate(date, profile.timezone, draft.value.at),
        localDate: date,
        timezone: profile.timezone,
      };
      const amount = parseNumber(draft.value.amount);
      if (amount === null) throw new FieldError(t('enterQuantity'));
      const mealDraft =
        subject.kind === 'recipe'
          ? recipeMealDraft(
              when,
              subject.recipe,
              draft.value.amount,
              chosen.key === 'serving' ? 'serving' : (chosen.key as 'g' | 'ml'),
            )
          : foodAmountMealDraft(
              when,
              subject.food,
              chosen.key.startsWith('portion:')
                ? { kind: 'portion', name: chosen.key.slice('portion:'.length), count: amount }
                : { kind: 'reference', quantity: amount, unit: subject.food.referenceUnit },
            );
      await save?.();
      await submitFoodOperation(
        store,
        sendOperation,
        mealLogOperation(profile.id, draft.value.operation, mealDraft),
      );
      await draft.clear();
      onAdded();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavourite() {
    setError('');
    try {
      await submitFoodOperation(
        store,
        sendOperation,
        favouriteOperation(profile.id, Crypto.randomUUID(), subject.kind, id, !favourite),
      );
    } catch (e) {
      setError(failureText(e));
    }
  }

  return (
    <Sheet
      visible
      title={subjectName(subject)}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      testID="portion-sheet"
    >
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {choices.map((c) => (
          <Chip
            key={c.key}
            label={c.label}
            selected={c.key === chosen.key}
            onPress={() => edit({ choice: c.key, amount: c.start })}
          />
        ))}
      </View>
      <Field
        label={t('quantity')}
        value={draft.value.amount}
        inputMode="decimal"
        onChangeText={(amount) => edit({ amount })}
      />
      <Card tone="high" testID="portion-preview">
        {preview ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.lg }}>
            {TILES.map(([key, label, unit]) => (
              <View key={key}>
                <AppText variant="caption" tone="muted">
                  {t(label)}
                </AppText>
                <AppText variant="title">{formatMeasure(preview[key], unit)}</AppText>
              </View>
            ))}
          </View>
        ) : (
          <AppText tone="muted">{t('foodPreviewUnavailable')}</AppText>
        )}
        <FoodMicronutrients micronutrients={micros} />
        <AppText variant="caption" tone="muted">
          {t('foodServerCalc')}
        </AppText>
        {!!attribution && (
          <AppText variant="caption" tone="muted">
            {attribution}
          </AppText>
        )}
      </Card>
      <AppText variant="label" tone="muted">
        {t('foodChooseCategory')}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {categories.map((name) => (
          <Chip
            key={name}
            label={categoryLabel(name)}
            selected={name === meal}
            onPress={() => setMeal(name)}
          />
        ))}
      </View>
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      <AppButton
        label={tf('foodAddTo', { category: categoryLabel(meal) })}
        loading={busy}
        disabled={preview === null}
        onPress={() => void add()}
      />
      {!save && (
        <AppButton
          label={t(favourite ? 'foodFavouriteOn' : 'foodFavouriteOff')}
          variant="outline"
          onPress={() => void toggleFavourite()}
        />
      )}
      {onEdit && <AppButton label={t('foodEditTitle')} variant="outline" onPress={onEdit} />}
    </Sheet>
  );
}
