import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Field } from '@/ui';
import { RANGE_KEYS, rangeDates, type RangeKey } from './body-model';

const RANGE_LABEL = {
  '7': 'range7',
  '30': 'range30',
  '90': 'range90',
  custom: 'rangeCustom',
} as const;

export const rangeFromParam = (value: string | undefined, fallback: RangeKey): RangeKey =>
  RANGE_KEYS.find((k) => k === value) ?? fallback;

/** A date range: 7, 30 or 90 days ending today, or two dates the member types. Null dates mean an invalid custom range. */
export function useRange(today: string, initial: RangeKey, initialCustom = { from: '', to: '' }) {
  const [key, setKey] = useState<RangeKey>(initial);
  const [custom, setCustom] = useState(initialCustom);
  return { key, setKey, custom, setCustom, dates: rangeDates(key, today, custom) };
}

export function RangePicker({ range }: { range: ReturnType<typeof useRange> }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {RANGE_KEYS.map((key) => (
          <Choice
            key={key}
            label={t(RANGE_LABEL[key])}
            selected={range.key === key}
            onPress={() => range.setKey(key)}
          />
        ))}
      </View>
      {range.key === 'custom' && (
        <>
          <Field
            label={t('rangeFrom')}
            value={range.custom.from}
            onChangeText={(from) => range.setCustom((c) => ({ ...c, from }))}
          />
          <Field
            label={t('rangeTo')}
            value={range.custom.to}
            onChangeText={(to) => range.setCustom((c) => ({ ...c, to }))}
          />
          {!range.dates && <AppText tone="muted">{t('rangeInvalid')}</AppText>}
        </>
      )}
    </View>
  );
}
