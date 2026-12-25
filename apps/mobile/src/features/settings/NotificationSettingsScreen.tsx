import { useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reminderTimeSchema, type Preferences } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, weekdayName } from '@/lib/i18n';
import { usePermissionPrimer } from '@/states/PermissionGate';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Field, Header, Screen, StatePanel } from '@/ui';
import { failureKind, loadPreferences, savePreferences } from './account-api';
import { notificationGateway } from './device-notifier';
import {
  CheckChip,
  RemoteView,
  SettingsGroup,
  NO_STATUS,
  StatusLine,
  failedStatus,
  type ActionStatus,
  SwitchRow,
  saveFailureText,
  useRemote,
} from './parts';
import { applyReminders, type ReminderOutcome } from './reminder-sync';

/** ISO weekdays, Monday 1 to Sunday 7, named from the week of Monday 14 December 2026 so labels follow the language. */
const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
const dayDate = (day: number) => `2026-12-${13 + day}`;
const DEFAULT_TIME = '07:00';

interface Draft {
  readonly reminders: boolean;
  readonly days: readonly number[];
  readonly time: string;
  readonly restTimer: boolean;
  readonly gymUpdates: boolean;
}

const draftFrom = (prefs: Preferences): Draft => ({
  reminders:
    (prefs.reminderDays?.length ?? 0) > 0 && prefs.notifications?.workoutReminders !== false,
  days: prefs.reminderDays ?? [],
  time: prefs.reminderTime ?? DEFAULT_TIME,
  restTimer: prefs.notifications?.restTimer ?? true,
  gymUpdates: prefs.notifications?.gymUpdates ?? true,
});

const OUTCOME_COPY = {
  scheduled: 'setRemindersSet',
  blocked: 'setRemindersWaiting',
  off: 'setRemindersOff',
} as const satisfies Record<ReminderOutcome, string>;

/**
 * K-06: the workout reminder (days and time), the rest-timer alert and gym messages: the notification choices
 * update_preferences_v1 keeps. There is no "missed workout" reminder (PRD 19.3).
 */
export function NotificationSettingsScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadPreferences);
  return (
    <Screen>
      <Header title={t('setNotificationsTitle')} back />
      <RemoteView
        remote={remote}
        timeZone={profile.timezone}
        loadingLabel={t('setNotificationsTitle')}
      >
        {(prefs) => (
          <NotificationForm prefs={prefs} timeZone={profile.timezone} onSaved={remote.replace} />
        )}
      </RemoteView>
    </Screen>
  );
}

function NotificationForm({
  prefs,
  timeZone,
  onSaved,
}: {
  prefs: Preferences;
  timeZone: string;
  onSaved: (next: Preferences) => void;
}) {
  const { theme } = useTheme();
  const [gateway] = useState(() => notificationGateway());
  const primer = usePermissionPrimer('notifications', gateway, AsyncStorage);
  // Edits made since the last save; null follows the loaded preferences, so a refreshed load shows through only when
  // nothing is being edited.
  const [edited, setEdited] = useState<Draft | null>(null);
  const draft = edited ?? draftFrom(prefs);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const [busy, setBusy] = useState(false);
  const edit = (next: Partial<Draft>) => {
    setStatus(NO_STATUS);
    setEdited({ ...draft, ...next });
  };
  const toggleDay = (day: number) =>
    edit({
      days: draft.days.includes(day)
        ? draft.days.filter((d) => d !== day)
        : [...draft.days, day].sort((a, b) => a - b),
    });

  async function save() {
    if (draft.reminders && draft.days.length === 0) {
      setStatus({ text: t('setReminderNoDays'), tone: 'error' });
      return;
    }
    if (!reminderTimeSchema.safeParse(draft.time).success) {
      setStatus({ text: t('setReminderTimeInvalid'), tone: 'error' });
      return;
    }
    const sent = draft;
    const update = {
      reminderDays: [...draft.days],
      reminderTime: draft.time,
      notifications: {
        workoutReminders: draft.reminders,
        restTimer: draft.restTimer,
        gymUpdates: draft.gymUpdates,
      },
    };
    setBusy(true);
    try {
      const saved = await savePreferences(update);
      // An edit made while the save was on its way stays in the form, unsaved.
      setEdited((current) => (current === sent ? null : current));
      onSaved(saved);
      // The choices are saved; if this phone cannot schedule right now, the next save or time-zone change catches up.
      const outcome = await applyReminders(update, timeZone).catch(() => null);
      setStatus({ text: outcome ? t(OUTCOME_COPY[outcome]) : t('setSaved'), tone: 'default' });
    } catch (failure) {
      setStatus(failedStatus(saveFailureText(failureKind(failure))));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      {draft.reminders && primer.phase === 'primer' && (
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
                .then(() => applyReminders(prefs, timeZone))
                .catch(() => undefined),
          }}
          secondaryAction={{ label: t('permNotNow'), onPress: () => void primer.decline() }}
        />
      )}
      {draft.reminders && primer.phase === 'manual' && (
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
          value={draft.reminders}
          onChange={(reminders) => edit({ reminders })}
        />
      </SettingsGroup>
      {draft.reminders && (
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
                checked={draft.days.includes(day)}
                onPress={() => toggleDay(day)}
              />
            ))}
          </View>
          <Field
            label={t('setReminderTime')}
            value={draft.time}
            onChangeText={(time) => edit({ time: time.trim() })}
            inputMode="numeric"
            maxLength={5}
          />
        </View>
      )}
      <SettingsGroup>
        <SwitchRow
          icon="timer"
          title={t('setRestTimerAlert')}
          supporting={t('setRestTimerAlertSub')}
          value={draft.restTimer}
          onChange={(restTimer) => edit({ restTimer })}
        />
        <SwitchRow
          icon="notifications"
          title={t('setGymUpdates')}
          supporting={t('setGymUpdatesSub')}
          value={draft.gymUpdates}
          onChange={(gymUpdates) => edit({ gymUpdates })}
        />
      </SettingsGroup>
      <AppText tone="muted">{t('setNotificationsNote')}</AppText>
      {edited !== null && <Banner kind="info" message={t('setUnsaved')} />}
      <StatusLine text={status.text} tone={status.tone} reference={status.reference} />
      <AppButton label={t('setSavePreferences')} loading={busy} onPress={() => void save()} />
    </View>
  );
}
