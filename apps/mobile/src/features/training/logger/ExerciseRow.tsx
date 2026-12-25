import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import type { WorkoutSession } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useReducedMotion } from '@/motion';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import { spaceKey } from '@/ui/space-key';
import { exerciseDone } from './logger-model';

/**
 * The workout's exercises in one row that scrolls sideways, so a long plan never pushes the set pad off the screen. The
 * chosen one is brought into view.
 */
export function ExerciseRow({
  workout,
  index,
  onSelect,
}: {
  workout: WorkoutSession;
  index: number;
  onSelect: (index: number) => void;
}) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const scroller = useRef<ScrollView>(null);
  const starts = useRef<ReadonlyMap<number, number>>(new Map());
  const inset = theme.spacing.lg;
  const reveal = (at: number, animated: boolean) => {
    const x = starts.current.get(at);
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - inset), animated });
  };
  useEffect(() => {
    reveal(index, !reduced);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new choice moves the row
  }, [index]);
  const placed = (at: number) => (event: LayoutChangeEvent) => {
    starts.current = new Map(starts.current).set(at, event.nativeEvent.layout.x);
    if (at === index) reveal(at, false);
  };
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      testID="exercise-row"
      style={{ marginHorizontal: -inset, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: inset }}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('loggerExercisePicker')}
        style={{ flexDirection: 'row', gap: theme.spacing.sm }}
      >
        {workout.instances.map((item, i) => (
          <View key={item.id} onLayout={placed(i)}>
            <ExerciseChip
              name={item.exercise.name}
              done={exerciseDone(workout, item)}
              selected={index === i}
              onPress={() => onSelect(i)}
            />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/**
 * One exercise of the row. The check means its planned sets are logged, so the shared `Choice` (whose check means "chosen")
 * is not used: the current exercise is the filled one, and the title under the row names it.
 */
function ExerciseChip({
  name,
  done,
  selected,
  onPress,
}: {
  name: string;
  done: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const ink = selected ? 'onPrimaryContainer' : 'onSurface';
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={done ? tf('loggerExerciseDone', { name }) : name}
      accessibilityState={{ checked: selected, selected }}
      aria-checked={selected}
      {...spaceKey(onPress)}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        minHeight: theme.dimensions.touchTarget,
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.md,
        borderRadius: theme.radius.full,
        backgroundColor: selected ? theme.colors.primaryContainer : theme.colors.surfaceHigh,
      }}
    >
      {done && (
        <Icon name="check" role={ink} size={theme.dimensions.iconSmall} testID="exercise-check" />
      )}
      <AppText variant="label" style={{ color: theme.colors[ink] }}>
        {name}
      </AppText>
    </Pressable>
  );
}
