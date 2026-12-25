import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import {
  localDateAt,
  NUTRIENT_KEYS,
  targetInEffect,
  type NutrientKey,
  type DiaryTarget,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { formatDate, t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Header, Screen, StatePanel } from '@/ui';
import {
  FieldError,
  failureOf,
  failureText,
  needsReplaceConfirmation,
  submitFoodOperation,
  targetDraft,
  targetSaveOperation,
} from './food-commands';
import { NutrientFields, EnergyWarning, type NutrientValues } from './NutrientFields';

/** A value filled in from the targets is not kept on the phone until the member changes it, so it never goes stale. */
const FROM_TARGET = { fromServer: NUTRIENT_KEYS };

interface FormState extends NutrientValues {
  id: string;
  operation: string;
}

const startFrom = (current: DiaryTarget | null): FormState => ({
  id: Crypto.randomUUID(),
  operation: Crypto.randomUUID(),
  ...(Object.fromEntries(
    NUTRIENT_KEYS.map((key) => [key, String(current?.[key] ?? '')]),
  ) as NutrientValues),
});

/**
 * An unsaved draft over the targets in effect. A draft with every value blank is one an earlier version of this screen saved
 * by itself on opening: it is not something the member typed, so it does not hide their targets.
 */
export function readTargetDraft(raw: unknown, start: FormState): FormState {
  const held = raw as Record<string, unknown>;
  if (NUTRIENT_KEYS.every((key) => held[key] === '')) return start;
  return Object.fromEntries(
    Object.entries(start).map(([field, value]) => [
      field,
      typeof held[field] === 'string' ? held[field] : value,
    ]),
  ) as unknown as FormState;
}

/**
 * H-15 Targets: daily calorie and macro targets from today, starting from the ones in effect. A blank field is no target for
 * that nutrient. The suggested estimate and the training-day variant are not built (the domain estimator exists; no screen).
 */
export function TargetsScreen() {
  const { profile, data, offline, syncing, lastLoadedAt } = useMember();
  // Each save starts the form afresh from the targets just saved.
  const [saves, setSaves] = useState(0);
  const [saved, setSaved] = useState(false);
  const today = localDateAt(new Date(), profile.timezone);
  const current = targetInEffect(data.targets, today);
  const loading = !current && syncing && lastLoadedAt === null;
  return (
    <Screen>
      <Header title={t('nutritionTargets')} back />
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      {loading ? (
        <StatePanel kind="loading" title={t('loading')} />
      ) : (
        <TargetsForm
          key={saves}
          current={current}
          today={today}
          saved={saved}
          onEdit={() => setSaved(false)}
          onSaved={() => {
            setSaves((n) => n + 1);
            setSaved(true);
          }}
        />
      )}
    </Screen>
  );
}

function TargetsForm({
  current,
  today,
  saved,
  onEdit,
  onSaved,
}: {
  readonly current: DiaryTarget | null;
  readonly today: string;
  /** Just saved and not changed since. */
  readonly saved: boolean;
  readonly onEdit: () => void;
  readonly onSaved: () => void;
}) {
  const { profile, store } = useMember();
  const router = useRouter();
  const [start] = useState(() => startFrom(current));
  const draft = useDraft<FormState>(
    'nutrition-targets',
    start,
    (raw) => readTargetDraft(raw, start),
    FROM_TARGET,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Set once the server has said targets this phone did not know of start today: the next Save confirms replacing them.
  const [confirmed, setConfirmed] = useState(false);
  // Known when the form was filled in, the screen says so beside the button, and Save is the confirmation. Targets that
  // arrive from another device while it is open are not in its fields, so those are confirmed first.
  const [setToday] = useState(current?.effectiveDate === today);

  function change(key: NutrientKey, value: string) {
    setConfirmed(false);
    onEdit();
    draft.setValue((d) => ({ ...d, [key]: value, operation: Crypto.randomUUID() }));
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const target = targetDraft(draft.value.id, today, draft.value);
      if (NUTRIENT_KEYS.every((key) => target[key] === null))
        throw new FieldError(t('nutritionRequired'));
      await submitFoodOperation(
        store,
        sendOperation,
        targetSaveOperation(profile.id, draft.value.operation, target, {
          replace: setToday || confirmed,
        }),
      );
      await draft.clear();
      onSaved();
    } catch (e) {
      if (needsReplaceConfirmation(failureOf(e))) setConfirmed(true);
      setError(failureText(e));
      setBusy(false);
    }
  }

  return (
    <>
      <AppText tone="muted">{t('targetsBody')}</AppText>
      {current && !setToday && (
        <AppText variant="titleSmall">
          {tf('foodTargetsCurrent', { date: formatDate(current.effectiveDate, 'medium') })}
        </AppText>
      )}
      <NutrientFields values={draft.value} onChange={change} />
      <EnergyWarning values={draft.value} message={t('foodEnergyMismatch')} />
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      {saved ? (
        <>
          <Banner kind="success" message={t('foodTargetsSaved')} />
          <AppButton
            label={t('done')}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/food'))}
          />
        </>
      ) : (
        <>
          {setToday && <AppText tone="muted">{t('foodTargetsReplaces')}</AppText>}
          <AppButton label={t('foodTargetsSave')} loading={busy} onPress={() => void save()} />
        </>
      )}
    </>
  );
}
