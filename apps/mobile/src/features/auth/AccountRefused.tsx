import { t } from '@/lib/i18n';
import { AppButton } from '@/ui';
import { AuthFrame } from './AuthParts';

/** Shown once after the server took the account back (deleted, disabled or revoked, D17): why the app signed out. */
export function AccountRefused({ onContinue }: { onContinue: () => void }) {
  return (
    <AuthFrame title={t('authRefusedTitle')} subtitle={t('authRefusedBody')}>
      <AppButton label={t('authRefusedAction')} onPress={onContinue} />
    </AuthFrame>
  );
}
