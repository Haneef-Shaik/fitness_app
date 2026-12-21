import { Platform } from 'react-native';
import { offeredSignIns, signInWithProvider } from '../provider-sign-in';

const mockOAuth = jest.fn();
const mockOpen = jest.fn();
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  supabase: {
    auth: {
      signInWithOAuth: (...a: unknown[]) => mockOAuth(...a),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
  requireBackend: () => ({}),
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(n).fill(1),
  digestStringAsync: async (_a: string, text: string) => `sha(${text})`,
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));
jest.mock('expo-linking', () => ({ createURL: () => 'fitlog://auth/callback' }));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (...a: unknown[]) => mockOpen(...a),
  maybeCompleteAuthSession: () => ({ type: 'failed' }),
}));

const WEB_CLIENT = '1234567890-web.apps.googleusercontent.com';
const original = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const OS = Platform.OS;
const setOs = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { value: os });
afterEach(() => {
  if (original === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  else process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = original;
  setOs(OS);
  mockOAuth.mockReset();
  mockOpen.mockReset();
});

describe('Google sign-in is Supabase’s own OAuth flow', () => {
  it('is not offered on the web, whose callback the hosted allow-list does not hold yet', () => {
    setOs('web');
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_CLIENT;
    expect(offeredSignIns()).toEqual([]);
  });

  it.each(['android', 'ios'] as const)(
    'is offered on %s once the environment has Google set up, and Apple is not',
    (os) => {
      setOs(os);
      process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_CLIENT;
      expect(offeredSignIns()).toEqual(['google']);
    },
  );

  it('is not offered while the environment has no Google set up', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    expect(offeredSignIns()).toEqual([]);
  });

  it('signs in on a phone through the in-app browser, back to the app callback', async () => {
    setOs('android');
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_CLIENT;
    mockOAuth.mockResolvedValue({
      data: { url: 'https://x.supabase.co/auth/v1/authorize' },
      error: null,
    });
    mockOpen.mockResolvedValue({ type: 'cancel' });
    await expect(signInWithProvider('google')).resolves.toEqual({ status: 'cancelled' });
    expect(mockOAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'google',
        options: expect.objectContaining({
          redirectTo: 'fitlog://auth/callback',
          skipBrowserRedirect: true,
        }),
      }),
    );
    expect(mockOpen).toHaveBeenCalledWith(
      'https://x.supabase.co/auth/v1/authorize',
      'fitlog://auth/callback',
    );
  });

  it('Apple has no flow in this build', async () => {
    await expect(signInWithProvider('apple')).resolves.toMatchObject({ status: 'failed' });
  });
});
