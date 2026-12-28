import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reminderTimeSchema, type Preferences } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, weekdayName } from '@/lib/i18n';
import { usePermissionPrimer } from '@/states/PermissionGate';
import { useTheme } from '@/theme';
import { AppText, Field, Header, Screen, StatePanel } from '@/ui';
import { loadPreferences, savePreferences } from './account-api';
import { notificationGateway } from './device-notifier';
import {
  CheckChip,
  NO_STATUS,
  RemoteView,
  SavedAsYouGo,
  SettingsGroup,
  StatusLine,
  SwitchRow,
  savedFoot,
  useRemote,
  type ActionStatus,
} from './parts';
import { syncPushDevice } from './push-device';
import { applyReminders, type ReminderOutcome } from './reminder-sync';
import { useInstantSave } from './use-instant-save';

/** ISO weekdays, Monday 1 to Sunday 7, named from the week of Monday 14 December 2026 so labels follow the language. */
const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
const dayDate = (day: number) => `2026-12-${13 + day}`;
const DEFAULT_TIME = '07:00';

/** The choices as update_preferences_v1 keeps them, each filled in. */
interface Choices {
  readonly reminderDays: readonly number[];
  readonly reminderTime: string;
  readonly notifications: {
    readonly workoutReminders: boolean;
    readonly restTimer: boolean;
    readonly gymUpdates: boolean;
  };
}

const choicesFrom = (prefs: Preferences): Choices => ({
  reminderDays: prefs.reminderDays ?? [],
  reminderTime: prefs.reminderTime ?? DEFAULT_TIME,
  notifications: {
    workoutReminders: prefs.notifications?.workoutReminders !== false,
    restTimer: prefs.notifications?.restTimer ?? true,
    gymUpdates: prefs.notifications?.gymUpdates ?? true,
  },
});

const remindersOf = (c: Choices) =>
  JSON.stringify([c.reminderDays, c.reminderTime, c.notifications.workoutReminders]);

const OUTCOME_COPY = {
  scheduled: 'setRemindersSet',
  blocked: 'setRemindersWaiting',
  off: 'setRemindersOff',
} as const satisfies Record<ReminderOutcome, string>;

/**
 * K-06: the workout reminder (days and time), the rest-timer alert and gym messages: the notification choices
 * update_preferences_v1 keeps, each saved as it is changed. There is no "missed workout" reminder (PRD 19.3).
 */
export function NotificationSettingsScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadPreferences);
  const [status, setStatus] = useState(NO_STATUS);
  return (
    <Screen foot={savedFoot(status)}>
      <Header title={t('setNotificationsTitle')} back />
      <RemoteView
        remote={remote}
        timeZone={profile.timezone}
        loadingLabel={t('setNotificationsTitle')}
      >
        {(prefs) => (
          <NotificationForm
            prefs={prefs}
            timeZone={profile.timezone}
            onSaved={remote.replace}
            report={setStatus}
          />
        )}
      </RemoteView>
    </Screen>
  );
}

function NotificationForm({
  prefs,
  timeZone,
  onSaved,
  report,
}: {
  prefs: Preferences;
  timeZone: string;
  onSaved: (next: Preferences) => void;
  report: (status: ActionStatus) => void;
}) {
  const { theme } = useTheme();
  const [gateway] = useState(() => notificationGateway());
  const primer = usePermissionPrimer('notifications', gateway, AsyncStorage);
  const outcome = useRef<ReminderOutcome | null>(null);
  const loaded = useMemo(() => choicesFrom(prefs), [prefs]);
  const { value, change } = useInstantSave(
    loaded,
    async ({ reminderDays, ...changes }: Partial<Choices>, wanted: Choices) => {
      const saved = await savePreferences({
        ...changes,
        ...(reminderDays ? { reminderDays: [...reminderDays] } : {}),
      });
      onSaved(saved);
      // The choices are saved; if this phone cannot schedule right now, the next save or time-zone change catches up.
      const applied = await applyReminders(
        { ...wanted, reminderDays: [...wanted.reminderDays] },
        timeZone,
      ).catch(() => null);
      outcome.current = remindersOf(wanted) === remindersOf(loaded) ? null : applied;
      return wanted;
    },
    report,
    () => t(outcome.current ? OUTCOME_COPY[outcome.current] : 'setSaved'),
  );
  // Turned on with no day picked there is nothing to remind of yet, so nothing is saved until the first day.
  const [choosingDays, setChoosingDays] = useState(false);
  // What is typed while it is not a time yet; null follows the saved one.
  const [typedTime, setTypedTime] = useState<string | null>(null);
  const [timeError, setTimeError] = useState(false);
  const { reminderDays: days, notifications } = value;
  const reminders = (days.length > 0 && notifications.workoutReminders) || choosingDays;

  const toggle = (next: Partial<Choices['notifications']>) =>
    change((now) => ({ notifications: { ...now.notifications, ...next } }));
  const toggleReminders = (on: boolean) => {
    setChoosingDays(on && days.length === 0);
    if (days.length > 0) toggle({ workoutReminders: on });
  };
  const toggleDay = (day: number) =>
    change((now) => {
      const next = now.reminderDays.includes(day)
        ? now.reminderDays.filter((d) => d !== day)
        : [...now.reminderDays, day].sort((a, b) => a - b);
      setChoosingDays(next.length === 0);
      return {
        reminderDays: next,
        notifications: { ...now.notifications, workoutReminders: next.length > 0 },
      };
    });
  const changeTime = (text: string) => {
    const time = text.trim();
    setTimeError(false);
    if (!reminderTimeSchema.safeParse(time).success) return setTypedTime(time);
    setTypedTime(null);
    if (time !== value.reminderTime) change(() => ({ reminderTime: time }));
  };

  return (
    <View style={{ gap: theme.spacing.lg }}>
      {reminders && primer.phase === 'primer' && (
        <StatePanel
          kind="empty"
          icon="notifications"
          title={t('permNotificationsTitle')}
          body={t('permNotificationsBody')}
          action={{
            label: t('permContinue'),
            // A grant schedules what is already saved; without it, applyReminders schedules nothing.
            onPress: () =>
              void primer
                .accept()
                .then(() => Promise.all([applyReminders(prefs, timeZone), syncPushDevice()]))
                .catch(() => undefined),
          }}
          secondaryAction={{ label: t('permNotNow'), onPress: () => void primer.decline() }}
        />
      )}
      {reminders && primer.phase === 'manual' && (
        <StatePanel
          kind="unauthorized"
          title={t('permNotificationsOffTitle')}
          body={t('setNotificationsBlocked')}
          action={{ label: t('permOpenSettings'), onPress: () => void gateway.openSettings() }}
        />
      )}
      <SettingsGroup>
        <SwitchRow
          icon="fitness_center"
          title={t('setWorkoutReminder')}
          value={reminders}
          onChange={toggleReminders}
        />
      </SettingsGroup>
      {reminders && (
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="label" tone="muted">
            {t('setReminderDays')}
          </AppText>
          <View
            accessibilityLabel={t('setReminderDays')}
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
          >
            {WEEK.map((day) => (
              <CheckChip
                key={day}
                label={weekdayName(dayDate(day), 'short')}
                checked={days.includes(day)}
                onPress={() => toggleDay(day)}
              />
            ))}
          </View>
          {days.length === 0 && <AppText tone="accent">{t('setReminderNoDays')}</AppText>}
          <Field
            label={t('setReminderTime')}
            value={typedTime ?? value.reminderTime}
            onChangeText={changeTime}
            onBlur={() => setTimeError(typedTime !== null)}
            inputMode="numeric"
            maxLength={5}
          />
          {timeError && <StatusLine text={t('setReminderTimeInvalid')} tone="error" />}
        </View>
      )}
      <SettingsGroup>
        <SwitchRow
          icon="timer"
          title={t('setRestTimerAlert')}
          supporting={t('setRestTimerAlertSub')}
          value={notifications.restTimer}
          onChange={(restTimer) => toggle({ restTimer })}
        />
        <SwitchRow
          icon="notifications"
          title={t('setGymUpdates')}
          supporting={t('setGymUpdatesSub')}
          value={notifications.gymUpdates}
          onChange={(gymUpdates) => toggle({ gymUpdates })}
        />
      </SettingsGroup>
      <AppText tone="muted">{t('setNotificationsNote')}</AppText>
      <SavedAsYouGo />
    </View>
  );
}
