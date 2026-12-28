import { View } from 'react-native';
import { formatDay, t, tf } from '@/lib/i18n';
import { Rise } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip } from '@/ui';
import type { Exercise } from '@fitlog/domain';
import { setValueText } from '../logger/logger-model';
import type { Movement } from './movement';
import type { Substitute } from './substitution-model';

type WeightUnit = Parameters<typeof setValueText>[2];

export const movementName = (movement: Movement) => t(`subMove_${movement}`);

/** How the movement compares; "same" is said only when both movements are recorded and equal. */
function movementReason(found: Substitute, currentMovement: Movement | null): string {
  if (found.movement === null) return t('subWhyUnrecorded');
  const key =
    currentMovement === null ? 'subWhyKnown' : found.sameMovement ? 'subWhySame' : 'subWhyOther';
  return tf(key, { movement: movementName(found.movement) });
}

/** One suggested swap: what it is, why it fits, what the member last did on it, and the button that chooses it. */
export function SubstituteCard({
  found,
  current,
  currentMovement,
  unit,
  today,
  top,
  index,
  onUse,
}: {
  found: Substitute;
  current: Exercise;
  currentMovement: Movement | null;
  unit: WeightUnit;
  today: string;
  top: boolean;
  index: number;
  onUse: () => void;
}) {
  const { theme } = useTheme();
  const { exercise, history } = found;
  return (
    <Rise index={index}>
      <Card tone={top ? 'high' : 'surface'}>
        {top && <Chip label={t('subTop')} tone="accent" icon="star" />}
        <AppText variant="titleLarge" accessibilityRole="header" testID="substitute-name">
          {exercise.name}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          <Chip
            label={movementReason(found, currentMovement)}
            tone={found.sameMovement ? 'tonal' : 'neutral'}
            icon={found.sameMovement ? 'check' : 'info'}
          />
          <Chip
            label={tf('subWhyMuscles', { muscles: found.sharedMuscles.join(', ') })}
            icon="bolt"
          />
          <Chip
            label={
              found.sameEquipment
                ? tf('subWhyEquipment', { equipment: exercise.equipment })
                : tf('subWhyInstead', { equipment: exercise.equipment, busy: current.equipment })
            }
            tone="neutral"
            icon="fitness_center"
          />
        </View>
        <AppText variant="bodyMedium" tone="muted">
          {history
            ? tf('subLast', {
                value: setValueText(history.set, exercise, unit),
                date: formatDay(history.localDate, today),
              })
            : t('subFresh')}
        </AppText>
        <AppButton
          label={tf('subUse', { name: exercise.name })}
          variant={top ? 'primary' : 'secondary'}
          onPress={onUse}
        />
      </Card>
    </Rise>
  );
}
