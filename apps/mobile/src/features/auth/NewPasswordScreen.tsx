import { useState } from 'react';
import { requireBackend } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { AppButton, AppText } from '@/ui';
import { AuthFrame, ErrorLine, PasswordField, StrengthMeter } from './AuthParts';
import { authFailureKey, passwordProblem } from './auth-rules';

/** A-05b: opened from the reset email. The recovery link already signed the member in; this sets the new password. */
export function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matches = confirm.length > 0 && confirm === password;
  async function save() {
    if (busy) return;
    const problem = passwordProblem(password);
    if (problem) return setError(t(problem));
    if (!matches) return setError(t('authErrPasswordsDiffer'));
    setBusy(true);
    setError('');
    try {
      const { error: failure } = await requireBackend().auth.updateUser({ password });
      if (failure) throw failure;
      onDone();
    } catch (failure) {
      setError(t(authFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthFrame title={t('authNewPasswordTitle')} subtitle={t('authPasswordHelp')}>
      <PasswordField
        label={t('authNewPassword')}
        value={password}
        onChangeText={setPassword}
        newPassword
      />
      <StrengthMeter password={password} />
      <PasswordField
        label={t('authConfirmPassword')}
        value={confirm}
        onChangeText={setConfirm}
        newPassword
        onSubmit={() => void save()}
      />
      {confirm.length > 0 && (
        <AppText tone={matches ? 'accent' : 'muted'} accessibilityLiveRegion="polite">
          {t(matches ? 'authPasswordsMatch' : 'authPasswordsDiffer')}
        </AppText>
      )}
      <ErrorLine message={error} />
      <AppButton label={t('authSaveAndLogin')} loading={busy} onPress={() => void save()} />
      {/* The link signed the member in; leaving without a new password is a sign-out, not a way into the app. */}
      <AppButton
        label={t('authBackToLogin')}
        variant="outline"
        disabled={busy}
        onPress={() => void requireBackend().auth.signOut()}
      />
    </AuthFrame>
  );
}
