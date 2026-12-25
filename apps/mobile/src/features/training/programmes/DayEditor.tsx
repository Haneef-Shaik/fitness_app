import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { PlanDay, Prescription, Programme } from '@fitlog/domain';
import { IconButton } from '@/features/progress/IconButton';
import { t, tf } from '@/lib/i18n';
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
import { prescriptionLine as line } from './prescription-line';

type Change = (next: Programme) => void;
/** Monday first, as the calendar and the week card show it; the stored numbers count from Sunday. */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

/** C-05 plan day: its name, the days it falls on and its exercises, each editable, reorderable, duplicable and groupable as a superset. */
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
  const toggle = (w: number) =>
    onChange(
      updateDay(programme, day.id, {
        weekdays: day.weekdays.includes(w)
          ? day.weekdays.filter((x) => x !== w)
          : [...day.weekdays, w].sort(),
      }),
    );
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Field
        label={t('dayName')}
        value={day.name}
        onChangeText={(name) => onChange(updateDay(programme, day.id, { name }))}
        maxLength={100}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label">{t('weekdays')}</AppText>
        <View style={row}>
          {WEEK.map((w) => (
            <Chip
              key={w}
              label={t(weekdayLabelKeys[w]!)}
              tone="neutral"
              selected={day.weekdays.includes(w)}
              onPress={() => toggle(w)}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="titleMedium" accessibilityRole="header">
          {t('exercises')}
        </AppText>
        {day.exercises.length === 0 && <AppText tone="muted">{t('trainEditNoExercises')}</AppText>}
        {day.exercises.map((e, i) => (
          <PlannedExercise
            key={e.id}
            programme={programme}
            day={day}
            index={i}
            prescription={e}
            onChange={onChange}
            onEdit={() => onEditPrescription(e.id)}
          />
        ))}
        <AppButton
          label={t('addExercise')}
          variant={day.exercises.length === 0 ? 'primary' : 'secondary'}
          icon="add"
          onPress={onAddExercise}
        />
      </View>
      <Field
        label={t('dayNotes')}
        value={day.notes}
        multiline
        onChangeText={(notes) => onChange(updateDay(programme, day.id, { notes }))}
      />
    </View>
  );
}

function PlannedExercise({
  programme,
  day,
  index,
  prescription: e,
  onChange,
  onEdit,
}: {
  programme: Programme;
  day: PlanDay;
  index: number;
  prescription: Prescription;
  onChange: Change;
  onEdit: () => void;
}) {
  const { theme } = useTheme();
  const next = day.exercises[index + 1];
  const paired = next !== undefined && e.supersetId !== null && next.supersetId === e.supersetId;
  const named = (action: string) => tf('trainRowAction', { name: e.exercise.name, action });
  return (
    <Card>
      <ListRow title={e.exercise.name} supporting={line(e)} onPress={onEdit} />
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: theme.spacing.sm,
        }}
      >
        {index > 0 && (
          <IconButton
            icon="expand_more"
            flip
            label={named(t('moveUp'))}
            onPress={() => onChange(movePrescription(programme, day.id, e.id, -1))}
          />
        )}
        {next && (
          <IconButton
            icon="expand_more"
            label={named(t('moveDown'))}
            onPress={() => onChange(movePrescription(programme, day.id, e.id, 1))}
          />
        )}
        <Chip
          label={t('duplicate')}
          accessibilityLabel={named(t('duplicate'))}
          tone="neutral"
          onPress={() =>
            onChange(duplicatePrescription(programme, day.id, e.id, Crypto.randomUUID()))
          }
        />
        {next && (
          <Chip
            label={t('trainEditSuperset')}
            tone="neutral"
            selected={paired}
            onPress={() =>
              onChange(setSuperset(programme, day.id, e.id, !paired, Crypto.randomUUID()))
            }
          />
        )}
        <IconButton
          icon="delete"
          label={named(t('remove'))}
          onPress={() => onChange(removePrescription(programme, day.id, e.id))}
        />
      </View>
    </Card>
  );
}
