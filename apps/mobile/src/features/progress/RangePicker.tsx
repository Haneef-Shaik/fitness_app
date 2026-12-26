import { useState } from 'react';
import { View } from 'react-native';
import { addDays } from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, DateField } from '@/ui';
import { RANGE_KEYS, isLocalDate, rangeDates, type RangeKey } from './body-model';

const RANGE_LABEL = {
  '7': 'range7',
  '30': 'range30',
  '90': 'range90',
  custom: 'rangeCustom',
} as const;
/** Nothing in the app is older than this, so the calendar stops there. */
export const OLDEST_DATE = '2000-01-01';

export const rangeFromParam = (value: string | undefined, fallback: RangeKey): RangeKey =>
  RANGE_KEYS.find((k) => k === value) ?? fallback;

/**
 * A date range: 7, 30 or 90 days ending today, or two dates the member picks, which start as the last 30 days. Null dates
 * mean a pair that is not a range (out of order, or over a year).
 */
export function useRange(today: string, initial: RangeKey, initialCustom = { from: '', to: '' }) {
  const [key, setKey] = useState<RangeKey>(initial);
  // The dates can come from a link: one the calendar could not have given is left out.
  const pickable = (date: string) => isLocalDate(date) && date >= OLDEST_DATE && date <= today;
  const [custom, setCustom] = useState({
    from: pickable(initialCustom.from) ? initialCustom.from : addDays(today, -29),
    to: pickable(initialCustom.to) ? initialCustom.to : today,
  });
  return { key, setKey, custom, setCustom, today, dates: rangeDates(key, today, custom) };
}

export function RangePicker({ range }: { range: ReturnType<typeof useRange> }) {
  const { theme } = useTheme();
  const limits = {
    min: OLDEST_DATE,
    max: range.today,
    openYear: Number(range.today.slice(0, 4)),
    placeholder: t('datePick'),
  };
  return (
    <View style={{ gap: theme.spacing.md }}>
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
          <DateField
            {...limits}
            label={t('rangeFrom')}
            value={range.custom.from}
            onChange={(from) => range.setCustom((c) => ({ ...c, from }))}
          />
          <DateField
            {...limits}
            label={t('rangeTo')}
            value={range.custom.to}
            onChange={(to) => range.setCustom((c) => ({ ...c, to }))}
          />
          {!range.dates && <AppText tone="muted">{t('rangeInvalid')}</AppText>}
        </>
      )}
    </View>
  );
}
