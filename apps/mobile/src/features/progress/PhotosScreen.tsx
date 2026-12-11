import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Header, Icon, Screen, StatePanel } from '@/ui';

/**
 * I-05 progress photos. Photos are private to the member and never shared with a gym. Reading and adding them needs a
 * photo store the app does not have yet, so the screen states that plainly and shows no sample photos.
 */
export function PhotosScreen() {
  const { theme } = useTheme();
  return (
    <Screen>
      <Header title={t('photosTitle')} back />
      <Card>
        <View style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'center' }}>
          <Icon name="lock" role="onSurfaceVariant" size={theme.dimensions.icon} />
          <View style={{ flex: 1, gap: theme.spacing.xs }}>
            <AppText variant="titleMedium">{t('photosPrivate')}</AppText>
            <AppText variant="bodyMedium" tone="muted">
              {t('photosPrivateBody')}
            </AppText>
          </View>
        </View>
      </Card>
      <StatePanel
        kind="empty"
        icon="photo_camera"
        title={t('photosEmpty')}
        body={t('photosEmptyBody')}
      />
    </Screen>
  );
}
