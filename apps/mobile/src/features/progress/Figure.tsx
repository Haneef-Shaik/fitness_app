import { View } from 'react-native';
import { formatMeasureNumber, unitLabel, type MeasureUnit } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';
import type { TypeVariant } from '@/theme/typography';

/**
 * A measured figure: the number in the scoreboard face and its unit in a text face, so a Hindi unit is drawn in the
 * Devanagari font. A missing value is a dash with no unit, never a zero.
 */
export function Figure({
  value,
  unit,
  variant = 'number',
  testID,
}: {
  value: number | null | undefined;
  unit: MeasureUnit;
  variant?: TypeVariant;
  testID?: string;
}) {
  const { theme } = useTheme();
  const known = value !== null && value !== undefined && Number.isFinite(value);
  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' }}
    >
      <AppText variant={variant}>{formatMeasureNumber(value, unit)}</AppText>
      {known && (
        <AppText variant="label" style={{ color: theme.colors.onSurfaceVariant }}>
          {` ${unitLabel(unit)}`}
        </AppText>
      )}
    </View>
  );
}
