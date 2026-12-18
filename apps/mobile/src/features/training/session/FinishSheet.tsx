import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Sheet } from '@/ui';

/** E-07: finishing asks for optional notes. Unlogged prescriptions stay unperformed; nothing is invented (PRD 7.1). */
export function FinishSheet({
  visible,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  onConfirm: (notes: string) => void;
  onCancel: () => void;
}) {
  const { theme } = useTheme();
  const [notes, setNotes] = useState('');
  return (
    <Sheet
      visible={visible}
      title={t('finishWorkout')}
      closeLabel={t('close')}
      onDismiss={onCancel}
    >
      <View style={{ gap: theme.spacing.lg }}>
        <AppText>{t('confirmFinish')}</AppText>
        <Field label={t('notes')} value={notes} multiline onChangeText={setNotes} />
        <AppButton label={t('confirm')} onPress={() => onConfirm(notes.trim())} />
        <AppButton label={t('cancel')} variant="secondary" onPress={onCancel} />
      </View>
    </Sheet>
  );
}
