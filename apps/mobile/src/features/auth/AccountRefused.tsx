import { t } from '@/lib/i18n';
import { AppButton } from '@/ui';
import { AuthFrame } from './AuthParts';

/**
 * Shown once after the server took the account back: why the app signed out. A disabled or revoked sign-in may be let back
 * in, so it is asked to sign in again (D17); an erased account is told it is gone, in those words (PL-11). A notice told
 * `later` may be read by someone else who now has the phone, so it never calls the account theirs.
 */
export function AccountRefused({
  erased = false,
  later = false,
  onContinue,
}: {
  erased?: boolean;
  later?: boolean;
  onContinue: () => void;
}) {
  const [title, body, action] = !erased
    ? (['authRefusedTitle', 'authRefusedBody', 'authRefusedAction'] as const)
    : later
      ? (['authErasedLaterTitle', 'authErasedLaterBody', 'authErasedAction'] as const)
      : (['authErasedTitle', 'authErasedBody', 'authErasedAction'] as const);
  return (
    <AuthFrame title={t(title)} subtitle={t(body)}>
      <AppButton label={t(action)} onPress={onContinue} />
    </AuthFrame>
  );
}
