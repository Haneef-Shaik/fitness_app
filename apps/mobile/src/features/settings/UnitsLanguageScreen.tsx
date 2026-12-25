import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import type { Profile } from '@/data/types';
import { LANGUAGE_NAMES, SUPPORTED_LOCALES, setCurrentLocale, t, tf, unitLabel } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, Field, Header, Screen } from '@/ui';
import { savePreferences } from './account-api';
import { SavedAsYouGo, StatusLine } from './parts';
import { resyncReminders } from './reminder-sync';
import { sameTimeZone } from './time-zone';
import { useInstantSave } from './use-instant-save';

export function isTimeZone(zone: string): boolean {
  if (!zone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function ChoiceRow<T extends string>({
  label,
  options,
  value,
  onChange,
  name,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  name: (option: T) => string;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="label" tone="muted">
        {label}
      </AppText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {options.map((option) => (
          <Choice
            key={option}
            label={name(option)}
            selected={value === option}
            onPress={() => onChange(option)}
          />
        ))}
      </View>
    </View>
  );
}

type Choices = Pick<Profile, 'weightUnit' | 'lengthUnit' | 'locale' | 'timezone'>;

/** K-03: units, app language and time zone, each saved through update_preferences_v1 as it is changed. */
export function UnitsLanguageScreen() {
  const { profile, store } = useMember();
  const { weightUnit, lengthUnit, locale, timezone } = profile;
  const loaded = useMemo<Choices>(
    () => ({ weightUnit, lengthUnit, locale, timezone }),
    [weightUnit, lengthUnit, locale, timezone],
  );
  const settings = useInstantSave(loaded, async (changes: Partial<Choices>, wanted: Choices) => {
    await savePreferences(changes);
    await store.updateProfile({ ...profile, ...wanted });
    if (changes.locale) setCurrentLocale(changes.locale);
    // The time zone is saved either way; reminders catch up on the next notification-settings visit.
    if (changes.timezone) await resyncReminders(changes.timezone).catch(() => undefined);
    return wanted;
  });
  const { value, status } = settings;
  // What is typed while it is not a time zone yet; null follows the saved one.
  const [typed, setTyped] = useState<string | null>(null);
  const [zoneError, setZoneError] = useState(false);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const changeZone = (text: string) => {
    const zone = text.trim();
    setZoneError(false);
    if (!isTimeZone(zone)) return setTyped(text);
    setTyped(null);
    if (zone !== value.timezone) settings.change(() => ({ timezone: zone }));
  };

  return (
    <Screen>
      <Header title={t('setUnitsTitle')} back />
      <ChoiceRow
        label={t('setWeightUnit')}
        options={['kg', 'lb'] as const}
        value={value.weightUnit}
        onChange={(next) => settings.change(() => ({ weightUnit: next }))}
        name={(unit) => unitLabel(unit)}
      />
      <ChoiceRow
        label={t('setLengthUnit')}
        options={['cm', 'in'] as const}
        value={value.lengthUnit}
        onChange={(next) => settings.change(() => ({ lengthUnit: next }))}
        name={(unit) => unitLabel(unit)}
      />
      <ChoiceRow
        label={t('setLanguage')}
        options={SUPPORTED_LOCALES}
        value={value.locale}
        onChange={(next) => settings.change(() => ({ locale: next }))}
        name={(option) => LANGUAGE_NAMES[option]}
      />
      <AppText tone="muted">{t('setLanguageNote')}</AppText>
      <Field
        label={t('timezoneLabel')}
        value={typed ?? value.timezone}
        onChangeText={changeZone}
        onBlur={() => setZoneError(typed !== null)}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {zoneError && <StatusLine text={t('setZoneInvalid')} tone="error" />}
      {!sameTimeZone((typed ?? value.timezone).trim(), deviceZone) && (
        <AppButton
          variant="outline"
          label={tf('setUseDeviceZone', { zone: deviceZone })}
          onPress={() => changeZone(deviceZone)}
        />
      )}
      <SavedAsYouGo status={status} />
    </Screen>
  );
}
