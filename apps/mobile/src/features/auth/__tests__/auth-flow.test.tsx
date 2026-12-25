import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { AuthFlow, RESEND_SECONDS } from '../AuthFlow';
import { SIGNUP_CODE_LIFE_SECONDS } from '../code-rules';
import { renderThemed, settle } from './support';

const mockAuth = {
  signUp: jest.fn(),
  signInWithPassword: jest.fn(),
  resetPasswordForEmail: jest.fn(),
  resend: jest.fn(),
  verifyOtp: jest.fn(),
};
const mockProviders = {
  available: [] as string[],
  outcome: { status: 'signed_in' } as { status: string },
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
  offeredSignIns: () => mockProviders.available,
  providerConfiguration: () =>
    mockProviders.available.length
      ? Object.fromEntries(mockProviders.available.map((name) => [name, {}]))
      : null,
  signInWithProvider: jest.fn(async () => mockProviders.outcome),
  providerOutcomeKey: jest.requireActual('../provider-sign-in').providerOutcomeKey,
  providerFailureKey: jest.requireActual('../provider-sign-in').providerFailureKey,
}));

const VALID_PASSWORD = 'a long enough phrase';

beforeEach(() => {
  Object.values(mockAuth).forEach((mock) => mock.mockReset());
  mockProviders.available = [];
  mockProviders.outcome = { status: 'signed_in' };
  setCurrentLocale('en');
});
afterEach(() => setCurrentLocale(undefined));

const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);

async function openSignUp() {
  await renderThemed(<AuthFlow />);
  press(t('authGetStarted'));
}
async function openLogIn() {
  await renderThemed(<AuthFlow />);
  press(t('authHaveAccount'));
}

describe('A-02 welcome', () => {
  it('leads with sign up and the existing-account route, and draws no provider button without a credential source', async () => {
    await renderThemed(<AuthFlow />);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
    expect(screen.getByLabelText(t('authGetStarted'))).toBeTruthy();
    expect(screen.getByLabelText(t('authHaveAccount'))).toBeTruthy();
    expect(screen.queryByLabelText(t('authContinueGoogle'))).toBeNull();
    expect(screen.queryByLabelText(t('authContinueApple'))).toBeNull();
  });

  it('opens on the hero art, with the one-line promise under the headline', async () => {
    await renderThemed(<AuthFlow />);
    expect(screen.getByTestId('welcome-hero', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(t('authWelcomeBody'))).toBeTruthy();
  });

  it('with Google offered, puts an "or" between Google and the email route', async () => {
    mockProviders.available = ['google'];
    await renderThemed(<AuthFlow />);
    expect(screen.getByLabelText(t('authContinueGoogle'))).toBeTruthy();
    expect(screen.getByText(t('authOr'))).toBeTruthy();
  });

  it('switches the language from the chip, so a signed-out Hindi reader is not stuck in English', async () => {
    await renderThemed(<AuthFlow />);
    press(`${t('authLanguageToggle')}: हिन्दी`);
    await settle();
    expect(screen.getByText(t('authWelcomeHeadline', 'hi'))).toBeTruthy();
  });

  it('with a credential source draws Google and Apple, and signs in through the adapter', async () => {
    mockProviders.available = ['google', 'apple'];
    const { signInWithProvider } = jest.requireMock('../provider-sign-in') as {
      signInWithProvider: jest.Mock;
    };
    signInWithProvider.mockResolvedValue({ status: 'signed_in' });
    await renderThemed(<AuthFlow />);
    press(t('authContinueGoogle'));
    await settle();
    expect(signInWithProvider).toHaveBeenCalledWith('google');
    press(t('authContinueApple'));
    await settle();
    expect(signInWithProvider).toHaveBeenCalledWith('apple');
  });

  it('draws Google as Google asks: its own colour G mark on a neutral button, above the email route', async () => {
    mockProviders.available = ['google'];
    await renderThemed(<AuthFlow />);
    const google = screen.getByLabelText(t('authContinueGoogle'));
    expect(screen.getByTestId('google-g-mark')).toBeTruthy();
    // Google first, then the one lime action (sign up), then the existing-account link.
    const order = [t('authContinueGoogle'), t('authGetStarted'), t('authHaveAccount')].map(
      (label) => screen.UNSAFE_root.findAll((node) => node.props.accessibilityLabel === label)[0],
    );
    expect(order.every(Boolean)).toBe(true);
    const all = screen.UNSAFE_root.findAll((node) => Boolean(node.props.accessibilityLabel));
    const at = order.map((node) => all.indexOf(node!));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(google).toBeEnabled();
  });

  it('draws only the providers the build can offer: Google without Apple', async () => {
    mockProviders.available = ['google'];
    await renderThemed(<AuthFlow />);
    expect(screen.getByLabelText(t('authContinueGoogle'))).toBeTruthy();
    expect(screen.queryByLabelText(t('authContinueApple'))).toBeNull();
  });

  it('shows the account-exists copy, never merging, when the provider email already has an account', async () => {
    mockProviders.available = ['google', 'apple'];
    const { signInWithProvider } = jest.requireMock('../provider-sign-in') as {
      signInWithProvider: jest.Mock;
    };
    signInWithProvider.mockResolvedValue({ status: 'account_exists' });
    await renderThemed(<AuthFlow />);
    press(t('authContinueGoogle'));
    await settle();
    expect(screen.getByText(t('authErrProviderExists'))).toBeTruthy();
  });

  it('a phone with no Google account is told to add one, and any other native failure gets fixed words only', async () => {
    mockProviders.available = ['google'];
    const { signInWithProvider } = jest.requireMock('../provider-sign-in') as {
      signInWithProvider: jest.Mock;
    };
    signInWithProvider.mockRejectedValueOnce(
      Object.assign(new Error('raw native text'), { code: 'ERR_NO_ACCOUNT' }),
    );
    await renderThemed(<AuthFlow />);
    press(t('authContinueGoogle'));
    await settle();
    expect(screen.getByText(t('authErrGoogleNoAccount'))).toBeTruthy();
    expect(screen.queryByText(/raw native text|ERR_NO_ACCOUNT/)).toBeNull();
    signInWithProvider.mockRejectedValueOnce(
      Object.assign(new Error('raw play services text'), { code: 'ERR_PLAY_SERVICES' }),
    );
    press(t('authContinueGoogle'));
    await settle();
    expect(screen.queryByText(t('authErrGoogleNoAccount'))).toBeNull();
    expect(screen.getByText(t('authErrGeneric'))).toBeTruthy();
    expect(screen.queryByText(/raw play services text|ERR_PLAY_SERVICES/)).toBeNull();
    // The button is usable again after a failure.
    expect(screen.getByLabelText(t('authContinueGoogle'))).toBeEnabled();
  });

  it('says nothing when the member cancels the provider sheet', async () => {
    mockProviders.available = ['google', 'apple'];
    const { signInWithProvider } = jest.requireMock('../provider-sign-in') as {
      signInWithProvider: jest.Mock;
    };
    signInWithProvider.mockResolvedValue({ status: 'cancelled' });
    await renderThemed(<AuthFlow />);
    press(t('authContinueApple'));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Google on the sign-up and log-in screens', () => {
  const { signInWithProvider } = jest.requireMock('../provider-sign-in') as {
    signInWithProvider: jest.Mock;
  };
  beforeEach(() => signInWithProvider.mockReset());

  it.each([
    ['sign up', openSignUp],
    ['log in', openLogIn],
  ])('%s: offers Google above the form, with an "or" line between', async (_name, openScreen) => {
    mockProviders.available = ['google'];
    signInWithProvider.mockResolvedValue({ status: 'signed_in' });
    await openScreen();
    expect(screen.getByText(t('authOr'))).toBeTruthy();
    press(t('authContinueGoogle'));
    await settle();
    expect(signInWithProvider).toHaveBeenCalledWith('google');
  });

  it.each([
    ['sign up', openSignUp],
    ['log in', openLogIn],
  ])(
    '%s: no Google button and no "or" line without a credential source',
    async (_n, openScreen) => {
      await openScreen();
      expect(screen.queryByLabelText(t('authContinueGoogle'))).toBeNull();
      expect(screen.queryByText(t('authOr'))).toBeNull();
    },
  );

  it('sign up: a Google email that already has an account is told to log in, never merged', async () => {
    mockProviders.available = ['google'];
    signInWithProvider.mockResolvedValue({ status: 'account_exists' });
    await openSignUp();
    press(t('authContinueGoogle'));
    await settle();
    expect(screen.getByText(t('authErrProviderExists'))).toBeTruthy();
  });

  it('keeps the Google button held while the web page leaves for Google', async () => {
    mockProviders.available = ['google'];
    signInWithProvider.mockResolvedValue({ status: 'redirecting' });
    await openSignUp();
    press(t('authContinueGoogle'));
    await settle();
    expect(screen.getByLabelText(t('authContinueGoogle')).props.accessibilityState.busy).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('holds the Google button while its sheet is open, so a second tap cannot start a second sign-in', async () => {
    mockProviders.available = ['google'];
    let finish: (value: { status: string }) => void = () => undefined;
    signInWithProvider.mockImplementation(
      () => new Promise((resolve) => (finish = resolve as typeof finish)),
    );
    await openLogIn();
    press(t('authContinueGoogle'));
    await settle();
    expect(screen.getByLabelText(t('authContinueGoogle')).props.accessibilityState.busy).toBe(true);
    press(t('authContinueGoogle'));
    expect(signInWithProvider).toHaveBeenCalledTimes(1);
    await act(async () => finish({ status: 'cancelled' }));
    expect(screen.getByLabelText(t('authContinueGoogle'))).toBeEnabled();
  });
});

describe('the sign-in form, redesigned', () => {
  it('asks password-or-code as one named single-choice group, and offers no phone sign-in', async () => {
    await openSignUp();
    expect(screen.getByLabelText(t('authMethodCredentialTitle')).props.accessibilityRole).toBe(
      'radiogroup',
    );
    expect(screen.queryByLabelText(/phone|mobile/i)).toBeNull();
  });

  it('shows and hides the password from an eye button inside the field, and says which it will do', async () => {
    await openLogIn();
    expect(screen.getByLabelText(t('authPassword')).props.secureTextEntry).toBe(true);
    press(t('authShowPassword'));
    expect(screen.getByLabelText(t('authPassword')).props.secureTextEntry).toBe(false);
    press(t('authHidePassword'));
    expect(screen.getByLabelText(t('authPassword')).props.secureTextEntry).toBe(true);
  });

  it('log in: "Forgot password?" and "Create an account" are links, not extra buttons; Log in is the one button', async () => {
    await openLogIn();
    expect(screen.getByLabelText(t('authForgot')).props.accessibilityRole).toBe('link');
    expect(screen.getByLabelText(t('authNoAccount')).props.accessibilityRole).toBe('link');
    expect(screen.getByLabelText(t('authLoginAction')).props.accessibilityRole).toBe('button');
    press(t('authNoAccount'));
    expect(screen.getByText(t('authCreateTitle'))).toBeTruthy();
    press(t('authHaveAccount'));
    expect(screen.getByText(t('authLoginTitle'))).toBeTruthy();
  });
});

describe('A-03 sign up', () => {
  it('refuses a bad address and a password under twelve characters before any request', async () => {
    await openSignUp();
    type(t('authEmail'), 'not-an-address');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    expect(screen.getByText(t('authErrInvalidEmail'))).toBeTruthy();
    type(t('authEmail'), 'a@example.com');
    expect(screen.queryByText(t('authErrInvalidEmail'))).toBeNull(); // right now, so no longer said
    type(t('authPassword'), 'short');
    press(t('authCreateAction'));
    expect(screen.getByText(t('authErrPasswordShort'))).toBeTruthy();
    expect(mockAuth.signUp).not.toHaveBeenCalled();
  });

  it('signs up with the deep-link redirect and shows the verify screen with the address', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    await openSignUp();
    type(t('authEmail'), ' a@example.com ');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await settle();
    expect(mockAuth.signUp).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: VALID_PASSWORD,
      options: { emailRedirectTo: 'fitlog://auth/callback' },
    });
    expect(screen.getByText(tf('authVerifyBody', { email: 'a@example.com' }))).toBeTruthy();
  });

  it('never shows a server message as it came: an unknown failure is the generic line', async () => {
    mockAuth.signUp.mockResolvedValue({
      data: null,
      error: { code: 'unexpected_failure', status: 500, message: 'database exploded at host x' },
    });
    await openSignUp();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await settle();
    expect(screen.getByText(t('authErrGeneric'))).toBeTruthy();
    expect(screen.queryByText(/database exploded/)).toBeNull();
  });

  it('maps a weak-password refusal and a rate limit to their own copy', async () => {
    mockAuth.signUp.mockResolvedValueOnce({
      data: null,
      error: { code: 'weak_password', status: 422, message: 'x' },
    });
    await openSignUp();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await settle();
    expect(screen.getByText(t('authErrWeakPassword'))).toBeTruthy();
    mockAuth.signUp.mockResolvedValueOnce({
      data: null,
      error: { code: 'over_email_send_rate_limit', status: 429, message: 'x' },
    });
    press(t('authCreateAction'));
    await settle();
    expect(screen.getByText(t('authErrRateLimited'))).toBeTruthy();
  });

  it('lets the password be shown and hidden', async () => {
    await openSignUp();
    expect(screen.getByLabelText(t('authPassword')).props.secureTextEntry).toBe(true);
    press(t('authShowPassword'));
    expect(screen.getByLabelText(t('authPassword')).props.secureTextEntry).toBe(false);
  });
});

describe('A-04 log in', () => {
  it('signs in with the typed email and password', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    await openLogIn();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: VALID_PASSWORD,
    });
  });

  it('logs in from the keyboard’s own Enter in the password field', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    await openLogIn();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    const calls = mockAuth.signInWithPassword.mock.calls.length;
    await act(async () => {
      fireEvent(screen.getByLabelText(t('authPassword')), 'submitEditing');
    });
    await settle();
    expect(mockAuth.signInWithPassword).toHaveBeenCalledTimes(calls + 1);
  });

  // The server says user_banned for a closed account whatever password is typed, so a second message would tell a stranger
  // that the address had an account (PRD 5.1). One message covers both, and still tells its owner what may have happened.
  it.each([
    ['a wrong password', { code: 'invalid_credentials', message: 'Invalid login credentials' }],
    ['a closed account', { code: 'user_banned', message: 'User is banned' }],
  ])('answers %s with the same words, which name both reasons', async (_, failure) => {
    mockAuth.signInWithPassword.mockResolvedValue({
      data: null,
      error: { status: 400, ...failure },
    });
    await openLogIn();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(
      screen.getByText(/^That email and password do not match, or the account was closed\./),
    ).toBeTruthy();
  });

  it('shows no server text for an unknown failure on log in', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({
      data: null,
      error: { code: 'unexpected_failure', status: 500, message: 'RAW-SERVER-TEXT' },
    });
    await openLogIn();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(screen.queryByText(/RAW-SERVER-TEXT/)).toBeNull();
    expect(screen.getByText(t('authErrGeneric'))).toBeTruthy();
  });

  it('sends an unverified address to the verify screen, which says nothing was sent yet and asks for an email first', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({
      data: null,
      error: { code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' },
    });
    await openLogIn();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(screen.getByText(t('authVerifyTitle'))).toBeTruthy();
    expect(screen.getByText(tf('authVerifyUnsent', { email: 'a@example.com' }))).toBeTruthy();
    // No code was sent on the way here, so coming back gives no new tries against an old one.
    expect(screen.getByLabelText(t('authCodeVerify')).props.accessibilityState.disabled).toBe(true);
    mockAuth.resend.mockResolvedValue({ data: {}, error: null });
    press(t('authResend'));
    await settle();
    expect(mockAuth.resend).toHaveBeenCalledWith(expect.objectContaining({ type: 'signup' }));
    expect(screen.getByText(tf('authVerifyBody', { email: 'a@example.com' }))).toBeTruthy();
    expect(screen.getByLabelText(t('authCodeVerify')).props.accessibilityState.disabled).toBe(
      false,
    );
  });
});

describe('A-05a password reset request', () => {
  it('asks for the address, sends the link with the redirect, and answers the same for any address', async () => {
    mockAuth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    await openLogIn();
    press(t('authForgot'));
    type(t('authEmail'), 'nobody@example.com');
    press(t('authResetSend'));
    await settle();
    expect(mockAuth.resetPasswordForEmail).toHaveBeenCalledWith('nobody@example.com', {
      redirectTo: 'fitlog://auth/callback',
    });
    expect(screen.getByText(t('authResetSentBody'))).toBeTruthy();
    expect(screen.queryByText(/no account|not found|unknown/i)).toBeNull();
  });

  it('refuses a malformed address and shows a rate limit in plain words', async () => {
    await openLogIn();
    press(t('authForgot'));
    type(t('authEmail'), 'nope');
    press(t('authResetSend'));
    expect(screen.getByText(t('authErrInvalidEmail'))).toBeTruthy();
    expect(mockAuth.resetPasswordForEmail).not.toHaveBeenCalled();
    mockAuth.resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: { code: 'over_email_send_rate_limit', status: 429, message: 'x' },
    });
    type(t('authEmail'), 'a@example.com');
    press(t('authResetSend'));
    await settle();
    expect(screen.getByText(t('authErrRateLimited'))).toBeTruthy();
  });
});

describe('A-06 verify email', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('holds Resend for the resend delay, then sends another link and starts the delay again', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    mockAuth.resend.mockResolvedValue({ data: {}, error: null });
    await openSignUp();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(
      screen.getByLabelText(tf('authResendIn', { seconds: RESEND_SECONDS })).props
        .accessibilityState.disabled,
    ).toBe(true);
    for (let second = 0; second < RESEND_SECONDS; second++)
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    press(t('authResend'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockAuth.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'a@example.com',
      options: { emailRedirectTo: 'fitlog://auth/callback' },
    });
    expect(screen.getByText(t('authResent'))).toBeTruthy();
    expect(screen.getByLabelText(tf('authResendIn', { seconds: RESEND_SECONDS }))).toBeTruthy();
  });

  it('takes the code from the email, for a member who reads their mail on another device', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    mockAuth.verifyOtp.mockResolvedValue({ data: {}, error: null });
    await openSignUp();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    type(t('authCodeLabel'), '123456');
    press(t('authCodeVerify'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({
      email: 'a@example.com',
      token: '123456',
      type: 'email',
    });
  });

  it('takes the code for as long as the email says it works, not for five minutes', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    await openSignUp();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    const later = async (seconds: number) => {
      jest.setSystemTime(Date.now() + seconds * 1000);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    };
    await later(SIGNUP_CODE_LIFE_SECONDS - 60);
    expect(screen.queryByText(t('authErrCodeExpired'))).toBeNull();
    await later(60);
    expect(screen.getByText(t('authErrCodeExpired'))).toBeTruthy();
  });

  it('can change the email address', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    await openSignUp();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    press(t('authChangeEmail'));
    expect(screen.getByText(t('authCreateTitle'))).toBeTruthy();
  });
});
