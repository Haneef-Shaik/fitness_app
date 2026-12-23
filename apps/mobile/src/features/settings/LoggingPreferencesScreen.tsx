import { useState } from 'react';
import { View } from 'react-native';
import type { Preferences } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useKeepAwakePreference } from '@/features/training/logger/use-keep-awake';
import { formatMeasure, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, Header, Screen } from '@/ui';
import { failureKind, loadPreferences, savePreferences } from './account-api';
import {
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

/** The logger's rest when an exercise has no planned rest (member-store UNPLANNED_REST_SECONDS). */
export const DEFAULT_REST_SECONDS = 90;
export const REST_CHOICES = [30, 60, 90, 120, 180, 300] as const;

export function restLabel(seconds: number): string {
  return seconds % 60 === 0 ? formatMeasure(seconds / 60, 'min') : formatMeasure(seconds, 's');
}

interface Draft {
  readonly loggerFields: NonNullable<Preferences['loggerFields']>;
  readonly restSeconds: number;
  readonly sound: boolean;
  readonly haptics: boolean;
}

const draftFrom = (prefs: Preferences): Draft => ({
  loggerFields: prefs.loggerFields ?? [],
  restSeconds: prefs.restSeconds ?? DEFAULT_REST_SECONDS,
  sound: prefs.sound ?? true,
  haptics: prefs.haptics ?? true,
});

function withField(
  fields: Draft['loggerFields'],
  field: 'rpe' | 'rir',
  on: boolean,
): Draft['loggerFields'] {
  const rest = fields.filter((f) => f !== field);
  return on ? [...rest, field] : rest;
}

/** K-04: which effort fields the logger shows, the default rest, sounds and haptics (update_preferences_v1 keys). */
export function LoggingPreferencesScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadPreferences);
  return (
    <Screen>
      <Header title={t('setLoggingTitle')} back />
      <KeepAwakeSetting />
      <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setLoggingTitle')}>
        {(prefs) => <LoggingForm prefs={prefs} onSaved={remote.replace} />}
      </RemoteView>
    </Screen>
  );
}

/** AP-5: a setting of this phone, so it applies at once and works offline, apart from the saved account preferences. */
function KeepAwakeSetting() {
  const keepAwake = useKeepAwakePreference();
  return (
    <>
      <SettingsGroup>
        <SwitchRow
          icon="bolt"
          title={t('setKeepAwake')}
          supporting={t('setKeepAwakeSub')}
          value={keepAwake.value}
          onChange={(on) => void keepAwake.save(on)}
        />
      </SettingsGroup>
      {keepAwake.saveFailed && <StatusLine text={t('setKeepAwakeNotSaved')} tone="error" />}
    </>
  );
}

function LoggingForm({
  prefs,
  onSaved,
}: {
  prefs: Preferences;
  onSaved: (next: Preferences) => void;
}) {
  const { theme } = useTheme();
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

  async function save() {
    setBusy(true);
    try {
      const sent = draft;
      const saved = await savePreferences({ ...sent, loggerFields: [...sent.loggerFields] });
      // An edit made while the save was on its way stays in the form, unsaved.
      setEdited((current) => (current === sent ? null : current));
      onSaved(saved);
      setStatus({ text: t('setSaved'), tone: 'default' });
    } catch (failure) {
      setStatus(failedStatus(saveFailureText(failureKind(failure))));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <SettingsGroup>
        <SwitchRow
          icon="monitoring"
          title={t('setShowRpe')}
          supporting={t('setShowRpeSub')}
          value={draft.loggerFields.includes('rpe')}
          onChange={(on) => edit({ loggerFields: withField(draft.loggerFields, 'rpe', on) })}
        />
        <SwitchRow
          icon="monitoring"
          title={t('setShowRir')}
          supporting={t('setShowRirSub')}
          value={draft.loggerFields.includes('rir')}
          onChange={(on) => edit({ loggerFields: withField(draft.loggerFields, 'rir', on) })}
        />
      </SettingsGroup>
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="titleMedium">{t('setDefaultRest')}</AppText>
        <AppText tone="muted">{t('setDefaultRestSub')}</AppText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('setDefaultRest')}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
        >
          {REST_CHOICES.map((seconds) => (
            <Choice
              key={seconds}
              label={restLabel(seconds)}
              selected={draft.restSeconds === seconds}
              onPress={() => edit({ restSeconds: seconds })}
            />
          ))}
        </View>
      </View>
      <SettingsGroup>
        <SwitchRow
          icon="timer"
          title={t('setSounds')}
          supporting={t('setSoundsSub')}
          value={draft.sound}
          onChange={(sound) => edit({ sound })}
        />
        <SwitchRow
          icon="bolt"
          title={t('setHaptics')}
          supporting={t('setHapticsSub')}
          value={draft.haptics}
          onChange={(haptics) => edit({ haptics })}
        />
      </SettingsGroup>
      <StatusLine text={status.text} tone={status.tone} reference={status.reference} />
      <AppButton label={t('setSavePreferences')} loading={busy} onPress={() => void save()} />
    </View>
  );
}
