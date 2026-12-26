import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { Chip, Field } from '@/ui';
import { IconButton } from './IconButton';
import { stepAmount, type PortionChoice } from './portions';

/** The measures shown before "More sizes": some foods list a dozen, and the sensible ones come first. */
const FIRST_SIZES = 4;

/** How much: the measure as chips, and the number with − and + beside it. */
export function PortionAmount({
  choices,
  chosen,
  amount,
  onChange,
}: {
  readonly choices: readonly PortionChoice[];
  readonly chosen: PortionChoice;
  readonly amount: string;
  readonly onChange: (next: { choice?: string; amount: string }) => void;
}) {
  const { theme } = useTheme();
  const [all, setAll] = useState(false);
  // One hidden size is not worth a tap, and the chosen one is never hidden.
  const collapsed = !all && choices.length > FIRST_SIZES + 1;
  const shown = collapsed
    ? choices.filter((choice, index) => index < FIRST_SIZES || choice.key === chosen.key)
    : choices;
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.sm }}>
        <IconButton
          icon="remove"
          label={t('foodAmountLess')}
          onPress={() => onChange({ amount: stepAmount(chosen, amount, -1) })}
        />
        <View style={{ flex: 1 }}>
          <Field
            label={t('quantity')}
            value={amount}
            inputMode="decimal"
            selectTextOnFocus
            onChangeText={(next) => onChange({ amount: next })}
          />
        </View>
        <IconButton
          icon="add"
          label={t('foodAmountMore')}
          onPress={() => onChange({ amount: stepAmount(chosen, amount, 1) })}
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.spacing.sm }}>
        {shown.map((choice) => (
          <Chip
            key={choice.key}
            label={choice.label}
            selected={choice.key === chosen.key}
            onPress={() => onChange({ choice: choice.key, amount: choice.start })}
          />
        ))}
        {collapsed && (
          <Chip
            label={t('foodMoreSizes')}
            icon="expand_more"
            tone="neutral"
            onPress={() => setAll(true)}
          />
        )}
      </View>
    </>
  );
}
