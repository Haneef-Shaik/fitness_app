import { useState } from 'react';
import { View } from 'react-native';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Sheet } from '@/ui';

/**
 * E-07: finishing says how many sets are saved and how many of the plan are left, and takes optional notes. Unlogged
 * prescriptions stay unperformed; nothing is invented (PRD 7.1).
 */
export function FinishSheet({
  visible,
  sets,
  left,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  /** Every set logged in this workout, warm-ups too. */
  sets: number;
  /** Planned sets not logged yet. */
  left: number;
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
        <View style={{ gap: theme.spacing.xs }}>
          <AppText variant="titleMedium">
            {tf('finishCount', { sets: formatCount('setCount', sets) })}
          </AppText>
          {left > 0 && (
            <AppText tone="muted">
              {tf('finishLeft', { sets: formatCount('setCount', left) })}
            </AppText>
          )}
        </View>
        <Field label={t('finishNotes')} value={notes} multiline onChangeText={setNotes} />
        <AppButton label={t('finishSave')} onPress={() => onConfirm(notes.trim())} />
        <AppButton label={t('finishKeepTraining')} variant="secondary" onPress={onCancel} />
      </View>
    </Sheet>
  );
}
