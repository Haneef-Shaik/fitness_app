import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { localDateAt, targetInEffect } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { formatMeasure, formatDate, t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Header, Screen } from '@/ui';
import {
  FieldError,
  failureOf,
  failureText,
  needsReplaceConfirmation,
  submitFoodOperation,
  targetDraft,
  targetSaveOperation,
} from './food-commands';
import { NutrientFields, EnergyWarning } from './NutrientFields';

const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const;

/**
 * H-15 Targets: manual calorie and macro targets from today. A blank field is no target for that nutrient. A target
 * already starting today is replaced only on the Save after the server's conflict message (the member's confirmation).
 * The suggested estimate and the training-day variant are not built (the domain estimator exists; no screen yet).
 */
export function TargetsScreen() {
  const { profile, store, data, offline } = useMember();
  const router = useRouter();
  const draft = useDraft('nutrition-targets', {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    kcal: '',
    protein: '',
    carbs: '',
    fat: '',
    fibre: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Set once the server has said a target already starts today: the next Save is the member's confirmation to replace it.
  const [replace, setReplace] = useState(false);
  const today = localDateAt(new Date(), profile.timezone);
  const current = targetInEffect(data.targets, today);

  async function save() {
    setBusy(true);
    setError('');
    try {
      const target = targetDraft(draft.value.id, today, draft.value);
      if (KEYS.every((k) => target[k] === null)) throw new FieldError(t('nutritionRequired'));
      await submitFoodOperation(
        store,
        sendOperation,
        targetSaveOperation(profile.id, draft.value.operation, target, { replace }),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      if (needsReplaceConfirmation(failureOf(e))) setReplace(true);
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('nutritionTargets')} back />
      <AppText tone="muted">{t('targetsBody')}</AppText>
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      {current && (
        <Card tone="high">
          <AppText variant="label" tone="muted">
            {tf('foodTargetsCurrent', { date: formatDate(current.effectiveDate, 'medium') })}
          </AppText>
          <AppText>
            {[
              formatMeasure(current.kcal, 'kcal'),
              `${t('protein')} ${formatMeasure(current.protein, 'g')}`,
              `${t('carbs')} ${formatMeasure(current.carbs, 'g')}`,
              `${t('fat')} ${formatMeasure(current.fat, 'g')}`,
            ].join(' · ')}
          </AppText>
        </Card>
      )}
      <NutrientFields
        values={draft.value}
        onChange={(key, value) => {
          setReplace(false);
          draft.setValue((d) => ({ ...d, [key]: value, operation: Crypto.randomUUID() }));
        }}
      />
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
