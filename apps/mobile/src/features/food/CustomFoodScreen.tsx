import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { MICRONUTRIENT_KEYS, type Food, type FoodUnit } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Field, Header, Screen, StatePanel } from '@/ui';
import {
  failureText,
  foodDraftFrom,
  foodSaveOperation,
  submitFoodOperation,
  type FoodForm,
} from './food-commands';
import { FoodManage } from '@/features/manage/FoodManage';
import { readBarcode } from './barcode/barcode';
import { cleanText } from './barcode/clean-text';
import { labelSource, withoutBarcode } from './barcode/saved-food';
import { MicronutrientFields } from './micronutrients/MicronutrientFields';
import {
  micronutrientFields,
  micronutrientsFromForm,
  referenceChanged,
  type MicronutrientTexts,
} from './micronutrients/form';
import { EnergyWarning, NutrientFields, type NutrientValues } from './NutrientFields';

interface FormState extends NutrientValues {
  operation: string;
  name: string;
  brand: string;
  quantity: string;
  unit: FoodUnit;
  source: string;
  servings: { name: string; quantity: string }[];
  micros: MicronutrientTexts;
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
    // A draft saved before AP-12 has no `micros`: nothing was typed, so every field stands as the food stored it.
    micros: Object.fromEntries(
      MICRONUTRIENT_KEYS.flatMap((key) => {
        const value = (r.micros as Record<string, unknown> | undefined)?.[key];
        return typeof value === 'string' ? [[key, value]] : [];
      }),
    ),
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
  micros: {},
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
  const {
    id: editId,
    copyOf,
    barcode,
    name,
  } = useLocalSearchParams<{ id?: string; copyOf?: string; barcode?: string; name?: string }>();
  const existing = editId ? (data.foods.find((f) => f.id === editId) ?? null) : null;
  // A copy starts from one of the member's own foods as a new food with its own id (AP-1).
  const source = !editId && copyOf ? (data.foods.find((f) => f.id === copyOf) ?? null) : null;
  if (
    (editId && (!existing || existing.ownerId !== profile.id)) ||
    (copyOf && !editId && source?.ownerId !== profile.id)
  )
    return (
      <Screen>
        <Header title={t('foodEditTitle')} back />
        <StatePanel kind="unauthorized" title={t('foodErrNotFound')} />
      </Screen>
    );
  return (
    <Form
      existing={existing}
      source={source}
      fromPack={existing || source ? null : packStart(barcode, name)}
      foodId={existing?.id ?? null}
      offline={offline}
      store={store}
      profileId={profile.id}
      router={router}
      spacing={theme.spacing.md}
    />
  );
}

/**
 * A new food for a barcode the database could not supply (AP-7): the name it did have, and the source line that lets the
 * next scan find the food. The parameters can come from a link, which may repeat one or carry anything, so only a real
 * barcode is kept and the name is cleaned like any outside text.
 */
function packStart(barcode: unknown, name: unknown) {
  const known = cleanText(name, 100);
  // Read an 8-digit number as the EAN-8 it was accepted as, not as a UPC-E.
  const real =
    typeof barcode === 'string' &&
    readBarcode(barcode, barcode.length === 8 ? 'ean8' : '')?.code === barcode;
  return { ...(known ? { name: known } : {}), ...(real ? { source: labelSource(barcode) } : {}) };
}

interface FormProps {
  existing: Food | null;
  source: Food | null;
  /** Starting values for a food typed in from a scanned pack. */
  fromPack: { name?: string; source?: string } | null;
  foodId: string | null;
  offline: boolean;
  store: ReturnType<typeof useMember>['store'];
  profileId: string;
  router: ReturnType<typeof useRouter>;
  spacing: number;
}

function Form({
  existing,
  source,
  fromPack,
  foodId,
  offline,
  store,
  profileId,
  router,
  spacing,
}: FormProps) {
  const [newId] = useState(() => Crypto.randomUUID());
  const id = foodId ?? newId;
  const start = {
    ...startFrom(
      existing ??
        (source
          ? {
              ...source,
              name: tf('manageCopyName', { name: source.name }),
              source: withoutBarcode(source.source),
            }
          : null),
      Crypto.randomUUID(),
    ),
    ...fromPack,
  };
  const draft = useDraft<FormState>(`food:${id}`, start, (raw) => parseDraft(raw, start));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = draft.value;
  // What the form starts from, and whether its reference amount still is that food's.
  const stored = existing ?? source;
  const otherAmount = referenceChanged(stored, form.quantity, form.unit);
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
      const food = foodDraftFrom(id, {
        ...form,
        micronutrients: micronutrientsFromForm(form.micros, stored?.micronutrients, otherAmount),
      } as FoodForm);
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
      <MicronutrientFields
        values={micronutrientFields(form.micros, stored?.micronutrients, otherAmount)}
        otherAmount={otherAmount && Object.keys(stored?.micronutrients ?? {}).length > 0}
        onChange={(key, value) => set({ micros: { ...form.micros, [key]: value } })}
      />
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
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
      {existing && <FoodManage food={existing} />}
    </Screen>
  );
}
