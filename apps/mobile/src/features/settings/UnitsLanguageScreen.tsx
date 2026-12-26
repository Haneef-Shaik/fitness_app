import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import type { Profile } from '@/data/types';
import { LANGUAGE_NAMES, SUPPORTED_LOCALES, setCurrentLocale, t, unitLabel } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Header, Screen } from '@/ui';
import { failureKind, savePreferences } from './account-api';
import { NO_STATUS, SavedAsYouGo, savedFoot } from './parts';
import { resyncReminders } from './reminder-sync';
import { TimeZoneField } from './TimeZoneField';
import { useInstantSave } from './use-instant-save';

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
  // What the server took when this phone could not keep its copy: shown over the old copy, which the next save writes again
  // and the next opening of the app reads from the server.
  const [accepted, setAccepted] = useState<Choices | null>(null);
  const [refusedZone, setRefusedZone] = useState<string | null>(null);
  const loaded = useMemo<Choices>(
    () => accepted ?? { weightUnit, lengthUnit, locale, timezone },
    [accepted, weightUnit, lengthUnit, locale, timezone],
  );
  const [status, setStatus] = useState(NO_STATUS);
  const { value, change } = useInstantSave(
    loaded,
    async (changes: Partial<Choices>, wanted: Choices) => {
      try {
        await savePreferences(changes);
      } catch (failure) {
        if (changes.timezone && failureKind(failure) === 'invalid')
          setRefusedZone(changes.timezone);
        throw failure;
      }
      try {
        await store.updateProfile({ ...profile, ...wanted });
        setAccepted(null);
      } catch {
        setAccepted(wanted);
      }
      if (changes.locale) setCurrentLocale(changes.locale);
      // The time zone is saved either way; reminders catch up on the next notification-settings visit.
      if (changes.timezone) await resyncReminders(changes.timezone).catch(() => undefined);
      return wanted;
    },
    setStatus,
  );
  const saveZone = (zone: string) => {
    setRefusedZone(null);
    change(() => ({ timezone: zone }));
  };

  return (
    <Screen foot={savedFoot(status)}>
      <Header title={t('setUnitsTitle')} back />
      <ChoiceRow
        label={t('setWeightUnit')}
        options={['kg', 'lb'] as const}
        value={value.weightUnit}
        onChange={(next) => change(() => ({ weightUnit: next }))}
        name={(unit) => unitLabel(unit)}
      />
      <ChoiceRow
        label={t('setLengthUnit')}
        options={['cm', 'in'] as const}
        value={value.lengthUnit}
        onChange={(next) => change(() => ({ lengthUnit: next }))}
        name={(unit) => unitLabel(unit)}
      />
      <ChoiceRow
        label={t('setLanguage')}
        options={SUPPORTED_LOCALES}
        value={value.locale}
        onChange={(next) => change(() => ({ locale: next }))}
        name={(option) => LANGUAGE_NAMES[option]}
      />
      <AppText tone="muted">{t('setLanguageNote')}</AppText>
      <TimeZoneField value={value.timezone} refused={refusedZone} onSave={saveZone} />
      <SavedAsYouGo />
    </Screen>
  );
}
