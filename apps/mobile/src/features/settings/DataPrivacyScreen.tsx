import { useRouter } from 'expo-router';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, Screen } from '@/ui';
import { Eyebrow } from './parts';

/** K-07: what an export holds, what the gym can see, and the way to export or delete (PRD 22.3, 16.1). */
export function DataPrivacyScreen() {
  const router = useRouter();
  return (
    <Screen>
      <Header title={t('setPrivacyTitle')} back />
      <Eyebrow>{t('setEyebrowPrivacy')}</Eyebrow>
      <Card>
        <AppText variant="titleMedium">{t('setExportCardTitle')}</AppText>
        <AppText tone="muted">{t('setExportCardBody')}</AppText>
      </Card>
      <Card>
        <AppText variant="titleMedium">{t('setGymCardTitle')}</AppText>
        <AppText tone="muted">{t('setGymCardBody')}</AppText>
      </Card>
      <AppButton label={t('setOpenExports')} onPress={() => router.push('/account-exports')} />
      <AppButton
        label={t('setDeleteAccount')}
        variant="secondary"
        onPress={() => router.push('/account-delete')}
      />
    </Screen>
  );
}
