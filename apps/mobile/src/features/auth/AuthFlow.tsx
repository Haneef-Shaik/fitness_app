import { useState } from 'react';
import { useLocale } from '@/lib/i18n';
import type { CodeTarget } from './auth-requests';
import { CodeEntry, type CodeNotice } from './CodeEntry';
import { RESEND_SECONDS } from './code-rules';
import { ResetRequest, VerifyEmail } from './EmailLinkScreens';
import { LogInScreen } from './LogInScreen';
import { DEFAULT_METHOD, type Method } from './MethodChoice';
import { SignUpScreen } from './SignUpScreen';
import { WelcomeScreen } from './WelcomeScreen';

type Mode = 'welcome' | 'signup' | 'login' | 'reset' | 'reset_sent' | 'verify' | 'code';
export { RESEND_SECONDS };

/**
 * The signed-out screens: welcome (A-02), sign up (A-03), log in (A-04), reset request (A-05a), verify email (A-06) and, for
 * the other methods of D24, the phone number (A-11) and the code (A-12). The chosen method, the email and the phone survive moving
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
      return <WelcomeScreen onSignUp={() => go('signup')} onLogin={() => go('login')} />;
    case 'signup':
      return (
        <SignUpScreen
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
        <LogInScreen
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
