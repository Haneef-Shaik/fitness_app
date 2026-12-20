import { Platform } from 'react-native';
import { providerConfiguration } from '../provider-sign-in';

jest.mock('@/lib/supabase', () => ({ supabase: null, requireBackend: () => ({}) }));
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(n).fill(1),
  digestStringAsync: async (_a: string, text: string) => `sha(${text})`,
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

const WEB_CLIENT = '1234567890-web.apps.googleusercontent.com';
const original = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const OS = Platform.OS;
const setOs = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { value: os });
afterEach(() => {
  if (original === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  else process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = original;
  setOs(OS);
});

describe('which providers a build offers', () => {
  it('offers Google alone on Android once the web client id is set, and never Apple', () => {
    setOs('android');
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_CLIENT;
    const configuration = providerConfiguration();
    expect(configuration).not.toBeNull();
    expect(configuration?.google?.authProvider).toBe('google');
    expect(configuration?.apple).toBeUndefined();
  });

  it('offers nothing while the web client id is unset or blank, so the buttons stay hidden', () => {
    setOs('android');
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    expect(providerConfiguration()).toBeNull();
    for (const blank of ['', '   ']) {
      process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = blank;
      expect(providerConfiguration()).toBeNull();
    }
  });

  it('offers nothing off Android, where the native sheet does not exist', () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_CLIENT;
    for (const os of ['ios', 'web'] as const) {
      setOs(os);
      expect(providerConfiguration()).toBeNull();
    }
  });
});
