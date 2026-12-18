import { View, Pressable } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { WorkoutSession } from '@fitlog/domain';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, ListRow, Sheet } from '@/ui';
import { ActionFailure, useAction } from '../parts/use-action';
import {
  hasPerformed,
  moveInstance,
  removeInstance,
  skipInstance,
  superset,
  withNext,
} from './session-model';

function RowAction({
  name,
  action,
  onPress,
}: {
  name: string;
  action: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tf('trainRowAction', { name, action })}
      onPress={onPress}
      style={{
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.sm,
      }}
    >
      <AppText variant="labelMedium" tone="accent">
        {action}
      </AppText>
    </Pressable>
  );
}

/**
 * E-02: every exercise of the workout with its logged sets, and what can be done to each: open, skip, swap, move,
 * group as a superset, remove (only when nothing was logged). Each action is one durable change to the workout.
 */
export function SessionListSheet({
  visible,
  workout,
  index,
  onSelect,
  onSwap,
  onChange,
  onDismiss,
}: {
  visible: boolean;
  workout: WorkoutSession;
  index: number;
  onSelect: (index: number) => void;
  onSwap: (instanceId: string) => void;
  onChange: (change: (s: WorkoutSession) => WorkoutSession) => Promise<unknown>;
  onDismiss: () => void;
}) {
  const { theme } = useTheme();
  const { run, failure } = useAction();
  const apply = (change: (s: WorkoutSession) => WorkoutSession) => void run(() => onChange(change));
  return (
    <Sheet
      visible={visible}
      title={t('trainSessionList')}
      closeLabel={t('close')}
      onDismiss={onDismiss}
    >
      <View style={{ gap: theme.spacing.md }}>
        {workout.instances.length === 0 && (
          <AppText tone="muted">{t('trainSessionListEmpty')}</AppText>
        )}
        {workout.instances.map((i, at) => {
          const sets = workout.sets.filter((s) => s.instanceId === i.id && !s.deletedAt).length;
          const grouped = withNext(workout, i.id);
          return (
            <View key={i.id} style={{ gap: theme.spacing.xs }}>
              <ListRow
                title={i.exercise.name}
                supporting={[
                  formatCount('setCount', sets),
                  i.skipped ? t('trainSkipped') : null,
                  i.prescription?.supersetId ? t('trainSupersetBadge') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {...(at === index ? { trailingText: '●' } : {})}
                onPress={() => {
                  onSelect(at);
                  onDismiss();
                }}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                <RowAction
                  name={i.exercise.name}
                  action={t(i.skipped ? 'trainUnskip' : 'trainSkip')}
                  onPress={() => apply((s) => skipInstance(s, i.id, !i.skipped))}
                />
                <RowAction
                  name={i.exercise.name}
                  action={t('trainSwap')}
                  onPress={() => onSwap(i.id)}
                />
                {at > 0 && (
                  <RowAction
                    name={i.exercise.name}
                    action={t('moveUp')}
                    onPress={() => apply((s) => moveInstance(s, i.id, -1))}
                  />
                )}
                {at < workout.instances.length - 1 && (
                  <RowAction
                    name={i.exercise.name}
                    action={t('moveDown')}
                    onPress={() => apply((s) => moveInstance(s, i.id, 1))}
                  />
                )}
                {at < workout.instances.length - 1 && (
                  <RowAction
                    name={i.exercise.name}
                    action={grouped ? t('trainEditSupersetOn') : t('trainEditSuperset')}
                    onPress={() => {
                      const group = Crypto.randomUUID();
                      apply((s) => superset(s, i.id, !grouped, group));
                    }}
                  />
                )}
                {!hasPerformed(workout, i.id) && (
                  <RowAction
                    name={i.exercise.name}
                    action={t('remove')}
                    onPress={() => apply((s) => removeInstance(s, i.id) ?? s)}
                  />
                )}
              </View>
            </View>
          );
        })}
        {workout.sets.length > 0 && (
          <AppText variant="caption" tone="muted">
            {t('trainRemoveHint')}
          </AppText>
        )}
        <ActionFailure failure={failure} />
      </View>
    </Sheet>
  );
}
