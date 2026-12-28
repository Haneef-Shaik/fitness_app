import type { FoodUnit } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Card, Field } from '@/ui';
import { MicronutrientFields } from './micronutrients/MicronutrientFields';
import { UNIT_COPY } from './portions';

export interface MoreFoodValues {
  readonly brand: string;
  readonly source: string;
  readonly unit: FoodUnit;
  readonly servings: readonly { readonly name: string; readonly quantity: string }[];
}

/** The parts of a food most people leave out: its brand, its vitamins, its servings and where the numbers are from. */
export function MoreFoodFields({
  values,
  micros,
  onChange,
}: {
  readonly values: MoreFoodValues;
  readonly micros: Parameters<typeof MicronutrientFields>[0];
  readonly onChange: (patch: {
    brand?: string;
    source?: string;
    servings?: { name: string; quantity: string }[];
  }) => void;
}) {
  const { servings, unit } = values;
  const setServing = (index: number, patch: { name?: string; quantity?: string }) =>
    onChange({ servings: servings.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  return (
    <>
      <Field
        label={t('foodBrandOptional')}
        value={values.brand}
        onChangeText={(brand) => onChange({ brand })}
      />
      <MicronutrientFields {...micros} />
      <AppText variant="titleMedium">{t('foodServingsHeading')}</AppText>
      {servings.map((serving, index) => (
        <Card key={index} tone="high">
          <Field
            label={t('foodServingName')}
            value={serving.name}
            onChangeText={(name) => setServing(index, { name })}
          />
          <Field
            label={tf('foodServingAmount', { unit: t(UNIT_COPY[unit]) })}
            value={serving.quantity}
            inputMode="decimal"
            onChangeText={(quantity) => setServing(index, { quantity })}
          />
          <AppButton
            label={tf('foodRemoveServing', { name: serving.name || String(index + 1) })}
            variant="outline"
            onPress={() => onChange({ servings: servings.filter((_, i) => i !== index) })}
          />
        </Card>
      ))}
      <AppButton
        label={t('foodAddServing')}
        variant="secondary"
        icon="add"
        onPress={() => onChange({ servings: [...servings, { name: '', quantity: '' }] })}
      />
      <Field
        label={t('foodSourceOptional')}
        value={values.source}
        onChangeText={(source) => onChange({ source })}
      />
    </>
  );
}
