import { Switch, View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, Card, Header, Screen } from '@/ui';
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
      {saveFailed && <Banner kind="error" message={t('customizeSaveFailed')} />}
      <Card>
        {BODY_FIELDS.map((field) => (
          <View
            key={field}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: theme.dimensions.touchTarget,
            }}
          >
            <AppText style={{ flex: 1 }}>{fieldName(field)}</AppText>
            <Switch
              accessibilityLabel={tf('bodyTrack', { field: fieldName(field) })}
              value={fields.includes(field)}
              trackColor={{
                true: theme.colors.primaryContainer,
                false: theme.colors.surfaceHighest,
              }}
              thumbColor={theme.colors.onSurface}
              onValueChange={(on) => {
                void save(BODY_FIELDS.filter((f) => (f === field ? on : fields.includes(f))));
              }}
            />
          </View>
        ))}
      </Card>
    </Screen>
  );
}
