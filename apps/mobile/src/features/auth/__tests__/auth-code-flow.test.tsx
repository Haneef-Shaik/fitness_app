import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { AuthFlow } from '../AuthFlow';
import { CODE_LIFE_SECONDS, MAX_CODE_ATTEMPTS, RESEND_SECONDS } from '../code-rules';
import { renderThemed } from './support';

// G13.test (D24): sign-in by email, by password or by a one-time code: the method choice and A-12 (code), in English and Hindi,
// with every error state. Phone sign-in was removed on 21 Dec 2026 (owner). The server is a double; its answers are the real ones.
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
  offeredSignIns: () => [],
  signInWithProvider: jest.fn(),
  providerOutcomeKey: jest.requireActual('../provider-sign-in').providerOutcomeKey,
}));

const EMAIL = 'arjun@example.com';
const CODE = '87654321';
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

async function open(screenLabel: 'authGetStarted' | 'authHaveAccount') {
  await renderThemed(<AuthFlow />);
  press(t(screenLabel));
}
async function toCodeScreen(flow: 'authGetStarted' | 'authHaveAccount' = 'authGetStarted') {
  await open(flow);
  press(t('authMethodCode'));
  type(t('authEmail'), EMAIL);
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
    '%s: offers a password or a code, password first, and no phone route',
    async (flow) => {
      await open(flow);
      expect(screen.getByLabelText(t('authMethodPassword')).props.accessibilityState.checked).toBe(
        true,
      );
      expect(screen.getByLabelText(t('authMethodCode')).props.accessibilityState.checked).toBe(
        false,
      );
      expect(screen.getByLabelText(t('authEmail'))).toBeTruthy();
      expect(screen.queryByText(/phone|mobile/i)).toBeNull();
      expect(screen.queryByLabelText(/phone|mobile/i)).toBeNull();
    },
  );

  it('a code needs only the address: no password field, and the send button', async () => {
    await open('authGetStarted');
    press(t('authMethodCode'));
    expect(screen.getByLabelText(t('authEmail'))).toBeTruthy();
    expect(screen.queryByLabelText(t('authPassword'))).toBeNull();
    expect(screen.getByLabelText(t('authSendCode'))).toBeTruthy();
  });

  it('keeps the chosen method when moving between sign up and log in', async () => {
    await open('authGetStarted');
    press(t('authMethodCode'));
    press(t('authHaveAccount'));
    expect(screen.getByLabelText(t('authMethodCode')).props.accessibilityState.checked).toBe(true);
  });
});

describe('email and code (A-12): sign up and sign in are one call, as the server creates the account when the address is new', () => {
  it.each(['authGetStarted', 'authHaveAccount'] as const)(
    '%s: sends a code to the address and opens the code screen naming it',
    async (flow) => {
      await toCodeScreen(flow);
      expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
        email: EMAIL,
        options: { shouldCreateUser: true, emailRedirectTo: 'fitlog://auth/callback' },
      });
      expect(screen.getByText(tf('authCodeBodyEmail', { target: EMAIL }))).toBeTruthy();
    },
  );

  it('verifies the code as an email code and shows no error when the server accepts it', async () => {
    await toCodeScreen();
    await submitCode();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ email: EMAIL, token: CODE, type: 'email' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('accepts a code typed or pasted with a space, and refuses a short one without asking the server', async () => {
    await toCodeScreen();
    type(t('authCodeLabel'), '8765 4321');
    press(t('authCodeVerify'));
    await settle();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith(expect.objectContaining({ token: '87654321' }));
    mockAuth.verifyOtp.mockClear();
    await submitCode('123');
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
    expect(screen.getByText(t('authErrCodeFormat'))).toBeTruthy();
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

  it('change email goes back to the address, keeping what was typed', async () => {
    await toCodeScreen();
    press(t('authChangeEmail'));
    expect((screen.getByLabelText(t('authEmail')).props as { value: string }).value).toBe(EMAIL);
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

  // Auth says user_banned for a closed account before it looks at the code, so any difference here (the words, the emptied
  // field or the tries left) would tell a stranger that the address has an account (PRD 5.1).
  it('answers a closed account exactly as it answers a wrong code', async () => {
    mockAuth.verifyOtp.mockResolvedValue(fail('user_banned', 403));
    await toCodeScreen();
    await submitCode();
    expect(screen.getByText(t('authErrCodeWrong'))).toBeTruthy();
    expect(
      screen.getByText(tf('authCodeTriesLeft', { count: MAX_CODE_ATTEMPTS - 1 })),
    ).toBeTruthy();
    expect(screen.getByLabelText(t('authCodeLabel')).props.value).toBe('');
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
      email: EMAIL,
      options: { shouldCreateUser: true, emailRedirectTo: 'fitlog://auth/callback' },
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
    ['over_email_send_rate_limit', 429, 'authErrRateLimited'],
    ['unexpected_failure', 500, 'authErrGeneric'],
  ] as const)(
    'sending the first code fails with %s: shows %s and stays on the address',
    async (code, status, key) => {
      mockAuth.signInWithOtp.mockResolvedValue(fail(code, status));
      await open('authGetStarted');
      press(t('authMethodCode'));
      type(t('authEmail'), EMAIL);
      press(t('authSendCode'));
      await settle();
      expect(screen.getByText(t(key))).toBeTruthy();
      expect(screen.getByLabelText(t('authEmail'))).toBeTruthy();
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
    mockAuth.signInWithOtp.mockResolvedValue(fail('over_email_send_rate_limit', 429));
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

describe('in Hindi', () => {
  it('draws the method choice and every code-screen state from the Hindi copy', async () => {
    setCurrentLocale('hi');
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    expect(screen.getByText('अपना कोड डालें')).toBeTruthy();
    expect(screen.getByText(tf('authCodeBodyEmail', { target: EMAIL }))).toBeTruthy();
    await submitCode();
    expect(screen.getByText(t('authErrCodeWrong'))).toBeTruthy();
    expect(screen.getByText(tf('authCodeTriesLeft', { count: 4 }))).toBeTruthy();
  });
});

describe('what is never logged or shown', () => {
  it('writes the code to no console, and shows no server text', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => {}),
    );
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await toCodeScreen();
    await submitCode();
    const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(written).not.toContain(CODE);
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
