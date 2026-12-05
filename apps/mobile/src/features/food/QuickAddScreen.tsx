import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { instantForDiaryDate, localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Field, Header, Screen } from '@/ui';
import { categoryLabel } from './food-categories';
import {
  FieldError,
  failureText,
  mealLogOperation,
  quickMealDraft,
  submitFoodOperation,
} from './food-commands';
import { EnergyWarning, NutrientFields } from './NutrientFields';

/**
 * H-13 Quick add: a label and calories and/or macros, tagged an estimate; a blank macro stays unknown. The form is a
 * draft kept on this device (it survives a relaunch, offline or not) and never reaches a total; Save needs a connection.
 */
export function QuickAddScreen() {
  const { profile, store, offline } = useMember();
  const router = useRouter();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{ category?: string; date?: string }>();
  // The ids live in the draft, so a retry after a lost reply sends the same meal and operation: the server replays it.
  const draft = useDraft(`meal:${date}:${category}`, {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    at: new Date().toISOString(),
    label: '',
    kcal: '',
    protein: '',
    carbs: '',
    fat: '',
    fibre: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (field: keyof typeof draft.value, value: string) =>
    draft.setValue((d) => ({ ...d, [field]: value, operation: Crypto.randomUUID() }));

  async function save() {
    setBusy(true);
    setError('');
    try {
      const meal = quickMealDraft(
        {
          id: draft.value.id,
          category,
          consumedAt: instantForDiaryDate(date, profile.timezone, draft.value.at),
          localDate: date,
          timezone: profile.timezone,
        },
        draft.value.label.trim() || t('foodQuickDefaultLabel'),
        draft.value,
      );
      if (Object.values(meal.nutrients).every((v) => v === null))
        throw new FieldError(t('nutritionRequired'));
      await submitFoodOperation(
        store,
        sendOperation,
        mealLogOperation(profile.id, draft.value.operation, meal),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('foodQuickTitle')} back />
      <AppText tone="muted">{tf('foodAddTo', { category: categoryLabel(category) })}</AppText>
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      <NutrientFields values={draft.value} onChange={change} />
      <Field
        label={t('foodLabelOptional')}
        value={draft.value.label}
        onChangeText={(value) => change('label', value)}
      />
      <AppText variant="caption" tone="muted">
        {t('quickAddHint')}
      </AppText>
      <EnergyWarning values={draft.value} message={t('foodEnergyMismatch')} />
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
