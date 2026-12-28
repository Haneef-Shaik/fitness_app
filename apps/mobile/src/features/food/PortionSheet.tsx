import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { instantForDiaryDate } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { formatMeasure, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Sheet } from '@/ui';
import { ExternalLink } from './barcode/ExternalLink';
import { offPageOf } from './barcode/saved-food';
import { alreadyLoggedText } from './already-logged';
import { showDiaryNotice } from './diary-notice';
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
import { MealChips } from './MealChips';
import type { LastPortion } from './recent-foods';
import { FoodMicronutrients } from './micronutrients/MicronutrientViews';
import { PortionAmount } from './PortionAmount';
import {
  amountOfChoice,
  choicesFor,
  portionWeight,
  previewMicronutrients,
  previewNutrients,
  startFrom,
  UNIT_COPY,
} from './portions';

const TILES = [
  ['kcal', 'calories', 'kcal'],
  ['protein', 'protein', 'g'],
  ['carbs', 'carbs', 'g'],
  ['fat', 'fat', 'g'],
] as const;

export interface PortionSheetProps {
  subject: Subject;
  /** What the member had last time, when the row they opened says so: the sheet opens on it. */
  last?: LastPortion | undefined;
  category: string;
  categories: readonly string[];
  date: string;
  favourite: boolean;
  onDismiss: () => void;
  /** Added, and the diary's confirmation is waiting: leave for a screen that shows it. */
  onAdded: () => void;
  /** Edit the food or recipe itself (only the member's own): meals already logged keep their values. */
  onEdit?: () => void;
  /**
   * A food that is not on the server yet (a scanned product, AP-7): runs on Add, before the meal is logged, and must be
   * safe to repeat. Such a food cannot be a favourite until it exists, so that button is not shown.
   */
  save?: () => Promise<void>;
}

/** What the amount holds, with what a counted portion weighs, so the member sees exactly what will be added. */
function Preview({
  subject,
  choice,
  amount,
}: {
  subject: Subject;
  choice: string;
  amount: string;
}) {
  const { theme } = useTheme();
  const nutrients = previewNutrients(subject, choice, amount);
  const weight = portionWeight(subject, choice, amount);
  // Open Food Facts asks for its credit and a link wherever its values are shown.
  const page = subject.kind === 'food' ? offPageOf(subject.food) : null;
  return (
    <Card tone="high" testID="portion-preview">
      {weight && (
        <AppText variant="label" tone="muted">
          {tf('foodPortionWeight', {
            portion:
              weight.count === 1 ? weight.name : `${formatNumber(weight.count)} × ${weight.name}`,
            weight: `${formatNumber(weight.quantity)} ${t(UNIT_COPY[weight.unit])}`,
          })}
        </AppText>
      )}
      {nutrients ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.lg }}>
          {TILES.map(([key, label, unit]) => (
            <View key={key}>
              <AppText variant="caption" tone="muted">
                {t(label)}
              </AppText>
              <AppText variant="title">{formatMeasure(nutrients[key], unit)}</AppText>
            </View>
          ))}
        </View>
      ) : (
        <AppText tone="muted">{t('foodPreviewUnavailable')}</AppText>
      )}
      {subject.kind === 'recipe' && subject.recipe.incomplete && (
        <AppText variant="caption" tone="muted">
          {t('recipeIncomplete')}
        </AppText>
      )}
      <FoodMicronutrients micronutrients={previewMicronutrients(subject, choice, amount)} />
      {page && <ExternalLink label={t('barcodeFromOff')} about={subjectName(subject)} url={page} />}
    </Card>
  );
}

/** What can be done to the food itself: small and under Add, which is what the sheet is for. */
function FoodActions({
  favourite = false,
  onFavourite,
  recipe = false,
  onEdit,
}: {
  favourite?: boolean;
  onFavourite?: () => void;
  recipe?: boolean;
  onEdit?: () => void;
}) {
  const { theme } = useTheme();
  if (!onFavourite && !onEdit) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        columnGap: theme.spacing.sm,
      }}
    >
      {onFavourite && (
        <Chip
          label={t(favourite ? 'foodFavouriteOn' : 'foodFavouriteOff')}
          icon="star"
          tone="neutral"
          onPress={onFavourite}
        />
      )}
      {onEdit && (
        <Chip
          label={t(recipe ? 'recipeEditTitle' : 'foodEditTitle')}
          icon="edit"
          tone="neutral"
          onPress={onEdit}
        />
      )}
    </View>
  );
}

/** H-05: how much, in which measure, to which meal. The server works out the item's own values on Add. */
export function PortionSheet({
  subject,
  last,
  category,
  categories,
  date,
  favourite,
  onDismiss,
  onAdded,
  onEdit,
  save,
}: PortionSheetProps) {
  const { profile, store, offline } = useMember();
  const id = subjectId(subject);
  const choices = choicesFor(subject);
  const first = choices[0]!;
  const draft = useDraft(`portion:${date}:${id}`, {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    at: new Date().toISOString(),
    ...startFrom(subject, choices, last),
  });
  const [meal, setMeal] = useState(category);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = choices.find((c) => c.key === draft.value.choice) ?? first;
  const preview = previewNutrients(subject, chosen.key, draft.value.amount);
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
              amountOfChoice(subject.food, chosen.key, amount),
            );
      await save?.();
      await submitFoodOperation(
        store,
        sendOperation,
        mealLogOperation(profile.id, draft.value.operation, mealDraft),
      );
      await draft.clear();
      showDiaryNotice({
        kind: 'added',
        ownerId: profile.id,
        id: draft.value.id,
        category: meal,
        date,
      });
      onAdded();
    } catch (e) {
      const already = await alreadyLoggedText(e, store, draft.value.id);
      // From here on another press adds another one.
      if (already) edit({ id: Crypto.randomUUID() });
      setError(already ?? failureText(e));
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
      footer={
        <>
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
          <FoodActions
            {...(save ? {} : { favourite, onFavourite: () => void toggleFavourite() })}
            {...(onEdit ? { recipe: subject.kind === 'recipe', onEdit } : {})}
          />
        </>
      }
    >
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      <PortionAmount
        choices={choices}
        chosen={chosen}
        amount={draft.value.amount}
        onChange={edit}
      />
      <Preview subject={subject} choice={chosen.key} amount={draft.value.amount} />
      <MealChips
        categories={categories}
        value={meal}
        onChange={(name) => {
          setMeal(name);
          // Another meal is another request: a resend must not be answered with the one that went before.
          edit({});
        }}
      />
    </Sheet>
  );
}
