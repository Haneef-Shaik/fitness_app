import { View } from 'react-native';
import { NUTRIENT_KEYS, energyMismatch, type NutrientKey } from '@fitlog/domain';
import { t, labelWithUnit, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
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

/** Everything but the calories: the part of a form a member may well not know. */
export const GRAM_KEYS = NUTRIENT_KEYS.filter((key) => key !== 'kcal');

/** The nutrient fields as one block: calories across, then the ones in grams two to a row. A blank field is unknown. */
export function NutrientFields({
  values,
  onChange,
  keys = NUTRIENT_KEYS,
}: {
  values: NutrientValues;
  /** Only these fields, for a form that groups them. */
  keys?: readonly NutrientKey[];
  onChange: (key: NutrientKey, value: string) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
      {keys.map((key) => (
        <View
          key={key}
          style={{
            flexGrow: 1,
            flexBasis: key === 'kcal' ? '100%' : '45%',
            minWidth: theme.dimensions.summaryMinWidth,
          }}
        >
          <Field
            label={key === 'kcal' ? t(LABELS[key]) : labelWithUnit(t(LABELS[key]), 'g')}
            value={values[key]}
            inputMode="decimal"
            onChangeText={(value) => onChange(key, value)}
          />
        </View>
      ))}
    </View>
  );
}

/** True when the typed calories and macros disagree. A field that is not a number is ignored: it never blocks typing. */
export function valuesDisagree(values: NutrientValues): boolean {
  try {
    const read = Object.fromEntries(
      NUTRIENT_KEYS.map((key) => [key, parseNumber(values[key])]),
    ) as Record<NutrientKey, number | null>;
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
