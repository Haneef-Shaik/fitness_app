import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { Prescription, WorkoutSession } from '@fitlog/domain';
import { formatCount, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import { exerciseDone, setsTowardPlan, trainedIn } from '../logger/logger-model';
import { plainLine } from './plain-line';

export interface RoutineItem {
  readonly key: string;
  readonly exerciseId: string;
  readonly name: string;
  /** What is planned, or how far it is. */
  readonly line: string;
  readonly done: boolean;
}

/** What a plan day asks for, exercise by exercise. */
export const plannedItems = (
  exercises: readonly Prescription[],
  options: { rest?: boolean } = {},
): RoutineItem[] =>
  exercises.map((e) => ({
    key: e.id,
    exerciseId: e.exercise.id,
    name: e.exercise.name,
    line: plainLine(e, options),
    done: false,
  }));

/** How far a running workout is. An exercise is ticked when its planned sets are done; one with no plan only counts its sets. */
export const progressItems = (workout: WorkoutSession): RoutineItem[] =>
  workout.instances
    .filter((i) => !i.skipped)
    .map((i) => {
      const sets = setsTowardPlan(workout, i.id);
      const planned = i.prescription?.sets ?? null;
      return {
        key: i.id,
        exerciseId: i.exercise.id,
        name: i.exercise.name,
        line:
          planned === null
            ? formatCount('setCount', sets)
            : tf('loggerProgressValue', { done: formatNumber(sets), total: formatNumber(planned) }),
        done: exerciseDone(workout, i),
      };
    });

/** What a finished workout held: every exercise that was done, with the sets it got. */
export const doneItems = (workout: WorkoutSession): RoutineItem[] =>
  trainedIn(workout).map((i) => ({
    key: i.id,
    exerciseId: i.exercise.id,
    name: i.exercise.name,
    line: formatCount('setCount', setsTowardPlan(workout, i.id)),
    done: true,
  }));

/** Numbered exercises with what each asks for, ticked as they are done. Each opens how it is done and the member's history. */
export function RoutineList({ items }: { items: readonly RoutineItem[] }) {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <View>
      {items.map((item, index) => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={[item.name, item.line, item.done ? t('routineDone') : '']
            .filter(Boolean)
            .join(', ')}
          accessibilityHint={t('planExerciseHint')}
          onPress={() =>
            router.push({ pathname: '/exercise-detail', params: { id: item.exerciseId } })
          }
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.md,
            minHeight: theme.dimensions.buttonHeight,
            paddingVertical: theme.spacing.xs,
          }}
        >
          <Marker index={index} done={item.done} />
          <View style={{ flex: 1 }}>
            <AppText variant="titleMedium">{item.name}</AppText>
            <AppText variant="bodyMedium" tone="muted">
              {item.line}
            </AppText>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

function Marker({ index, done }: { index: number; done: boolean }) {
  const { theme } = useTheme();
  const side = theme.dimensions.chipHeight;
  return (
    <View
      style={{
        minWidth: side,
        minHeight: side,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: done ? theme.colors.primaryContainer : theme.colors.surfaceHighest,
      }}
    >
      {done ? (
        <Icon name="check" role="onPrimaryContainer" size={theme.dimensions.iconSmall} />
      ) : (
        <AppText variant="label">{formatNumber(index + 1)}</AppText>
      )}
    </View>
  );
}
