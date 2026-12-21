import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { AuthFlow } from '../AuthFlow';
import { CODE_LIFE_SECONDS, MAX_CODE_ATTEMPTS } from '../code-rules';
import { renderThemed } from './support';

// G13.test (D24): every A-11 and A-12 error state, drawn from the real screens, asserted against the literal English and Hindi text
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
async function submitCode(code = CODE) {
  type(t('authCodeLabel'), code);
  press(t('authCodeVerify'));
  await settle();
}

type Text = Record<
  | 'invalidPhone'
  | 'smsFailed'
  | 'rateLimited'
  | 'phoneOff'
  | 'codeFormat'
  | 'wrong'
  | 'expired'
  | 'locked'
  | 'notVerified'
  | 'badLogin'
  | 'network',
  string
>;
const TEXT: Record<'en' | 'hi', Text> = {
  en: {
    invalidPhone: 'Enter your 10-digit mobile number.',
    smsFailed: 'We could not send a code to that number. Check the number, or sign in with email.',
    rateLimited: 'Too many tries. Wait a few minutes and try again.',
    phoneOff: 'Phone sign-in is not available right now. Use email instead.',
    codeFormat: 'Enter the 6 digits of the code.',
    wrong: 'That code is wrong or has expired. Check it, or send a new code.',
    expired: 'This code has expired. Send a new one.',
    locked: 'Too many wrong codes. Send a new code to try again.',
    notVerified: 'Verify your phone first. We are sending you a code.',
    badLogin: 'That number and password do not match. Check them and try again.',
    network: 'No connection. Check your internet and try again.',
  },
  hi: {
    invalidPhone: 'अपना 10 अंकों का मोबाइल नंबर लिखें।',
    smsFailed: 'हम उस नंबर पर कोड नहीं भेज सके। नंबर जाँचें, या ईमेल से साइन इन करें।',
    rateLimited: 'बहुत ज़्यादा कोशिशें हुईं। कुछ मिनट रुककर फिर कोशिश करें।',
    phoneOff: 'फ़ोन से साइन-इन अभी उपलब्ध नहीं है। ईमेल इस्तेमाल करें।',
    codeFormat: 'कोड के 6 अंक लिखें।',
    wrong: 'वह कोड ग़लत है या पुराना हो गया है। जाँचें, या नया कोड भेजें।',
    expired: 'इस कोड का समय पूरा हो गया। नया कोड भेजें।',
    locked: 'बहुत ग़लत कोड डाले गए। दोबारा कोशिश के लिए नया कोड भेजें।',
    notVerified: 'पहले अपना फ़ोन पक्का करें। हम आपको कोड भेज रहे हैं।',
    badLogin: 'वह नंबर और पासवर्ड मेल नहीं खाते। जाँचकर फिर कोशिश करें।',
    network: 'कनेक्शन नहीं है। इंटरनेट जाँचें और फिर कोशिश करें।',
  },
};

describe.each(['en', 'hi'] as const)('every error state, rendered, in %s', (locale) => {
  const text = TEXT[locale];
  beforeEach(() => setCurrentLocale(locale));

  async function sendToNumber(number = PHONE) {
    await open('authGetStarted');
    pick(t('authMethodPhone'), t('authMethodCode'));
    type(t('authPhone'), number);
    press(t('authSendCode'));
    await settle();
  }
  const shows = (message: string) => expect(screen.getByText(message)).toBeTruthy();

  it('a malformed number is refused with its own line and nothing is sent', async () => {
    await sendToNumber('12345');
    shows(text.invalidPhone);
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it.each([
    ['sms_send_failed', 422, 'smsFailed'],
    ['over_sms_send_rate_limit', 429, 'rateLimited'],
    ['phone_provider_disabled', 400, 'phoneOff'],
  ] as const)(
    'sending the code fails with %s: the line is shown and the number stays',
    async (code, status, state) => {
      mockAuth.signInWithOtp.mockResolvedValue(fail(code, status));
      await sendToNumber();
      shows(text[state]);
      expect(screen.getByLabelText(t('authPhone'))).toBeTruthy();
      expect(screen.queryByText(/raw server text/)).toBeNull();
    },
  );

  it('a code of the wrong length is refused on the screen, without asking the server', async () => {
    await sendToNumber();
    await submitCode('123');
    shows(text.codeFormat);
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('a wrong code says so; five wrong codes lock the screen', async () => {
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired', 403));
    await sendToNumber();
    await submitCode();
    shows(text.wrong);
    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) await submitCode();
    shows(text.locked);
  });

  it('a code left for five minutes is shown as expired', async () => {
    jest.useFakeTimers();
    await sendToNumber();
    await act(async () => {
      jest.advanceTimersByTime((CODE_LIFE_SECONDS + 1) * 1000);
    });
    shows(text.expired);
  });

  it('a lost connection while verifying is said in words', async () => {
    await sendToNumber();
    mockAuth.verifyOtp.mockResolvedValue({
      data: {},
      error: { status: 0, message: 'fetch failed' },
    });
    await submitCode();
    shows(text.network);
  });

  async function logInByPhone() {
    await open('authHaveAccount');
    press(t('authMethodPhone'));
    type(t('authPhone'), PHONE);
    type(t('authPassword'), PASSWORD);
    press(t('authLoginAction'));
    await settle();
  }

  it('log in by phone and password: a wrong password is worded for a number', async () => {
    mockAuth.signInWithPassword.mockResolvedValue(fail('invalid_credentials'));
    await logInByPhone();
    shows(text.badLogin);
  });

  it('log in by phone and password with an unverified phone: a code is sent and A-12 says why', async () => {
    mockAuth.signInWithPassword.mockResolvedValue(fail('phone_not_confirmed'));
    await logInByPhone();
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
      phone: E164,
      options: { shouldCreateUser: true },
    });
    expect(screen.getByLabelText(t('authCodeLabel'))).toBeTruthy();
    shows(text.notVerified);
  });
});
