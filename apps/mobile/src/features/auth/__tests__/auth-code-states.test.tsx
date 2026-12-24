import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { AuthFlow } from '../AuthFlow';
import { CODE_LIFE_SECONDS, MAX_CODE_ATTEMPTS } from '../code-rules';
import { renderThemed } from './support';

// G13.test (D24): every A-12 error state of the emailed code (no phone sign-in since 21 Dec 2026), drawn from the real screens, asserted against the literal English and Hindi text
// (not against t(), which could not tell a missing translation from a right one). The server is a double with the real answers.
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
async function submitCode(code = CODE) {
  type(t('authCodeLabel'), code);
  press(t('authCodeVerify'));
  await settle();
}

type Text = Record<
  'invalidEmail' | 'rateLimited' | 'codeFormat' | 'wrong' | 'expired' | 'locked' | 'network',
  string
>;
const TEXT: Record<'en' | 'hi', Text> = {
  en: {
    invalidEmail: 'Enter an email address like name@example.com.',
    rateLimited: 'Too many tries. Wait a few minutes and try again.',
    codeFormat: 'Enter all the digits of the code from the email.',
    wrong: 'That code is wrong or has expired. Check it, or send a new code.',
    expired: 'This code has expired. Send a new one.',
    locked: 'Too many wrong codes. Send a new code to try again.',
    network: 'No connection. Check your internet and try again.',
  },
  hi: {
    invalidEmail: 'name@example.com जैसा ईमेल पता लिखें।',
    rateLimited: 'बहुत ज़्यादा कोशिशें हुईं। कुछ मिनट रुककर फिर कोशिश करें।',
    codeFormat: 'ईमेल में आए कोड के सभी अंक लिखें।',
    wrong: 'वह कोड ग़लत है या पुराना हो गया है। जाँचें, या नया कोड भेजें।',
    expired: 'इस कोड का समय पूरा हो गया। नया कोड भेजें।',
    locked: 'बहुत ग़लत कोड डाले गए। दोबारा कोशिश के लिए नया कोड भेजें।',
    network: 'कनेक्शन नहीं है। इंटरनेट जाँचें और फिर कोशिश करें।',
  },
};

describe.each(['en', 'hi'] as const)('every error state, rendered, in %s', (locale) => {
  const text = TEXT[locale];
  beforeEach(() => setCurrentLocale(locale));

  async function sendToAddress(address = EMAIL) {
    await open('authGetStarted');
    press(t('authMethodCode'));
    type(t('authEmail'), address);
    press(t('authSendCode'));
    await settle();
  }
  const shows = (message: string) => expect(screen.getByText(message)).toBeTruthy();

  it('a malformed address is refused with its own line and nothing is sent', async () => {
    await sendToAddress('nope');
    shows(text.invalidEmail);
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('sending the code is rate limited: the line is shown and the address stays', async () => {
    mockAuth.signInWithOtp.mockResolvedValue(fail('over_email_send_rate_limit', 429));
    await sendToAddress();
    shows(text.rateLimited);
    expect(screen.getByLabelText(t('authEmail'))).toBeTruthy();
    expect(screen.queryByText(/raw server text/)).toBeNull();
  });

  it('a code of the wrong length is refused on the screen, without asking the server', async () => {
    await sendToAddress();
    await submitCode('123');
    shows(text.codeFormat);
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('a pasted code with a space in it reaches the server as eight digits', async () => {
    await sendToAddress();
    // changeText does not apply maxLength, which on a device would cut the last digit of the paste before it is cleaned.
    expect(screen.getByLabelText(t('authCodeLabel')).props.maxLength).toBe('8765 4321'.length);
    await submitCode('8765 4321');
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith(expect.objectContaining({ token: CODE }));
  });

  it('a six-digit code, as a server still set to six sends, reaches the server', async () => {
    await sendToAddress();
    await submitCode('123 456');
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith(expect.objectContaining({ token: '123456' }));
    expect(screen.queryByText(/8/)).toBeNull();
  });

  it('a wrong code says so; five wrong codes lock the screen', async () => {
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await sendToAddress();
    await submitCode();
    shows(text.wrong);
    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) await submitCode();
    shows(text.locked);
  });

  it('a code left for five minutes is shown as expired', async () => {
    jest.useFakeTimers();
    await sendToAddress();
    await act(async () => {
      jest.advanceTimersByTime((CODE_LIFE_SECONDS + 1) * 1000);
    });
    shows(text.expired);
  });

  it('a lost connection while verifying is said in words', async () => {
    await sendToAddress();
    mockAuth.verifyOtp.mockResolvedValue({
      data: {},
      error: { status: 0, message: 'fetch failed' },
    });
    await submitCode();
    shows(text.network);
  });
});
