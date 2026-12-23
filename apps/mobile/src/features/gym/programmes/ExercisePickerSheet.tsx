import { useState } from 'react';
import type { Exercise } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { AppText, Field, ListRow, Sheet } from '@/ui';

const SHOWN = 30;

/** Only catalogue exercises that are not archived: the server refuses anyone's private exercise in a gym template. */
export const libraryExercises = (exercises: readonly Exercise[]) =>
  exercises.filter((e) => e.ownerId === null && !e.archived);

export function ExercisePickerSheet({
  onPick,
  onDismiss,
}: {
  readonly onPick: (exercise: Exercise) => void;
  readonly onDismiss: () => void;
}) {
  const { data } = useMember();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const found = libraryExercises(data.exercises)
    .filter(
      (e) =>
        needle === '' || [e.name, ...e.aliases].some((text) => text.toLowerCase().includes(needle)),
    )
    .slice(0, SHOWN);
  return (
    <Sheet visible title={t('gpPickTitle')} closeLabel={t('gpCancel')} onDismiss={onDismiss}>
      <AppText variant="caption" tone="muted">
        {t('gpPickNote')}
      </AppText>
      <Field label={t('gpPickSearch')} value={query} onChangeText={setQuery} />
      {found.length === 0 && <AppText tone="muted">{t('gpPickEmpty')}</AppText>}
      {found.map((exercise) => (
        <ListRow key={exercise.id} title={exercise.name} onPress={() => onPick(exercise)} />
      ))}
    </Sheet>
  );
}
