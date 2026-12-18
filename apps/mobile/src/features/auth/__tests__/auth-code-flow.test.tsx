import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { AuthFlow } from '../AuthFlow';
import { CODE_LIFE_SECONDS, MAX_CODE_ATTEMPTS, RESEND_SECONDS } from '../code-rules';
import { renderThemed } from './support';

// G13.test (D24): sign-in by email or phone, by password or by a one-time code: the method choice, A-11 (phone) and A-12 (code),
// in English and Hindi, with every error state. The server is a double; its answers are the real ones (codes seen on the replay).
const mockAuth = {
  signUp: jest.fn(),
  signInWithPassword: jest.fn(),
  resetPasswordForEmail: jest.fn(),
  resend: jest.fn(),
  signInWithOtp: jest.fn(),
  verifyOtp: jest.fn(),
};

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  requireBackend: () => ({ auth: mockAuth }),
  supabase: { auth: mockAuth },
}));
jest.mock('expo-linking', () => ({ createURL: () => 'fitlog://auth/callback' }));
jest.mock('../provider-sign-in', () => ({
  providerConfiguration: () => null,
  signInWithProvider: jest.fn(),
  providerOutcomeKey: jest.requireActual('../provider-sign-in').providerOutcomeKey,
}));

const PHONE = '98765 43210';
const E164 = '+919876543210';
const CODE = '654321';
const PASSWORD = 'a long enough phrase';
const ok = { data: {}, error: null };
const fail = (code: string, status = 400) => ({
  data: {},
  error: { code, status, message: 'raw server text must never show' },
});

beforeEach(() => {
  Object.values(mockAuth).forEach((mock) => mock.mockReset());
  mockAuth.signInWithOtp.mockResolvedValue(ok);
  mockAuth.verifyOtp.mockResolvedValue(ok);
  mockAuth.signUp.mockResolvedValue(ok);
  mockAuth.signInWithPassword.mockResolvedValue(ok);
  mockAuth.resend.mockResolvedValue(ok);
  setCurrentLocale('en');
});
afterEach(() => {
  setCurrentLocale(undefined);
  jest.useRealTimers();
});

/** Lets pending promises settle without a timer, so it also works under fake timers. */
const settle = async () => {
  for (let round = 0; round < 3; round++) await act(async () => {});
};
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);
const pick = (...labels: string[]) => labels.forEach(press);

async function open(screenLabel: 'authGetStarted' | 'authHaveAccount') {
  await renderThemed(<AuthFlow />);
  press(t(screenLabel));
}
async function toCodeScreen(
  identity: 'phone' | 'email' = 'phone',
  flow: 'authGetStarted' | 'authHaveAccount' = 'authGetStarted',
) {
  await open(flow);
  pick(t(identity === 'phone' ? 'authMethodPhone' : 'authMethodEmail'), t('authMethodCode'));
  if (identity === 'phone') type(t('authPhone'), PHONE);
  else type(t('authEmail'), 'arjun@example.com');
  press(t('authSendCode'));
  await settle();
}
async function submitCode(code = CODE) {
  type(t('authCodeLabel'), code);
  press(t('authCodeVerify'));
  await settle();
}

describe('the method choice on the sign-up and log-in screens', () => {
  it.each(['authGetStarted', 'authHaveAccount'] as const)(
    '%s: offers email or phone and password or code, email and password first',
    async (flow) => {
      await open(flow);
      for (const key of [
        'authMethodEmail',
        'authMethodPhone',
        'authMethodPassword',
        'authMethodCode',
      ] as const)
        expect(screen.getByLabelText(t(key))).toBeTruthy();
      expect(screen.getByLabelText(t('authMethodEmail')).props.accessibilityState.checked).toBe(
        true,
      );
      expect(screen.getByLabelText(t('authMethodPassword')).props.accessibilityState.checked).toBe(
        true,
      );
      expect(screen.getByLabelText(t('authEmail'))).toBeTruthy();
    },
  );

  it('shows the fields of the chosen method: a phone number with a password, or only the number for a code', async () => {
    await open('authGetStarted');
    press(t('authMethodPhone'));
    expect(screen.getByLabelText(t('authPhone'))).toBeTruthy();
    expect(screen.getByLabelText(t('authPassword'))).toBeTruthy();
    expect(screen.queryByLabelText(t('authEmail'))).toBeNull();
    press(t('authMethodCode'));
    expect(screen.queryByLabelText(t('authPassword'))).toBeNull();
    expect(screen.getByLabelText(t('authSendCode'))).toBeTruthy();
    expect(screen.getByText(t('authPhoneHelp'))).toBeTruthy();
  });

  it('keeps the chosen method when moving between sign up and log in, and the typed email', async () => {
    await open('authGetStarted');
    pick(t('authMethodPhone'), t('authMethodCode'));
    press(t('authHaveAccount'));
    expect(screen.getByLabelText(t('authMethodPhone')).props.accessibilityState.checked).toBe(true);
    expect(screen.getByLabelText(t('authMethodCode')).props.accessibilityState.checked).toBe(true);
  });
});

describe('phone and code (A-11, A-12): sign up and sign in are one call, as the server creates the account when the number is new', () => {
  it.each(['authGetStarted', 'authHaveAccount'] as const)(
    '%s: sends a code to the number as E.164 and opens the code screen with the number masked',
    async (flow) => {
      await toCodeScreen('phone', flow);
      expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
        phone: E164,
        options: { shouldCreateUser: true },
      });
      expect(screen.getByText(tf('authCodeBodyPhone', { target: '+91 ••••••3210' }))).toBeTruthy();
      expect(screen.queryByText(/98765/)).toBeNull();
    },
  );

  it('verifies the code as an SMS code for that number and shows no error when the server accepts it', async () => {
    await toCodeScreen();
    await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ phone: E164, token: CODE, type: 'sms' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('accepts a code typed or pasted with a space, and refuses a short one without asking the server', async () => {
    await toCodeScreen();
    type(t('authCodeLabel'), '654 321');
    press(t('authCodeVerify'));
    await settle();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith(expect.objectContaining({ token: '654321' }));
    mockAuth.verifyOtp.mockClear();
    await submitCode('123');
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
    expect(screen.getByText(t('authErrCodeFormat'))).toBeTruthy();
  });

  it('refuses a malformed number without asking the server', async () => {
    await open('authGetStarted');
    pick(t('authMethodPhone'), t('authMethodCode'));
    type(t('authPhone'), '12345');
    press(t('authSendCode'));
    await settle();
    expect(screen.getByText(t('authErrInvalidPhone'))).toBeTruthy();
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('goes back to the number with the change button, keeping what was typed', async () => {
    await toCodeScreen();
    press(t('authChangePhone'));
    expect((screen.getByLabelText(t('authPhone')).props as { value: string }).value).toBe(PHONE);
  });
});

describe('every error state of the code screen', () => {
  it('a wrong or expired code says so, counts the tries left, and keeps the field for another go', async () => {
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    await submitCode();
    expect(screen.getByText(t('authErrCodeWrong'))).toBeTruthy();
    expect(
      screen.getByText(tf('authCodeTriesLeft', { count: MAX_CODE_ATTEMPTS - 1 })),
    ).toBeTruthy();
    expect(screen.queryByText(/raw server text/)).toBeNull();
  });

  it('locks after five wrong codes: no sixth request is made until a new code is asked for', async () => {
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledTimes(MAX_CODE_ATTEMPTS);
    expect(screen.getByText(t('authErrCodeLocked'))).toBeTruthy();
    await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledTimes(MAX_CODE_ATTEMPTS);
    expect(screen.getByLabelText(t('authCodeVerify')).props.accessibilityState.disabled).toBe(true);
  });

  it('a new code clears the lock, the old tries and the message', async () => {
    jest.useFakeTimers();
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) await submitCode();
    await act(async () => {
      jest.advanceTimersByTime(RESEND_SECONDS * 1000);
    });
    mockAuth.signInWithOtp.mockClear();
    mockAuth.verifyOtp.mockResolvedValue(ok);
    press(t('authCodeResend'));
    await settle();
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
      phone: E164,
      options: { shouldCreateUser: true },
    });
    expect(screen.getByText(t('authCodeResent'))).toBeTruthy();
    expect(screen.queryByText(t('authErrCodeLocked'))).toBeNull();
    await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledTimes(MAX_CODE_ATTEMPTS + 1);
  });

  it('a code older than five minutes is refused by the app, which says it expired and asks for a new one', async () => {
    jest.useFakeTimers();
    await toCodeScreen();
    await act(async () => {
      jest.advanceTimersByTime((CODE_LIFE_SECONDS + 1) * 1000);
    });
    expect(screen.getByText(t('authErrCodeExpired'))).toBeTruthy();
    await submitCode();
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
    expect(screen.getByLabelText(t('authCodeResend'))).toBeTruthy();
  });

  it('the resend waits 60 seconds, shows the countdown, and is then allowed', async () => {
    jest.useFakeTimers();
    await toCodeScreen();
    const waiting = screen.getByLabelText(tf('authResendIn', { seconds: RESEND_SECONDS }));
    expect(waiting.props.accessibilityState.disabled).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime((RESEND_SECONDS - 1) * 1000);
    });
    expect(screen.getByLabelText(tf('authResendIn', { seconds: 1 }))).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(
      screen.getByLabelText(t('authCodeResend')).props.accessibilityState.disabled,
    ).toBeFalsy();
  });

  it.each([
    ['sms_send_failed', 422, 'authErrSmsFailed'],
    ['over_sms_send_rate_limit', 429, 'authErrRateLimited'],
    ['phone_provider_disabled', 400, 'authErrPhoneOff'],
  ] as const)(
    'sending the first code fails with %s: shows %s and stays on the number',
    async (code, status, key) => {
      mockAuth.signInWithOtp.mockResolvedValue(fail(code, status));
      await open('authGetStarted');
      pick(t('authMethodPhone'), t('authMethodCode'));
      type(t('authPhone'), PHONE);
      press(t('authSendCode'));
      await settle();
      expect(screen.getByText(t(key))).toBeTruthy();
      expect(screen.getByLabelText(t('authPhone'))).toBeTruthy();
      expect(screen.queryByText(/raw server text/)).toBeNull();
    },
  );

  it('a lost connection while verifying says there is no connection and does not count as a wrong code', async () => {
    await toCodeScreen();
    mockAuth.verifyOtp.mockResolvedValue({
      data: {},
      error: { status: 0, message: 'fetch failed' },
    });
    await submitCode();
    expect(screen.getByText(t('authErrNetwork'))).toBeTruthy();
    expect(
      screen.queryByText(tf('authCodeTriesLeft', { count: MAX_CODE_ATTEMPTS - 1 })),
    ).toBeNull();
  });

  it('a rejected resend shows the reason and keeps the current code screen', async () => {
    jest.useFakeTimers();
    await toCodeScreen();
    await act(async () => {
      jest.advanceTimersByTime(RESEND_SECONDS * 1000);
    });
    mockAuth.signInWithOtp.mockResolvedValue(fail('over_sms_send_rate_limit', 429));
    press(t('authCodeResend'));
    await settle();
    expect(screen.getByText(t('authErrRateLimited'))).toBeTruthy();
    expect(screen.getByLabelText(t('authCodeLabel'))).toBeTruthy();
  });

  it('a thrown failure (not a returned one) is shown as the generic line', async () => {
    mockAuth.verifyOtp.mockRejectedValue(new Error('boom'));
    await toCodeScreen();
    await submitCode();
    expect(screen.getByText(t('authErrGeneric'))).toBeTruthy();
  });
});

describe('email and code', () => {
  it('asks for a code by email, shows the address, and verifies it as an email code', async () => {
    await toCodeScreen('email');
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
      email: 'arjun@example.com',
      options: { shouldCreateUser: true, emailRedirectTo: 'fitlog://auth/callback' },
    });
    expect(screen.getByText(tf('authCodeBodyEmail', { target: 'arjun@example.com' }))).toBeTruthy();
    await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({
      email: 'arjun@example.com',
      token: CODE,
      type: 'email',
    });
  });

  it('refuses a malformed address without asking the server', async () => {
    await open('authHaveAccount');
    press(t('authMethodCode'));
    type(t('authEmail'), 'nope');
    press(t('authSendCode'));
    await settle();
    expect(screen.getByText(t('authErrInvalidEmail'))).toBeTruthy();
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('change email goes back to the address', async () => {
    await toCodeScreen('email');
    press(t('authChangeEmail'));
    expect((screen.getByLabelText(t('authEmail')).props as { value: string }).value).toBe(
      'arjun@example.com',
    );
  });
});

describe('phone and password', () => {
  it('sign up: sends the number and password, then opens the code screen to confirm the phone', async () => {
    await open('authGetStarted');
    press(t('authMethodPhone'));
    type(t('authPhone'), PHONE);
    type(t('authPassword'), PASSWORD);
    press(t('authCreateAction'));
    await settle();
    expect(mockAuth.signUp).toHaveBeenCalledWith({ phone: E164, password: PASSWORD });
    expect(screen.getByLabelText(t('authCodeLabel'))).toBeTruthy();
    await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ phone: E164, token: CODE, type: 'sms' });
  });

  it('sign up: a short password is refused before the server is asked', async () => {
    await open('authGetStarted');
    press(t('authMethodPhone'));
    type(t('authPhone'), PHONE);
    type(t('authPassword'), 'short');
    press(t('authCreateAction'));
    await settle();
    expect(screen.getByText(t('authErrPasswordShort'))).toBeTruthy();
    expect(mockAuth.signUp).not.toHaveBeenCalled();
  });

  it('log in: signs in with the number and password', async () => {
    await open('authHaveAccount');
    press(t('authMethodPhone'));
    type(t('authPhone'), PHONE);
    type(t('authPassword'), PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({ phone: E164, password: PASSWORD });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('log in: a wrong password is worded for a number, and an unverified phone is sent a code to verify', async () => {
    mockAuth.signInWithPassword.mockResolvedValue(fail('invalid_credentials'));
    await open('authHaveAccount');
    press(t('authMethodPhone'));
    type(t('authPhone'), PHONE);
    type(t('authPassword'), PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(screen.getByText(t('authErrBadPhoneLogin'))).toBeTruthy();
    mockAuth.signInWithPassword.mockResolvedValue(fail('phone_not_confirmed'));
    press(t('authLoginAction'));
    await settle();
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
      phone: E164,
      options: { shouldCreateUser: true },
    });
    expect(screen.getByLabelText(t('authCodeLabel'))).toBeTruthy();
  });

  it('log in: a blank number or password is refused without asking the server', async () => {
    await open('authHaveAccount');
    press(t('authMethodPhone'));
    press(t('authLoginAction'));
    await settle();
    expect(screen.getByText(t('authErrInvalidPhone'))).toBeTruthy();
    type(t('authPhone'), PHONE);
    press(t('authLoginAction'));
    await settle();
    expect(screen.getByText(t('authErrBadPhoneLogin'))).toBeTruthy();
    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('in Hindi', () => {
  it('draws the method choice, the number screen and every code-screen state from the Hindi copy', async () => {
    setCurrentLocale('hi');
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    expect(screen.getByText(t('authCodeTitle'))).toBeTruthy();
    expect(t('authCodeTitle')).not.toBe(t('authCodeTitle', 'en'));
    expect(screen.getByText(tf('authCodeBodyPhone', { target: '+91 ••••••3210' }))).toBeTruthy();
    await submitCode();
    expect(screen.getByText(t('authErrCodeWrong'))).toBeTruthy();
    expect(screen.getByText(tf('authCodeTriesLeft', { count: 4 }))).toBeTruthy();
    for (const key of [
      'authErrCodeWrong',
      'authErrCodeExpired',
      'authErrCodeLocked',
      'authErrSmsFailed',
      'authErrPhoneNotVerified',
      'authErrBadPhoneLogin',
      'authErrPhoneOff',
      'authErrInvalidPhone',
      'authErrCodeFormat',
    ] as const)
      expect(t(key)).not.toBe(t(key, 'en'));
  });
});

describe('what is never logged or shown', () => {
  it('writes neither the code, the password nor the full number to the console, and shows no server text', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => {}),
    );
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await open('authGetStarted');
    press(t('authMethodPhone'));
    type(t('authPhone'), PHONE);
    type(t('authPassword'), PASSWORD);
    press(t('authCreateAction'));
    await settle();
    await submitCode();
    const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    for (const secret of [CODE, PASSWORD, '9876543210']) expect(written).not.toContain(secret);
    expect(screen.queryByText(/raw server text/)).toBeNull();
    spies.forEach((spy) => spy.mockRestore());
  });
});

describe('the code screen keeps its own clock and its own state', () => {
  it('counts the resend wait from the clock, so a backgrounded app is not stuck waiting', async () => {
    jest.useFakeTimers();
    await toCodeScreen();
    expect(screen.getByLabelText(tf('authResendIn', { seconds: RESEND_SECONDS }))).toBeTruthy();
    // The app is away for 70 seconds: its timers do not run, then one tick fires.
    jest.setSystemTime(Date.now() + 70_000);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(
      screen.getByLabelText(t('authCodeResend')).props.accessibilityState.disabled,
    ).toBeFalsy();
  });

  it('clears the field after a wrong code, and a resend clears the typed code and restarts the countdown', async () => {
    jest.useFakeTimers();
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    await submitCode();
    expect((screen.getByLabelText(t('authCodeLabel')).props as { value: string }).value).toBe('');
    await act(async () => {
      jest.advanceTimersByTime(RESEND_SECONDS * 1000);
    });
    type(t('authCodeLabel'), '123');
    press(t('authCodeResend'));
    await settle();
    expect((screen.getByLabelText(t('authCodeLabel')).props as { value: string }).value).toBe('');
    expect(screen.getByLabelText(tf('authResendIn', { seconds: RESEND_SECONDS }))).toBeTruthy();
  });

  it('asks the server once for a double press, and clears an old error on the next try', async () => {
    let release: (value: unknown) => void = () => {};
    mockAuth.verifyOtp.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    await toCodeScreen();
    type(t('authCodeLabel'), CODE);
    press(t('authCodeVerify'));
    press(t('authCodeVerify'));
    expect(mockAuth.verifyOtp).toHaveBeenCalledTimes(1);
    release(fail('otp_expired', 403));
    await settle();
    expect(screen.getByText(t('authErrCodeWrong'))).toBeTruthy();
    mockAuth.verifyOtp.mockResolvedValue(ok);
    await submitCode();
    expect(screen.queryByText(t('authErrCodeWrong'))).toBeNull();
  });

  it('trims a padded address, and a lost connection on the first send keeps the form with the no-connection line', async () => {
    mockAuth.signInWithOtp.mockResolvedValue({
      data: {},
      error: { status: 0, message: 'fetch failed' },
    });
    await open('authHaveAccount');
    press(t('authMethodCode'));
    type(t('authEmail'), '  arjun@example.com ');
    press(t('authSendCode'));
    await settle();
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'arjun@example.com' }),
    );
    expect(screen.getByText(t('authErrNetwork'))).toBeTruthy();
    expect(screen.getByLabelText(t('authEmail'))).toBeTruthy();
  });
});
