import { useState } from 'react';
import { View } from 'react-native';
import { requireBackend } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, Field } from '@/ui';
import { AuthFrame, ErrorLine, FieldIcon, PasswordField, TextLink } from './AuthParts';
import { loginFailureKey, emailProblem } from './auth-rules';
import { emailAndPassword, type ChoiceProps, type EmailProps } from './auth-screen-props';
import { MethodChoice } from './MethodChoice';
import { EmailCodeForm } from './EmailCodeForm';
import { ProviderButtons } from './ProviderButtons';

/**
 * A-04 log in: Google first, the method choice, the fields and the one lime action. "Forgot password?" is a link under the
 * password, and the route to sign up sits at the foot, so the screen has one button.
 */
export function LogInScreen({
  onForgot,
  onUnverified,
  onSignUp,
  ...props
}: EmailProps &
  ChoiceProps & { onForgot: () => void; onUnverified: () => void; onSignUp: () => void }) {
  const { method, onMethod, email, onEmail, onCode, onBack } = props;
  const { theme } = useTheme();
  const byCode = method.credential === 'code';
  return (
    <AuthFrame
      title={t(byCode ? 'authCodeLoginTitle' : 'authLoginTitle')}
      subtitle={t(byCode ? 'authCodeLoginSub' : 'authLoginSub')}
      onBack={onBack}
      compact
      footer={<TextLink label={t('authNoAccount')} onPress={onSignUp} />}
    >
      <ProviderButtons divider />
      <MethodChoice method={method} onMethod={onMethod} />
      <View style={{ gap: theme.spacing.lg }}>
        {emailAndPassword(method) ? (
          <EmailPasswordLogIn
            email={email}
            onEmail={onEmail}
            onForgot={onForgot}
            onUnverified={onUnverified}
          />
        ) : (
          <EmailCodeForm email={email} onEmail={onEmail} onCode={onCode} />
        )}
      </View>
    </AuthFrame>
  );
}

function EmailPasswordLogIn({
  email,
  onEmail,
  onForgot,
  onUnverified,
}: Pick<EmailProps, 'email' | 'onEmail'> & { onForgot: () => void; onUnverified: () => void }) {
  const { theme } = useTheme();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (busy) return; // Enter may be pressed twice while the first try is on its way
    const problem = emailProblem(email);
    if (problem || !password) return setError(t(problem ?? 'authErrBadLogin'));
    setBusy(true);
    setError('');
    try {
      const { error: failure } = await requireBackend().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (failure) throw failure;
    } catch (failure) {
      if ((failure as { code?: unknown }).code === 'email_not_confirmed') return onUnverified();
      setError(t(loginFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Field
        label={t('authEmail')}
        value={email}
        onChangeText={onEmail}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        leading={<FieldIcon name="mail" />}
      />
      <View style={{ gap: theme.spacing.xs }}>
        <PasswordField
          label={t('authPassword')}
          value={password}
          onChangeText={setPassword}
          onSubmit={() => void submit()}
        />
        <TextLink label={t('authForgot')} onPress={onForgot} align="end" />
      </View>
      <ErrorLine message={error} />
      <AppButton label={t('authLoginAction')} loading={busy} onPress={() => void submit()} />
    </>
  );
}
