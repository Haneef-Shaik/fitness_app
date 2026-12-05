import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Field, Header, Screen } from '@/ui';
import { submitFoodOperation, targetDraft, targetSaveOperation } from './food-commands';

const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const;

export function TargetsScreen() {
  const { profile, store, data } = useMember();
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
  async function save() {
    setBusy(true);
    setError('');
    try {
      const today = localDateAt(new Date(), profile.timezone);
      const target = targetDraft(draft.value.id, today, draft.value);
      if (KEYS.every((k) => target[k] === null)) throw new Error(t('nutritionRequired'));
      // A target already starting today is replaced by this save; the server keeps its id and counts a revision.
      const replace = data.targets.some((v) => v.effectiveDate === today);
      await submitFoodOperation(
        store,
        sendOperation,
        targetSaveOperation(profile.id, draft.value.operation, target, { replace }),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('saveFailedDraft'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen>
      <Header title={t('nutritionTargets')} back />
      <AppText tone="muted">{t('targetsBody')}</AppText>
      {KEYS.map((k) => (
        <Field
          key={k}
          label={t(k === 'kcal' ? 'calories' : k)}
          value={draft.value[k]}
          inputMode="decimal"
          onChangeText={(v) => draft.setValue((d) => ({ ...d, [k]: v }))}
        />
      ))}
      {!!error && <AppText tone="error">{error}</AppText>}
      <AppButton
        label={t('save')}
        loading={busy}
        onPress={() => {
          void save();
        }}
      />
    </Screen>
  );
}
