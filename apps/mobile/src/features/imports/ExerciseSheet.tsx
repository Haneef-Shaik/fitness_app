import { useState } from 'react';
import { View } from 'react-native';
import type { Exercise, ExerciseChoice, ImportExerciseType } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { Choice, Field, Sheet } from '@/ui';
import { suggestExercises, TYPE_LABEL } from './import-model';

const TYPES = Object.keys(TYPE_LABEL) as ImportExerciseType[];
/** Enough to show what a search found without drawing the whole catalogue. */
const MATCHES = 8;

export interface ExerciseSheetProps {
  /** The name from the file being mapped, or null while the sheet is closed. */
  name: string | null;
  choice: ExerciseChoice | undefined;
  exercises: readonly Exercise[];
  onDismiss: () => void;
  onPick: (name: string, choice: ExerciseChoice) => void;
}

/** What one name in the file stands for: one of the member's exercises, a new one of a chosen kind, or nothing. */
export function ExerciseSheet({ name, choice, exercises, onDismiss, onPick }: ExerciseSheetProps) {
  const { theme } = useTheme();
  const [search, setSearch] = useState('');
  const found = suggestExercises(name ?? '', exercises, search).slice(0, MATCHES);
  const pick = (next: ExerciseChoice) => {
    setSearch('');
    onPick(name!, next);
  };
  return (
    <Sheet
      visible={name !== null}
      title={tf('impChooseFor', { name: name ?? '' })}
      closeLabel={t('cancel')}
      onDismiss={onDismiss}
    >
      <Field label={t('impSearch')} value={search} onChangeText={setSearch} autoCorrect={false} />
      <View style={{ gap: theme.spacing.xs }}>
        {found.map((e) => (
          <Choice
            key={e.id}
            label={e.name}
            selected={choice?.kind === 'existing' && choice.exerciseId === e.id}
            onPress={() => pick({ kind: 'existing', exerciseId: e.id })}
          />
        ))}
        {TYPES.map((type) => (
          <Choice
            key={type}
            label={tf('impNewAs', { type: t(TYPE_LABEL[type]) })}
            selected={choice?.kind === 'create' && choice.type === type}
            onPress={() => pick({ kind: 'create', type })}
          />
        ))}
        <Choice
          label={t('impLeaveOut')}
          selected={choice?.kind === 'skip'}
          onPress={() => pick({ kind: 'skip' })}
        />
      </View>
    </Sheet>
  );
}
