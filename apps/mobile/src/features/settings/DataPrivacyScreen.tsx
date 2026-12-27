import { useRouter } from 'expo-router';
import { PrivacyPolicyLink } from '@/features/legal/PrivacyPolicyLink';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, Screen } from '@/ui';

/** K-07: what an export holds, what the gym can see, and the way to export or delete (PRD 22.3, 16.1). */
export function DataPrivacyScreen() {
  const router = useRouter();
  return (
    <Screen>
      <Header title={t('setPrivacyTitle')} back />
      <Card>
        <AppText variant="titleMedium">{t('setExportCardTitle')}</AppText>
        <AppText tone="muted">{t('setExportCardBody')}</AppText>
        <AppButton
          label={t('setOpenExports')}
          variant="secondary"
          onPress={() => router.push('/account-exports')}
        />
      </Card>
      <Card>
        <AppText variant="titleMedium">{t('setGymCardTitle')}</AppText>
        <AppText tone="muted">{t('setGymCardBody')}</AppText>
      </Card>
      <PrivacyPolicyLink />
      <AppButton
        label={t('setDeleteAccount')}
        variant="danger"
        onPress={() => router.push('/account-delete')}
      />
    </Screen>
  );
}
