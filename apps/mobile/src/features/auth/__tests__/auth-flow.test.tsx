import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { AuthFlow, RESEND_SECONDS } from '../AuthFlow';
import { renderThemed, settle } from './support';

const mockAuth = {
  signUp: jest.fn(),
  signInWithPassword: jest.fn(),
  resetPasswordForEmail: jest.fn(),
  resend: jest.fn(),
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

describe('A-03 sign up', () => {
  it('refuses a bad address and a password under twelve characters before any request', async () => {
    await openSignUp();
    type(t('authEmail'), 'not-an-address');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authCreateAction'));
    expect(screen.getByText(t('authErrInvalidEmail'))).toBeTruthy();
    type(t('authEmail'), 'a@example.com');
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

  it('says the email and password do not match without saying which is wrong', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({
      data: null,
      error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
    });
    await openLogIn();
    type(t('authEmail'), 'a@example.com');
    type(t('authPassword'), VALID_PASSWORD);
    press(t('authLoginAction'));
    await settle();
    expect(screen.getByText(t('authErrBadLogin'))).toBeTruthy();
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

  it('sends an unverified address to the verify screen, which can ask for another link', async () => {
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
