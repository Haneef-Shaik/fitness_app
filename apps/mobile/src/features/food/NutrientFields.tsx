import { NUTRIENT_KEYS, energyMismatch, type NutrientKey } from '@fitlog/domain';
import { t, labelWithUnit, type CopyKey } from '@/lib/i18n';
import { AppText, Field } from '@/ui';
import { parseNumber } from './food-commands';

export type NutrientValues = Record<NutrientKey, string>;
const LABELS: Record<NutrientKey, CopyKey> = {
  kcal: 'calories',
  protein: 'protein',
  carbs: 'carbs',
  fat: 'fat',
  fibre: 'fibre',
};

/** The five nutrient fields as one block: calories, then the macros and fibre in grams. A blank field is unknown. */
export function NutrientFields({
  values,
  onChange,
}: {
  values: NutrientValues;
  onChange: (key: NutrientKey, value: string) => void;
}) {
  return (
    <>
      {NUTRIENT_KEYS.map((key) => (
        <Field
          key={key}
          label={key === 'kcal' ? t(LABELS[key]) : labelWithUnit(t(LABELS[key]), 'g')}
          value={values[key]}
          inputMode="decimal"
          onChangeText={(value) => onChange(key, value)}
        />
      ))}
    </>
  );
}

/** True when the typed calories and macros disagree. A field that is not a number is ignored: it never blocks typing. */
export function valuesDisagree(values: NutrientValues): boolean {
  try {
    const read = Object.fromEntries(NUTRIENT_KEYS.map((key) => [key, parseNumber(values[key])])) as Record<
      NutrientKey,
      number | null
    >;
    return energyMismatch(read);
  } catch {
    return false;
  }
}

/** The inline warning for a calories and macros mismatch: it warns, and the stated calories are kept. */
export function EnergyWarning({ values, message }: { values: NutrientValues; message: string }) {
  return valuesDisagree(values) ? (
    <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
      {message}
    </AppText>
  ) : null;
}
