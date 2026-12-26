import { useState } from 'react';
import { View } from 'react-native';
import { localDateAt, type Occurrence, type WorkoutSession } from '@fitlog/domain';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, DateField, Field, Sheet } from '@/ui';
import {
  parseClock,
  readTimes,
  timesMinutes,
  timesOf,
  timesProblem,
  type Times,
} from './times-model';

/** A day long enough ago for any workout brought in from another app. */
const EARLIEST = '2000-01-01';

/** F-04: the explicit change of a finished workout's day and times (PRD 8.1). It says how long the workout becomes. */
export function TimesSheet({
  workout,
  occurrence,
  visible,
  onSave,
  onDismiss,
}: {
  workout: WorkoutSession;
  /** The planned day the workout counts toward, which limits when it can start. */
  occurrence: Occurrence | null;
  visible: boolean;
  onSave: (times: Times) => void;
  onDismiss: () => void;
}) {
  return (
    <Sheet
      visible={visible}
      title={t('trainSessionChangeTimes')}
      closeLabel={t('close')}
      onDismiss={onDismiss}
    >
      {visible && <TimesForm workout={workout} occurrence={occurrence} onSave={onSave} />}
    </Sheet>
  );
}

function TimesForm({
  workout,
  occurrence,
  onSave,
}: {
  workout: WorkoutSession;
  occurrence: Occurrence | null;
  onSave: (times: Times) => void;
}) {
  const { theme } = useTheme();
  const [draft, setDraft] = useState(() => timesOf(workout));
  const [tried, setTried] = useState(false);
  const read = readTimes(draft, workout);
  const times = typeof read === 'string' ? null : read;
  const now = new Date();
  const problem =
    read === 'order'
      ? t('trainTimeOrder')
      : read === 'skipped'
        ? t('trainTimeSkipped')
        : read && timesProblem(workout, read, now.toISOString(), occurrence);
  const badTime = (value: string) =>
    tried && !parseClock(value) ? { error: t('trainTimeBad') } : {};
  const minutes = times ? timesMinutes(workout, times) : null;
  const save = () => {
    if (!times || problem) return setTried(true);
    onSave(times);
  };
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <AppText tone="muted">{t('trainSessionTimesBody')}</AppText>
      <DateField
        label={t('trainSessionDay')}
        value={draft.date}
        onChange={(date) => setDraft({ ...draft, date })}
        placeholder={t('trainSessionDay')}
        openYear={now.getFullYear()}
        min={EARLIEST}
        max={localDateAt(now, workout.timezone)}
      />
      <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
        <View style={{ flex: 1 }}>
          <Field
            label={t('trainSessionStart')}
            value={draft.start}
            onChangeText={(start) => setDraft({ ...draft, start })}
            autoCapitalize="none"
            {...badTime(draft.start)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field
            label={t('trainSessionEnd')}
            value={draft.end}
            onChangeText={(end) => setDraft({ ...draft, end })}
            autoCapitalize="none"
            {...badTime(draft.end)}
          />
        </View>
      </View>
      {tried && problem ? (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {problem}
        </AppText>
      ) : (
        minutes !== null && (
          <AppText tone="muted">
            {tf('trainTimeLength', { duration: formatMeasure(minutes, 'min') })}
          </AppText>
        )
      )}
      <AppButton label={t('trainSessionTimesSave')} onPress={save} />
    </View>
  );
}
