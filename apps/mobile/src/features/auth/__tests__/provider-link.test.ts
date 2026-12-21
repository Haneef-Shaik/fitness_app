import { Platform } from 'react-native';
import { linkWithProvider, signInWithProvider } from '../provider-sign-in';

const mockSupabase = {
  auth: { signInWithIdToken: jest.fn(), linkIdentity: jest.fn() },
  rpc: jest.fn(),
};
const mockNative = { signIn: jest.fn() };

jest.mock('@/lib/supabase', () => ({
  get supabase() {
    return mockSupabase;
  },
  requireBackend: () => ({}),
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(n).fill(1),
  digestStringAsync: async (_a: string, text: string) => `sha(${text})`,
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));
jest.mock('expo', () => ({ requireNativeModule: () => mockNative }));

const encode = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = `${encode({ alg: 'RS256' })}.${encode({ sub: 'google-sub-1' })}.sig`;
const RAW_NONCE = '01'.repeat(32);

const original = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const OS = Platform.OS;
beforeEach(() => {
  Object.defineProperty(Platform, 'OS', { value: 'android' });
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web.apps.googleusercontent.com';
  mockNative.signIn.mockResolvedValue(token);
  mockSupabase.rpc.mockResolvedValue({ data: 'request-id', error: null });
  mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { session: {} }, error: null });
  mockSupabase.auth.linkIdentity.mockResolvedValue({ data: {}, error: null });
});
afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: OS });
  if (original === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  else process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = original;
});

describe('Google through the real source and the app adapter', () => {
  it('sign-in no longer uses the native sheet: Supabase OAuth owns it (google-oauth.ts), so no ID token is sent', async () => {
    await signInWithProvider('google');
    expect(mockNative.signIn).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signInWithIdToken).not.toHaveBeenCalled();
  });

  it('a cancelled picker while linking is a cancelled outcome and sends nothing to Auth', async () => {
    mockNative.signIn.mockResolvedValue(null);
    await expect(linkWithProvider('google')).resolves.toEqual({ status: 'cancelled' });
    expect(mockNative.signIn).toHaveBeenCalledWith(
      'web.apps.googleusercontent.com',
      `sha(${RAW_NONCE})`,
    );
    expect(mockSupabase.rpc).not.toHaveBeenCalled();
    expect(mockSupabase.auth.linkIdentity).not.toHaveBeenCalled();
  });

  it('Apple is unavailable: no sheet, no request', async () => {
    await expect(signInWithProvider('apple')).resolves.toEqual({
      status: 'failed',
      reason: 'unavailable',
    });
    expect(mockNative.signIn).not.toHaveBeenCalled();
  });

  it('links by recording the request for exactly the picked account, then linking that token', async () => {
    await expect(linkWithProvider('google')).resolves.toEqual({ status: 'linked' });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('begin_identity_link_v1', {
      p_provider: 'google',
      p_subject: 'google-sub-1',
    });
    expect(mockSupabase.auth.linkIdentity).toHaveBeenCalledWith({
      provider: 'google',
      token,
      nonce: RAW_NONCE,
    });
    expect(mockSupabase.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      mockSupabase.auth.linkIdentity.mock.invocationCallOrder[0] as number,
    );
  });

  it('does not link when the server refuses the request, and says why in the outcome', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'dup', code: '23505' } });
    await expect(linkWithProvider('google')).resolves.toEqual({
      status: 'already_linked',
      reason: '23505',
    });
    expect(mockSupabase.auth.linkIdentity).not.toHaveBeenCalled();
  });

  it('is a failure, not a crash, when there is no backend or no source', async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    await expect(linkWithProvider('google')).resolves.toEqual({
      status: 'failed',
      reason: 'unavailable',
    });
  });
});
