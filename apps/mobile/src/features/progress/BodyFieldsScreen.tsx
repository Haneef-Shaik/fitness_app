import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { SwitchRow } from '@/features/settings/parts';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, Header, Screen } from '@/ui';
import { BODY_FIELDS } from './body-model';
import { fieldName } from './body-text';
import { useBodyFields } from './use-body-fields';

/**
 * I-06 the fields to track. Custom fields (PRD 11.1: named, unit, reorder, archive) need definitions the backend does
 * not hold yet (MB-6 left them out), so only the default fields can be switched on and off here.
 */
export function BodyFieldsScreen() {
  const { profile } = useMember();
  const { theme } = useTheme();
  const { value: fields, save, saveFailed } = useBodyFields(profile.id);
  return (
    <Screen>
      <Header title={t('bodyFieldsTitle')} back />
      <AppText tone="muted">{t('bodyFieldsIntro')}</AppText>
      {saveFailed && <Banner kind="error" message={t('bodyFieldsSaveFailed')} />}
      <View style={{ gap: theme.spacing.sm }}>
        {BODY_FIELDS.map((field) => (
          <SwitchRow
            key={field}
            title={fieldName(field)}
            value={fields.includes(field)}
            onChange={(on) => {
              void save(BODY_FIELDS.filter((f) => (f === field ? on : fields.includes(f))));
            }}
          />
        ))}
      </View>
    </Screen>
  );
}
