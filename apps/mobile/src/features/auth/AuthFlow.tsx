import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Linking from 'expo-linking';
import { AUTH_CALLBACK_PATH } from '@/lib/auth-callback';
import { backendConfigured, requireBackend } from '@/lib/supabase';
import { LANGUAGE_NAMES, getCurrentLocale, setCurrentLocale, t, tf, useLocale } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Icon, ShapeBadge } from '@/ui';
import { AuthFrame, ErrorLine, NoteCard, PasswordField } from './AuthParts';
import { authFailureKey, emailProblem, passwordProblem } from './auth-rules';
import { RESEND_SECONDS } from './code-rules';
import {
  providerConfiguration,
  providerFailureKey,
  providerOutcomeKey,
  signInWithProvider,
} from './provider-sign-in';
import type { CodeTarget } from './auth-requests';
import { CodeEntry, type CodeNotice } from './CodeEntry';
import { DEFAULT_METHOD, MethodChoice, type Method } from './MethodChoice';
import { PhoneCodeForm } from './PhoneCodeForm';
import type { SocialProvider } from '@/data/identity-providers';

type Mode = 'welcome' | 'signup' | 'login' | 'reset' | 'reset_sent' | 'verify' | 'code';
export { RESEND_SECONDS };

/**
 * The signed-out screens: welcome (A-02), sign up (A-03), log in (A-04), reset request (A-05a), verify email (A-06) and, for
 * the other methods of D24, the phone number (A-11) and the code (A-12). The chosen method and what was typed survive moving
 * between sign up, log in and the code screen.
 */
export function AuthFlow() {
  useLocale();
  const [mode, setMode] = useState<Mode>('welcome');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<Method>(DEFAULT_METHOD);
  const [target, setTarget] = useState<CodeTarget | null>(null);
  const [origin, setOrigin] = useState<'signup' | 'login'>('signup');
  const [notice, setNotice] = useState<CodeNotice | undefined>();
  const go = (next: Mode) => setMode(next);
  const choice = { method, onMethod: setMethod, phone, onPhone: setPhone };
  const openCode = (from: 'signup' | 'login') => (next: CodeTarget, why?: CodeNotice) => {
    setOrigin(from);
    setTarget(next);
    setNotice(why);
    go('code');
  };
  switch (mode) {
    case 'welcome':
      return <Welcome onSignUp={() => go('signup')} onLogin={() => go('login')} />;
    case 'signup':
      return (
        <SignUp
          email={email}
          onEmail={setEmail}
          {...choice}
          onCode={openCode('signup')}
          onBack={() => go('welcome')}
          onSent={() => go('verify')}
          onLogin={() => go('login')}
        />
      );
    case 'login':
      return (
        <LogIn
          email={email}
          onEmail={setEmail}
          {...choice}
          onCode={openCode('login')}
          onBack={() => go('welcome')}
          onForgot={() => go('reset')}
          onUnverified={() => go('verify')}
          onSignUp={() => go('signup')}
        />
      );
    case 'reset':
    case 'reset_sent':
      return (
        <ResetRequest
          email={email}
          onEmail={setEmail}
          sent={mode === 'reset_sent'}
          onSent={() => go('reset_sent')}
          onBack={() => go('login')}
        />
      );
    case 'verify':
      return <VerifyEmail email={email} onChangeEmail={() => go('signup')} />;
    case 'code':
      return (
        target && (
          <CodeEntry
            key={targetKey(target)}
            target={target}
            notice={notice}
            onChange={() => go(origin)}
          />
        )
      );
  }
}

const targetKey = (target: CodeTarget) => (target.kind === 'phone' ? target.phone : target.email);

const redirectTo = () => Linking.createURL(AUTH_CALLBACK_PATH);

function LanguageChip() {
  const { theme } = useTheme();
  const next = getCurrentLocale() === 'en' ? 'hi' : 'en';
  return (
    <Pressable
      onPress={() => setCurrentLocale(next)}
      accessibilityRole="button"
      accessibilityLabel={`${t('authLanguageToggle')}: ${LANGUAGE_NAMES[next]}`}
      style={{
        alignSelf: 'flex-end',
        minHeight: theme.dimensions.touchTarget,
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.lg,
        borderRadius: theme.radius.full,
        borderWidth: theme.dimensions.border,
        borderColor: theme.colors.outline,
      }}
    >
      <AppText variant="label">{t('authLanguageChip')}</AppText>
    </Pressable>
  );
}

function Welcome({ onSignUp, onLogin }: { onSignUp: () => void; onLogin: () => void }) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState<SocialProvider | null>(null);
  const [error, setError] = useState('');
  const offered = providerConfiguration();
  const google = offered?.google !== undefined;
  const apple = offered?.apple !== undefined;
  async function provider(which: SocialProvider) {
    setBusy(which);
    setError('');
    try {
      const key = providerOutcomeKey(await signInWithProvider(which));
      if (key) setError(t(key));
    } catch (failure) {
      setError(t(providerFailureKey(failure)));
    } finally {
      setBusy(null);
    }
  }
  return (
    <AuthFrame title={t('authWelcomeHeadline')} subtitle={t('authWelcomeBody')}>
      <LanguageChip />
      <View style={{ flexDirection: 'row', gap: theme.spacing.lg }}>
        <ShapeBadge
          icon="fitness_center"
          shape="cookie12"
          tone="accent"
          size={theme.dimensions.badge}
        />
        <ShapeBadge
          icon="restaurant"
          shape="clover4"
          tone="neutral"
          size={theme.dimensions.badge}
        />
        <ShapeBadge icon="trophy" shape="cookie9" tone="tonal" size={theme.dimensions.badge} />
      </View>
      {!backendConfigured && <ErrorLine message={t('authBackendOff')} />}
      <ErrorLine message={error} />
      <AppButton label={t('authGetStarted')} onPress={onSignUp} disabled={!backendConfigured} />
      {google && (
        <AppButton
          label={t('authContinueGoogle')}
          variant="secondary"
          loading={busy === 'google'}
          disabled={busy !== null || !backendConfigured}
          onPress={() => void provider('google')}
        />
      )}
      {apple && (
        <AppButton
          label={t('authContinueApple')}
          variant="secondary"
          loading={busy === 'apple'}
          disabled={busy !== null || !backendConfigured}
          onPress={() => void provider('apple')}
        />
      )}
      <AppButton label={t('authHaveAccount')} variant="outline" onPress={onLogin} />
    </AuthFrame>
  );
}

interface EmailProps {
  email: string;
  onEmail: (email: string) => void;
  onBack: () => void;
}

/** What the sign-up and log-in screens share beyond the email: the method, the phone, and where a code goes. */
interface ChoiceProps {
  method: Method;
  onMethod: (method: Method) => void;
  phone: string;
  onPhone: (phone: string) => void;
  onCode: (target: CodeTarget, notice?: CodeNotice) => void;
}
const emailAndPassword = (method: Method) =>
  method.identity === 'email' && method.credential === 'password';

function SignUp({
  email,
  onEmail,
  onBack,
  onSent,
  onLogin,
  method,
  onMethod,
  phone,
  onPhone,
  onCode,
}: EmailProps & ChoiceProps & { onSent: () => void; onLogin: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    const problem = emailProblem(email) ?? passwordProblem(password);
    if (problem) return setError(t(problem));
    setBusy(true);
    setError('');
    try {
      const { error: failure } = await requireBackend().auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: redirectTo() },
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
  if (!emailAndPassword(method))
    return (
      <AuthFrame
        title={t(method.credential === 'code' ? 'authCodeCreateTitle' : 'authCreateTitle')}
        subtitle={t(method.credential === 'code' ? 'authCodeCreateSub' : 'authCreateSub')}
        onBack={onBack}
      >
        <MethodChoice method={method} onMethod={onMethod} />
        <PhoneCodeForm purpose="signup" {...{ method, email, onEmail, phone, onPhone, onCode }} />
        <AppText tone="muted" variant="caption">
          {t('authNoticeNext')}
        </AppText>
        <AppButton label={t('authHaveAccount')} variant="outline" onPress={onLogin} />
      </AuthFrame>
    );
  return (
    <AuthFrame title={t('authCreateTitle')} subtitle={t('authCreateSub')} onBack={onBack}>
      <MethodChoice method={method} onMethod={onMethod} />
      <Field
        label={t('authEmail')}
        value={email}
        onChangeText={onEmail}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
      />
      <PasswordField
        label={t('authPassword')}
        value={password}
        onChangeText={setPassword}
        newPassword
      />
      <AppText tone="muted" variant="caption">
        {t('authPasswordHelp')}
      </AppText>
      <AppText tone="muted" variant="caption">
        {t('authNoticeNext')}
      </AppText>
      <ErrorLine message={error} />
      <AppButton label={t('authCreateAction')} loading={busy} onPress={() => void submit()} />
      <AppButton label={t('authHaveAccount')} variant="outline" onPress={onLogin} />
    </AuthFrame>
  );
}

function LogIn({
  email,
  onEmail,
  onBack,
  onForgot,
  onUnverified,
  onSignUp,
  method,
  onMethod,
  phone,
  onPhone,
  onCode,
}: EmailProps &
  ChoiceProps & { onForgot: () => void; onUnverified: () => void; onSignUp: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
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
      setError(t(authFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }
  if (!emailAndPassword(method))
    return (
      <AuthFrame
        title={t(method.credential === 'code' ? 'authCodeLoginTitle' : 'authLoginTitle')}
        subtitle={t(method.credential === 'code' ? 'authCodeLoginSub' : 'authLoginSub')}
        onBack={onBack}
      >
        <MethodChoice method={method} onMethod={onMethod} />
        <PhoneCodeForm purpose="login" {...{ method, email, onEmail, phone, onPhone, onCode }} />
        <AppButton label={t('authNoAccount')} variant="outline" onPress={onSignUp} />
      </AuthFrame>
    );
  return (
    <AuthFrame title={t('authLoginTitle')} subtitle={t('authLoginSub')} onBack={onBack}>
      <MethodChoice method={method} onMethod={onMethod} />
      <Field
        label={t('authEmail')}
        value={email}
        onChangeText={onEmail}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
      />
      <PasswordField label={t('authPassword')} value={password} onChangeText={setPassword} />
      <ErrorLine message={error} />
      <AppButton label={t('authLoginAction')} loading={busy} onPress={() => void submit()} />
      <AppButton label={t('authForgot')} variant="outline" onPress={onForgot} />
      <AppButton label={t('authNoAccount')} variant="outline" onPress={onSignUp} />
    </AuthFrame>
  );
}

function ResetRequest({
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
        redirectTo: redirectTo(),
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

function VerifyEmail({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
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
        options: { emailRedirectTo: redirectTo() },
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
