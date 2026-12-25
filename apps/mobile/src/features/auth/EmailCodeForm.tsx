import { useState } from 'react';
import { AppButton, Field } from '@/ui';
import { t } from '@/lib/i18n';
import { ErrorLine, FieldIcon } from './AuthParts';
import { authFailureKey, emailProblem } from './auth-rules';
import { sendCode, type CodeTarget } from './auth-requests';

/**
 * Sign up or log in with a one-time code sent to the address (D24): the email and the one button. Sign up and sign in by code
 * are the same call, as Auth creates the account when the address is new; A-12 then takes the code.
 */
export function EmailCodeForm({
  email,
  onEmail,
  onCode,
}: {
  email: string;
  onEmail: (email: string) => void;
  /** A code was sent: open A-12 for this address. */
  onCode: (target: CodeTarget) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asked, setAsked] = useState(false);
  const issue = asked ? emailProblem(email) : null;

  async function submit() {
    if (busy) return;
    setAsked(true);
    setError('');
    if (emailProblem(email)) return;
    setBusy(true);
    try {
      const target = { kind: 'email', email: email.trim() } as const;
      await sendCode(target);
      onCode(target);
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
        onSubmitEditing={() => void submit()}
        returnKeyType="go"
        {...(issue ? { error: t(issue) } : {})}
      />
      <ErrorLine message={error} />
      <AppButton label={t('authSendCode')} loading={busy} onPress={() => void submit()} />
    </>
  );
}
