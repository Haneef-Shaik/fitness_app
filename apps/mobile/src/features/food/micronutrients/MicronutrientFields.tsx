import { useState } from 'react';
import { View } from 'react-native';
import { MICRONUTRIENT_KEYS, type MicronutrientKey } from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field } from '@/ui';
import { MICRONUTRIENT_LABEL, unitLabel } from './format';

/** The label's vitamins and minerals, optional. Open when the food already has some, so none is edited out of sight. */
export function MicronutrientFields({
  values,
  otherAmount,
  onChange,
}: {
  values: Readonly<Record<MicronutrientKey, string>>;
  /** The food holds values stated for another reference amount than the form's. */
  otherAmount: boolean;
  onChange: (key: MicronutrientKey, value: string) => void;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(() => MICRONUTRIENT_KEYS.some((key) => values[key] !== ''));
  // Said even while closed: saving now would leave the stored values out.
  const warning = otherAmount && (
    <AppText tone="error" accessibilityRole="alert">
      {t('microOtherAmount')}
    </AppText>
  );
  if (!open)
    return (
      <View style={{ gap: theme.spacing.md }}>
        {warning}
        <AppButton
          label={t('microAdd')}
          variant="outline"
          icon="add"
          onPress={() => setOpen(true)}
        />
      </View>
    );
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('microTitle')}
      </AppText>
      <AppText variant="caption" tone="muted">
        {t('microAddHint')}
      </AppText>
      {warning}
      {MICRONUTRIENT_KEYS.map((key) => (
        <Field
          key={key}
          label={`${t(MICRONUTRIENT_LABEL[key])} (${unitLabel(key)})`}
          value={values[key]}
          inputMode="decimal"
          onChangeText={(value) => onChange(key, value)}
        />
      ))}
    </View>
  );
}
