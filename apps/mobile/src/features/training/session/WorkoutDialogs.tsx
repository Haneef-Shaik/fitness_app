import type { WorkoutSession } from '@fitlog/domain';
import { formatCount, t, tf } from '@/lib/i18n';
import { Dialog } from '@/ui';

interface Answers {
  visible: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Leaving a workout for good: says what would be lost, and both answers say what they do. */
export function DiscardWorkoutDialog({
  workout,
  ...answers
}: Answers & { workout: WorkoutSession }) {
  const sets = workout.sets.filter((s) => !s.deletedAt).length;
  return (
    <Dialog
      {...answers}
      title={t('workoutDiscardTitle')}
      message={
        sets
          ? tf('workoutDiscardBody', { sets: formatCount('setCount', sets) })
          : t('workoutDiscardEmpty')
      }
      confirmLabel={t('discardWorkout')}
      cancelLabel={t('finishKeepTraining')}
    />
  );
}

/** Deleting a finished workout, from its summary or its page. */
export function DeleteWorkoutDialog(answers: Answers) {
  return (
    <Dialog
      {...answers}
      title={t('workoutDeleteTitle')}
      message={t('confirmDeleteWorkout')}
      confirmLabel={t('deleteWorkout')}
      cancelLabel={t('workoutKeepIt')}
    />
  );
}
