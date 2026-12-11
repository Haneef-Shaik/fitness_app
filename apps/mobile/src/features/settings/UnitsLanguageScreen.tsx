import { useState } from 'react';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import type { Profile } from '@/data/types';
import {
  LANGUAGE_NAMES,
  SUPPORTED_LOCALES,
  setCurrentLocale,
  t,
  tf,
  unitLabel,
  type Locale,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, Field, Header, Screen } from '@/ui';
import { failureKind, savePreferences } from './account-api';
import { Eyebrow, StatusLine, saveFailureText } from './parts';
import { resyncReminders } from './reminder-sync';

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

/** K-03: units, app language and time zone, saved together through update_preferences_v1. */
export function UnitsLanguageScreen() {
  const { profile, store } = useMember();
  const [weightUnit, setWeightUnit] = useState<Profile['weightUnit']>(profile.weightUnit);
  const [lengthUnit, setLengthUnit] = useState<Profile['lengthUnit']>(profile.lengthUnit);
  const [locale, setLocale] = useState<Locale>(profile.locale);
  const [zone, setZone] = useState(profile.timezone);
  const [status, setStatus] = useState<{ text: string; tone: 'default' | 'error' }>({
    text: '',
    tone: 'default',
  });
  const [busy, setBusy] = useState(false);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  async function save() {
    const timezone = zone.trim();
    if (!isTimeZone(timezone)) {
      setStatus({ text: t('setZoneInvalid'), tone: 'error' });
      return;
    }
    setBusy(true);
    setStatus({ text: '', tone: 'default' });
    try {
      await savePreferences({ locale, weightUnit, lengthUnit, timezone });
      await store.updateProfile({ ...profile, locale, weightUnit, lengthUnit, timezone });
      setCurrentLocale(locale);
      if (timezone !== profile.timezone) {
        // The preferences are saved either way; reminders catch up on the next notification-settings visit.
        await resyncReminders(timezone).catch(() => undefined);
      }
      setStatus({ text: t('setSaved'), tone: 'default' });
    } catch (failure) {
      setStatus({ text: saveFailureText(failureKind(failure)), tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('setUnitsTitle')} back />
      <Eyebrow>{t('setEyebrowPrefs')}</Eyebrow>
      <ChoiceRow
        label={t('setWeightUnit')}
        options={['kg', 'lb'] as const}
        value={weightUnit}
        onChange={setWeightUnit}
        name={(unit) => unitLabel(unit)}
      />
      <ChoiceRow
        label={t('setLengthUnit')}
        options={['cm', 'in'] as const}
        value={lengthUnit}
        onChange={setLengthUnit}
        name={(unit) => unitLabel(unit)}
      />
      <ChoiceRow
        label={t('setLanguage')}
        options={SUPPORTED_LOCALES}
        value={locale}
        onChange={setLocale}
        name={(option) => LANGUAGE_NAMES[option]}
      />
      <AppText tone="muted">{t('setLanguageNote')}</AppText>
      <Field
        label={t('timezoneLabel')}
        value={zone}
        onChangeText={setZone}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <AppButton
        variant="outline"
        label={tf('setUseDeviceZone', { zone: deviceZone })}
        onPress={() => setZone(deviceZone)}
      />
      <StatusLine text={status.text} tone={status.tone} />
      <AppButton label={t('setSavePreferences')} loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
