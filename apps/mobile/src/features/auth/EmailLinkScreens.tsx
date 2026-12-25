import { useState } from 'react';
import { requireBackend } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { AppButton, Field } from '@/ui';
import { AuthFrame, ErrorLine, NoteCard } from './AuthParts';
import { authFailureKey, emailProblem } from './auth-rules';
import { authRedirectTo, type EmailProps } from './auth-screen-props';
import { CodeEntry } from './CodeEntry';
import { SIGNUP_CODE_LIFE_SECONDS } from './code-rules';

// The screens around an email link: the reset request (A-05a) and its sent state, and verify email (A-06).

export function ResetRequest({
  email,
  onEmail,
  sent,
  onSent,
  onBack,
}: EmailProps & { sent: boolean; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    const problem = emailProblem(email);
    if (problem) return setError(t(problem));
    setBusy(true);
    setError('');
    try {
      const { error: failure } = await requireBackend().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: authRedirectTo(),
      });
      if (failure) throw failure;
      onSent(); // the same answer whether or not the address has an account (PRD 5.1)
    } catch (failure) {
      setError(t(authFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <AuthFrame title={t('authResetSentTitle')} subtitle={t('authResetSentBody')} onBack={onBack}>
        <NoteCard title={t('authResetNoMailTitle')} body={t('authResetNoMailBody')} />
        <ErrorLine message={error} />
        <AppButton
          label={t('authResend')}
          loading={busy}
          variant="secondary"
          onPress={() => void submit()}
        />
        <AppButton label={t('authBackToLogin')} variant="outline" onPress={onBack} />
      </AuthFrame>
    );
  return (
    <AuthFrame title={t('authResetTitle')} subtitle={t('authResetBody')} onBack={onBack}>
      <Field
        label={t('authEmail')}
        value={email}
        onChangeText={onEmail}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
      />
      <ErrorLine message={error} />
      <AppButton label={t('authResetSend')} loading={busy} onPress={() => void submit()} />
    </AuthFrame>
  );
}

/**
 * A-06: confirm the address of a new account. The email holds a code and a link, and either one works, so the code can be typed
 * here when the mail is read on another device. The answer is the same whether or not the address already had an account.
 */
export function VerifyEmail({
  email,
  sent = true,
  onChangeEmail,
}: {
  email: string;
  /** False from a log-in with an address never confirmed: nothing was emailed on the way here. */
  sent?: boolean;
  onChangeEmail: () => void;
}) {
  const address = email.trim();
  async function resend() {
    const { error } = await requireBackend().auth.resend({
      type: 'signup',
      email: address,
      options: { emailRedirectTo: authRedirectTo() },
    });
    if (error) throw error;
  }
  return (
    <CodeEntry
      target={{ kind: 'email', email: address }}
      onChange={onChangeEmail}
      onResend={resend}
      sent={sent}
      lifeSeconds={SIGNUP_CODE_LIFE_SECONDS}
      copy={{
        titleKey: 'authVerifyTitle',
        bodyKey: 'authVerifyBody',
        unsentKey: 'authVerifyUnsent',
        resendKey: 'authResend',
        resentKey: 'authResent',
      }}
    />
  );
}
