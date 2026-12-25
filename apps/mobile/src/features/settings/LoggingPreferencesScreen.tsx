import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Preferences } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useKeepAwakePreference } from '@/features/training/logger/use-keep-awake';
import { formatMeasure, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Header, Screen } from '@/ui';
import { loadPreferences, savePreferences } from './account-api';
import {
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
import { useInstantSave } from './use-instant-save';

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

/** K-04: which effort fields the logger shows, the default rest, sounds and vibration (update_preferences_v1 keys), each saved as it is changed. */
export function LoggingPreferencesScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadPreferences);
  const [status, setStatus] = useState(NO_STATUS);
  return (
    <Screen foot={savedFoot(status)}>
      <Header title={t('setLoggingTitle')} back />
      <KeepAwakeSetting />
      <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setLoggingTitle')}>
        {(prefs) => <LoggingForm prefs={prefs} onSaved={remote.replace} report={setStatus} />}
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
  report,
}: {
  prefs: Preferences;
  onSaved: (next: Preferences) => void;
  report: (status: ActionStatus) => void;
}) {
  const { theme } = useTheme();
  const loaded = useMemo(() => draftFrom(prefs), [prefs]);
  const settings = useInstantSave(
    loaded,
    async ({ loggerFields, ...changes }: Partial<Draft>) => {
      const saved = await savePreferences({
        ...changes,
        ...(loggerFields ? { loggerFields: [...loggerFields] } : {}),
      });
      onSaved(saved);
      return draftFrom(saved);
    },
    report,
  );
  const { value: draft } = settings;
  const effort = (field: 'rpe' | 'rir') => (on: boolean) =>
    settings.change((now) => ({ loggerFields: withField(now.loggerFields, field, on) }));

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <SettingsGroup>
        <SwitchRow
          icon="monitoring"
          title={t('setShowRpe')}
          supporting={t('setShowRpeSub')}
          value={draft.loggerFields.includes('rpe')}
          onChange={effort('rpe')}
        />
        <SwitchRow
          icon="monitoring"
          title={t('setShowRir')}
          supporting={t('setShowRirSub')}
          value={draft.loggerFields.includes('rir')}
          onChange={effort('rir')}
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
              onPress={() => settings.change(() => ({ restSeconds: seconds }))}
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
          onChange={(sound) => settings.change(() => ({ sound }))}
        />
        <SwitchRow
          icon="bolt"
          title={t('setHaptics')}
          supporting={t('setHapticsSub')}
          value={draft.haptics}
          onChange={(haptics) => settings.change(() => ({ haptics }))}
        />
      </SettingsGroup>
      <SavedAsYouGo />
    </View>
  );
}
