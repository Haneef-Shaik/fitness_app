import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { type Food, type FoodUnit } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Field, Header, Screen, StatePanel } from '@/ui';
import {
  failureText,
  foodArchiveOperation,
  foodDraftFrom,
  foodSaveOperation,
  submitFoodOperation,
  type FoodForm,
} from './food-commands';
import { EnergyWarning, NutrientFields, type NutrientValues } from './NutrientFields';

interface FormState extends NutrientValues {
  operation: string;
  name: string;
  brand: string;
  quantity: string;
  unit: FoodUnit;
  source: string;
  servings: { name: string; quantity: string }[];
}

const UNITS: readonly FoodUnit[] = ['g', 'ml', 'serving'];
const UNIT_COPY = { g: 'unitG', ml: 'foodUnitMl', serving: 'foodUnitServing' } as const;
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);

/** Restores a saved draft field by field; anything that is not the right type falls back to the starting value. */
function parseDraft(raw: unknown, start: FormState): FormState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const servings = Array.isArray(r.servings)
    ? r.servings.map((s) => ({
        name: text((s as Record<string, unknown>)?.name),
        quantity: text((s as Record<string, unknown>)?.quantity),
      }))
    : start.servings;
  const unit = UNITS.includes(r.unit as FoodUnit) ? (r.unit as FoodUnit) : start.unit;
  return {
    operation: text(r.operation, start.operation),
    name: text(r.name, start.name),
    brand: text(r.brand, start.brand),
    quantity: text(r.quantity, start.quantity),
    unit,
    source: text(r.source, start.source),
    kcal: text(r.kcal, start.kcal),
    protein: text(r.protein, start.protein),
    carbs: text(r.carbs, start.carbs),
    fat: text(r.fat, start.fat),
    fibre: text(r.fibre, start.fibre),
    servings,
  };
}

const startFrom = (food: Food | null, operation: string): FormState => ({
  operation,
  name: food?.name ?? '',
  brand: food?.brand ?? '',
  quantity: String(food?.referenceQuantity ?? 100),
  unit: food?.referenceUnit ?? 'g',
  source: food?.source ?? '',
  kcal: String(food?.nutrients.kcal ?? ''),
  protein: String(food?.nutrients.protein ?? ''),
  carbs: String(food?.nutrients.carbs ?? ''),
  fat: String(food?.nutrients.fat ?? ''),
  fibre: String(food?.nutrients.fibre ?? ''),
  servings: (food?.servings ?? []).map((s) => ({ name: s.name, quantity: String(s.quantity) })),
});

/**
 * H-10 Custom food: create a food, or edit one of the member's own. An edit is saved against the version the member
 * saw and the server writes the next one; meals already logged keep the version they used (AC15). The form is a draft
 * on this device; Save needs a connection.
 */
export function CustomFoodScreen() {
  const { data, profile, store, offline } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { id: editId } = useLocalSearchParams<{ id?: string }>();
  const existing = editId ? (data.foods.find((f) => f.id === editId) ?? null) : null;
  if (editId && (!existing || existing.ownerId !== profile.id))
    return (
      <Screen>
        <Header title={t('foodEditTitle')} back />
        <StatePanel kind="unauthorized" title={t('foodErrNotFound')} />
      </Screen>
    );
  return (
    <Form
      existing={existing}
      foodId={existing?.id ?? null}
      offline={offline}
      store={store}
      profileId={profile.id}
      router={router}
      spacing={theme.spacing.md}
    />
  );
}

interface FormProps {
  existing: Food | null;
  foodId: string | null;
  offline: boolean;
  store: ReturnType<typeof useMember>['store'];
  profileId: string;
  router: ReturnType<typeof useRouter>;
  spacing: number;
}

function Form({ existing, foodId, offline, store, profileId, router, spacing }: FormProps) {
  const [newId] = useState(() => Crypto.randomUUID());
  const id = foodId ?? newId;
  const start = startFrom(existing, Crypto.randomUUID());
  const draft = useDraft<FormState>(`food:${id}`, start, (raw) => parseDraft(raw, start));
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const form = draft.value;
  const set = (patch: Partial<FormState>) =>
    draft.setValue((d) => ({ ...d, ...patch, operation: Crypto.randomUUID() }));
  const unit = tf('foodPerHeading', {
    quantity: form.quantity || '…',
    unit: t(UNIT_COPY[form.unit]),
  });

  async function save() {
    setBusy(true);
    setError('');
    try {
      const food = foodDraftFrom(id, form as FoodForm);
      await submitFoodOperation(
        store,
        sendOperation,
        foodSaveOperation(profileId, form.operation, food, existing?.version ?? 0),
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
        foodArchiveOperation(
          profileId,
          Crypto.randomUUID(),
          id,
          existing.version,
          !existing.archived,
        ),
      );
      setNote(t(existing.archived ? 'foodRestoreFood' : 'foodArchiveFood'));
      router.back();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t(existing ? 'foodEditTitle' : 'foodNewTitle')} back />
      {existing && (
        <AppText variant="caption" tone="muted">
          {tf('foodVersionLine', { version: existing.version })}
        </AppText>
      )}
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      <Field label={t('foodName')} value={form.name} onChangeText={(name) => set({ name })} />
      <Field
        label={t('foodBrandOptional')}
        value={form.brand}
        onChangeText={(brand) => set({ brand })}
      />
      <AppText variant="label" tone="muted">
        {t('foodReferenceAmount')}
      </AppText>
      <Field
        label={t('quantity')}
        value={form.quantity}
        inputMode="decimal"
        onChangeText={(quantity) => set({ quantity })}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing }}>
        {UNITS.map((u) => (
          <Chip
            key={u}
            label={t(UNIT_COPY[u])}
            selected={form.unit === u}
            onPress={() => set({ unit: u })}
          />
        ))}
      </View>
      <AppText variant="titleMedium">{unit}</AppText>
      <NutrientFields values={form} onChange={(key, value) => set({ [key]: value })} />
      <EnergyWarning values={form} message={t('foodEnergyMismatch')} />
      <AppText variant="titleMedium">{t('foodServingsHeading')}</AppText>
      {form.servings.map((serving, index) => (
        <Card key={index} tone="high">
          <Field
            label={t('foodServingName')}
            value={serving.name}
            onChangeText={(name) =>
              set({ servings: form.servings.map((s, i) => (i === index ? { ...s, name } : s)) })
            }
          />
          <Field
            label={tf('foodServingAmount', { unit: t(UNIT_COPY[form.unit]) })}
            value={serving.quantity}
            inputMode="decimal"
            onChangeText={(quantity) =>
              set({ servings: form.servings.map((s, i) => (i === index ? { ...s, quantity } : s)) })
            }
          />
          <AppButton
            label={tf('foodRemoveServing', { name: serving.name || String(index + 1) })}
            variant="outline"
            onPress={() => set({ servings: form.servings.filter((_, i) => i !== index) })}
          />
        </Card>
      ))}
      <AppButton
        label={t('foodAddServing')}
        variant="secondary"
        icon="add"
        onPress={() => set({ servings: [...form.servings, { name: '', quantity: '' }] })}
      />
      <Field
        label={t('foodSourceOptional')}
        value={form.source}
        onChangeText={(source) => set({ source })}
      />
      {!!note && <Banner kind="success" message={note} />}
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
      {existing && (
        <AppButton
          label={t(existing.archived ? 'foodRestoreFood' : 'foodArchiveFood')}
          variant="outline"
          onPress={() => void archive()}
        />
      )}
    </Screen>
  );
}
