import { useState } from 'react';
import { View } from 'react-native';
import { requireBackend } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field } from '@/ui';
import { AuthFrame, ErrorLine, FieldIcon, PasswordField, TextLink } from './AuthParts';
import { authFailureKey, emailProblem, passwordProblem } from './auth-rules';
import {
  authRedirectTo,
  emailAndPassword,
  type ChoiceProps,
  type EmailProps,
} from './auth-screen-props';
import { MethodChoice } from './MethodChoice';
import { EmailCodeForm } from './EmailCodeForm';
import { ProviderButtons } from './ProviderButtons';

/**
 * A-03 sign up: Google first (one tap, then the "or" line), the method choice, the fields of the chosen method and the one
 * lime action; the route to log in sits at the foot. The answer is the same for a new and an existing address (PRD 5.1).
 */
export function SignUpScreen({
  onSent,
  onLogin,
  ...props
}: EmailProps & ChoiceProps & { onSent: () => void; onLogin: () => void }) {
  const { method, onMethod, email, onEmail, onCode, onBack } = props;
  const { theme } = useTheme();
  const byCode = method.credential === 'code';
  return (
    <AuthFrame
      title={t(byCode ? 'authCodeCreateTitle' : 'authCreateTitle')}
      subtitle={t(byCode ? 'authCodeCreateSub' : 'authCreateSub')}
      onBack={onBack}
      compact
      footer={<TextLink label={t('authHaveAccount')} onPress={onLogin} />}
    >
      <ProviderButtons divider />
      <MethodChoice method={method} onMethod={onMethod} />
      <View style={{ gap: theme.spacing.lg }}>
        {emailAndPassword(method) ? (
          <EmailPasswordSignUp email={email} onEmail={onEmail} onSent={onSent} />
        ) : (
          <EmailCodeForm email={email} onEmail={onEmail} onCode={onCode} />
        )}
      </View>
      <AppText tone="muted" variant="caption">
        {t('authNoticeNext')}
      </AppText>
    </AuthFrame>
  );
}

function EmailPasswordSignUp({
  email,
  onEmail,
  onSent,
}: Pick<EmailProps, 'email' | 'onEmail'> & { onSent: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Said on the field it is about, once the member has asked to go on, and gone as soon as that field is right.
  const [asked, setAsked] = useState(false);
  const emailIssue = asked ? emailProblem(email) : null;
  const passwordIssue = asked ? passwordProblem(password) : null;
  async function submit() {
    if (busy) return;
    setAsked(true);
    setError('');
    if (emailProblem(email) ?? passwordProblem(password)) return;
    setBusy(true);
    try {
      const { error: failure } = await requireBackend().auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: authRedirectTo() },
      });
      if (failure) throw failure;
      // The answer is the same for a new and an existing address (PRD 5.1): the verify screen never says which.
      onSent();
    } catch (failure) {
      setError(t(authFailureKey(failure)));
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
        {...(emailIssue ? { error: t(emailIssue) } : {})}
      />
      <PasswordField
        label={t('authPassword')}
        value={password}
        onChangeText={setPassword}
        newPassword
        onSubmit={() => void submit()}
        {...(passwordIssue ? { error: t(passwordIssue) } : {})}
      />
      <AppText tone="muted" variant="caption">
        {t('authPasswordHelp')}
      </AppText>
      <ErrorLine message={error} />
      <AppButton label={t('authCreateAction')} loading={busy} onPress={() => void submit()} />
    </>
  );
}
