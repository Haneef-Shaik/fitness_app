import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { PlanDay, Programme, Prescription } from '@fitlog/domain';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Field, ListRow } from '@/ui';
import {
  duplicatePrescription,
  movePrescription,
  removePrescription,
  setSuperset,
  updateDay,
  weekdayLabelKeys,
} from './programme-model';

type Change = (next: Programme) => void;

const line = (e: Prescription) =>
  e.repsMin === e.repsMax
    ? tf('trainEditExerciseLineOne', {
        sets: String(e.sets),
        reps: String(e.repsMin),
        rest: formatMeasure(e.restSeconds, 's'),
      })
    : tf('trainEditExerciseLine', {
        sets: String(e.sets),
        min: String(e.repsMin),
        max: String(e.repsMax),
        rest: formatMeasure(e.restSeconds, 's'),
      });

/** C-05 plan day: its name, notes, weekdays and exercises, each editable, reorderable, duplicable and groupable as a superset. */
export function DayEditor({
  programme,
  day,
  onChange,
  onAddExercise,
  onEditPrescription,
}: {
  programme: Programme;
  day: PlanDay;
  onChange: Change;
  onAddExercise: () => void;
  onEditPrescription: (id: string) => void;
}) {
  const { theme } = useTheme();
  const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.spacing.sm };
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Field
        label={t('dayName')}
        value={day.name}
        onChangeText={(name) => onChange(updateDay(programme, day.id, { name }))}
        maxLength={100}
      />
      <Field
        label={t('dayNotes')}
        value={day.notes}
        multiline
        onChangeText={(notes) => onChange(updateDay(programme, day.id, { notes }))}
      />
      <AppText variant="label">{t('weekdays')}</AppText>
      <View style={row}>
        {weekdayLabelKeys.map((key, i) => (
          <Chip
            key={key}
            label={t(key)}
            tone="neutral"
            selected={day.weekdays.includes(i)}
            onPress={() =>
              onChange(
                updateDay(programme, day.id, {
                  weekdays: day.weekdays.includes(i)
                    ? day.weekdays.filter((w) => w !== i)
                    : [...day.weekdays, i].sort(),
                }),
              )
            }
          />
        ))}
      </View>
      {day.exercises.length === 0 && <AppText tone="muted">{t('trainEditNoExercises')}</AppText>}
      {day.exercises.map((e, i) => (
        <Card key={e.id}>
          <ListRow
            title={e.exercise.name}
            supporting={line(e)}
            onPress={() => onEditPrescription(e.id)}
          />
          <View style={row}>
            <AppButton
              label={t('moveUp')}
              variant="secondary"
              disabled={i === 0}
              onPress={() => onChange(movePrescription(programme, day.id, e.id, -1))}
            />
            <AppButton
              label={t('moveDown')}
              variant="secondary"
              disabled={i === day.exercises.length - 1}
              onPress={() => onChange(movePrescription(programme, day.id, e.id, 1))}
            />
            <AppButton
              label={t('duplicate')}
              variant="secondary"
              onPress={() =>
                onChange(duplicatePrescription(programme, day.id, e.id, Crypto.randomUUID()))
              }
            />
            <AppButton
              label={t('remove')}
              variant="secondary"
              onPress={() => onChange(removePrescription(programme, day.id, e.id))}
            />
          </View>
          {i < day.exercises.length - 1 && (
            <Chip
              label={t(
                e.supersetId !== null && day.exercises[i + 1]!.supersetId === e.supersetId
                  ? 'trainEditSupersetOn'
                  : 'trainEditSuperset',
              )}
              tone="neutral"
              selected={e.supersetId !== null && day.exercises[i + 1]!.supersetId === e.supersetId}
              onPress={() =>
                onChange(
                  setSuperset(
                    programme,
                    day.id,
                    e.id,
                    !(e.supersetId !== null && day.exercises[i + 1]!.supersetId === e.supersetId),
                    Crypto.randomUUID(),
                  ),
                )
              }
            />
          )}
        </Card>
      ))}
      <AppButton label={t('addExercise')} variant="secondary" icon="add" onPress={onAddExercise} />
    </View>
  );
}
