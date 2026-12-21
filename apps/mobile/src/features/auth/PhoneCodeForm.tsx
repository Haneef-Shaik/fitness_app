import { useState } from 'react';
import { AppButton, AppText, Field } from '@/ui';
import { t } from '@/lib/i18n';
import { ErrorLine, FieldIcon, PasswordField } from './AuthParts';
import type { CodeNotice } from './CodeEntry';
import { authFailureKey, emailProblem, passwordProblem } from './auth-rules';
import { sendCode, signInWithPhone, signUpWithPhone, type CodeTarget } from './auth-requests';
import { toE164 } from './code-rules';
import type { Method } from './MethodChoice';

export type Purpose = 'signup' | 'login';

interface Props {
  purpose: Purpose;
  method: Method;
  email: string;
  onEmail: (email: string) => void;
  phone: string;
  onPhone: (phone: string) => void;
  /** A code was sent (or the phone needs one): open A-12 for this target. */
  onCode: (target: CodeTarget, notice?: CodeNotice) => void;
}

/**
 * The fields and the one button of every method except email and password (that form stays in AuthFlow): email and a code, a
 * phone number and a code (A-11), a phone number and a password. Sign up and sign in by code are the same call. A phone that
 * has not been confirmed is sent a code instead of an error, because confirming it is the only way forward.
 */
export function PhoneCodeForm({ purpose, method, email, onEmail, phone, onPhone, onCode }: Props) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const byPhone = method.identity === 'phone';
  const byCode = method.credential === 'code';

  async function run(): Promise<void> {
    if (!byPhone) {
      const problem = emailProblem(email);
      if (problem) return setError(t(problem));
      const target = { kind: 'email', email: email.trim() } as const;
      await sendCode(target);
      return onCode(target);
    }
    const e164 = toE164(phone);
    if (!e164) return setError(t('authErrInvalidPhone'));
    const target = { kind: 'phone', phone: e164 } as const;
    if (byCode) {
      await sendCode(target);
      return onCode(target);
    }
    if (purpose === 'signup') {
      const problem = passwordProblem(password);
      if (problem) return setError(t(problem));
      await signUpWithPhone(e164, password);
      return onCode(target);
    }
    if (!password) return setError(t('authErrBadPhoneLogin'));
    try {
      await signInWithPhone(e164, password);
    } catch (failure) {
      if ((failure as { code?: unknown } | null)?.code !== 'phone_not_confirmed') throw failure;
      await sendCode(target);
      onCode(target, 'authErrPhoneNotVerified');
    }
  }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await run();
    } catch (failure) {
      setError(t(authFailureKey(failure, method.identity)));
    } finally {
      setBusy(false);
    }
  }

  const action = byCode
    ? 'authSendCode'
    : purpose === 'signup'
      ? 'authCreateAction'
      : 'authLoginAction';
  return (
    <>
      {byPhone ? (
        <>
          <Field
            label={t('authPhone')}
            value={phone}
            onChangeText={onPhone}
            inputMode="tel"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            autoCorrect={false}
            placeholder="+91"
            leading={<FieldIcon name="smartphone" />}
          />
          <AppText tone="muted" variant="caption">
            {t('authPhoneHelp')}
          </AppText>
        </>
      ) : (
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
      )}
      {!byCode && (
        <PasswordField
          label={t('authPassword')}
          value={password}
          onChangeText={setPassword}
          newPassword={purpose === 'signup'}
        />
      )}
      {byPhone && purpose === 'signup' && (
        <AppText tone="muted" variant="caption">
          {t('authPhoneSignUpHelp')}
        </AppText>
      )}
      <ErrorLine message={error} />
      <AppButton label={t(action)} loading={busy} onPress={() => void submit()} />
    </>
  );
}
