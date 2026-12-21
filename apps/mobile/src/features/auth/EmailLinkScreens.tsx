import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { requireBackend } from '@/lib/supabase';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Icon } from '@/ui';
import { AuthFrame, ErrorLine, NoteCard } from './AuthParts';
import { authFailureKey, emailProblem } from './auth-rules';
import { authRedirectTo, type EmailProps } from './auth-screen-props';
import { RESEND_SECONDS } from './code-rules';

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

export function VerifyEmail({
  email,
  onChangeEmail,
}: {
  email: string;
  onChangeEmail: () => void;
}) {
  const { theme } = useTheme();
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((current) => current - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  async function resend() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { error: failure } = await requireBackend().auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: authRedirectTo() },
      });
      if (failure) throw failure;
      setMessage(t('authResent'));
      setSeconds(RESEND_SECONDS);
    } catch (failure) {
      setError(t(authFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthFrame
      title={t('authVerifyTitle')}
      subtitle={tf('authVerifyBody', { email: email.trim() })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <Icon name="schedule" role="onSurfaceVariant" />
        <AppText tone="muted">{t('authVerifyChecking')}</AppText>
      </View>
      <ErrorLine message={error} />
      {!!message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
      <AppButton
        label={seconds > 0 ? tf('authResendIn', { seconds }) : t('authResend')}
        variant="secondary"
        disabled={seconds > 0}
        loading={busy}
        onPress={() => void resend()}
      />
      <AppButton label={t('authChangeEmail')} variant="outline" onPress={onChangeEmail} />
    </AuthFrame>
  );
}
