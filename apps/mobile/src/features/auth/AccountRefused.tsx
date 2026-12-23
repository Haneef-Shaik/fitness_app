import { t } from '@/lib/i18n';
import { AppButton } from '@/ui';
import { AuthFrame } from './AuthParts';

/**
 * Shown once after the server took the account back: why the app signed out. A disabled or revoked sign-in may be let back
 * in, so it is asked to sign in again (D17); an erased account is told it is gone, in those words (PL-11).
 */
export function AccountRefused({
  erased = false,
  onContinue,
}: {
  erased?: boolean;
  onContinue: () => void;
}) {
  return (
    <AuthFrame
      title={t(erased ? 'authErasedTitle' : 'authRefusedTitle')}
      subtitle={t(erased ? 'authErasedBody' : 'authRefusedBody')}
    >
      <AppButton
        label={t(erased ? 'authErasedAction' : 'authRefusedAction')}
        onPress={onContinue}
      />
    </AuthFrame>
  );
}
