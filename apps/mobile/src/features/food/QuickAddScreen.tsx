import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { instantForDiaryDate } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { formatDate, t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Field, Header, Screen } from '@/ui';
import { alreadyLoggedText } from './already-logged';
import { showDiaryNotice } from './diary-notice';
import { categoryLabel } from './food-categories';
import {
  FieldError,
  failureText,
  mealLogOperation,
  quickMealDraft,
  submitFoodOperation,
} from './food-commands';
import { EnergyWarning, GRAM_KEYS, NutrientFields } from './NutrientFields';
import { useMealDestination } from './useMealDestination';

const CALORIES = ['kcal'] as const;

/**
 * H-13 Quick add: calories first, then a name and the macros for whoever knows them; a blank one stays unknown. The form is a
 * draft kept on this device (it survives a relaunch, offline or not) and never reaches a total; Save needs a connection.
 */
export function QuickAddScreen() {
  const { profile, store, offline } = useMember();
  const { category, date, isToday, finish } = useMealDestination();
  // The ids live in the draft, so a retry after a lost reply sends the same meal and operation: the server replays it. There
  // is one draft a day, whichever meal it was typed for: the meal follows the clock, and what was typed must not vanish.
  const draft = useDraft(`meal:${date}`, {
    category: category as string,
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
    // Another meal is another request: a resend must not be answered with the one that went before.
    const operation =
      draft.value.category === category ? draft.value.operation : Crypto.randomUUID();
    draft.setValue((d) => ({ ...d, category, operation }));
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
        mealLogOperation(profile.id, operation, meal),
      );
      await draft.clear();
      showDiaryNotice({ kind: 'added', ownerId: profile.id, id: meal.id, category, date });
      finish();
    } catch (e) {
      const already = await alreadyLoggedText(e, store, draft.value.id);
      if (already)
        draft.setValue((d) => ({ ...d, id: Crypto.randomUUID(), operation: Crypto.randomUUID() }));
      setError(already ?? failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('foodQuickTitle')} back />
      {!isToday && <AppText tone="muted">{formatDate(date, 'weekdayDayMonth')}</AppText>}
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      <NutrientFields values={draft.value} onChange={change} keys={CALORIES} />
      <Field
        label={t('foodLabelOptional')}
        value={draft.value.label}
        onChangeText={(value) => change('label', value)}
      />
      <View>
        <AppText variant="titleSmall" accessibilityRole="header">
          {t('foodQuickMacros')}
        </AppText>
        <AppText variant="caption" tone="muted">
          {t('quickAddHint')}
        </AppText>
      </View>
      <NutrientFields values={draft.value} onChange={change} keys={GRAM_KEYS} />
      <EnergyWarning values={draft.value} message={t('foodEnergyMismatch')} />
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      <AppButton
        label={tf('foodAddTo', { category: categoryLabel(category) })}
        loading={busy}
        onPress={() => void save()}
      />
    </Screen>
  );
}
