import { createFirstRun } from '../first-run';
import { fakeProviderConfiguration } from '../fake-credentials';
import { providerConfiguration, providerOutcomeKey } from '../provider-sign-in';
import { OWNER, memoryStore } from './support';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('@/lib/supabase', () => ({ supabase: null, requireBackend: () => ({}) }));
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(n).fill(1),
  digestStringAsync: async (_a: string, text: string) => `sha(${text})`,
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

describe('first-run position and the admitted record, per account on the device', () => {
  it('no marker means finished; begin starts at targets and each advance is kept', async () => {
    const store = memoryStore();
    const run = createFirstRun(store);
    expect(await run.current(OWNER)).toBe('finished');
    await run.begin(OWNER);
    expect(await run.current(OWNER)).toBe('targets');
    await run.advance(OWNER, 'plan');
    // A new object over the same storage is a relaunch after a kill.
    expect(await createFirstRun(store).current(OWNER)).toBe('plan');
    await run.advance(OWNER, 'done');
    expect(await run.current(OWNER)).toBe('done');
  });

  it('treats an unknown stored word as finished rather than guessing a step', async () => {
    const store = memoryStore();
    await store.setItem(`fitlog.firstrun.${OWNER}`, 'something-else');
    expect(await createFirstRun(store).current(OWNER)).toBe('finished');
  });

  it("clear removes the position and the admitted record, and one account never sees another's", async () => {
    const store = memoryStore();
    const run = createFirstRun(store);
    const other = '00000000-0000-4000-8000-000000000002';
    await run.begin(OWNER);
    await run.markAdmitted(OWNER);
    expect(await run.wasAdmitted(OWNER)).toBe(true);
    expect(await run.wasAdmitted(other)).toBe(false);
    expect(await run.current(other)).toBe('finished');
    await run.clear(OWNER);
    expect(await run.wasAdmitted(OWNER)).toBe(false);
    expect(await run.current(OWNER)).toBe('finished');
    expect(store.kept.size).toBe(0);
  });

  it('refuses a key built from anything but an account id', async () => {
    const run = createFirstRun(memoryStore());
    await expect(run.current('../../etc')).rejects.toThrow('Invalid account');
  });
});

describe('Google and Apple credential sources', () => {
  it('has none in a normal build, so the welcome screen draws no provider button', () => {
    expect(process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL).toBeUndefined();
    expect(providerConfiguration()).toBeNull();
  });

  it('the local fake source accepts only a plain local http URL', () => {
    expect(() => fakeProviderConfiguration('https://accounts.google.com')).toThrow('local http');
    expect(() => fakeProviderConfiguration('http://accounts.google.com:80')).toThrow('local http');
    expect(() => fakeProviderConfiguration('http://10.0.2.2:56430/')).toThrow('local http');
    expect(() => fakeProviderConfiguration('http://10.0.2.2:56430')).not.toThrow();
    for (const bad of [
      'http://10.0.2.2:80@evil.example',
      'http://localhost.evil.example:80',
      'http://evil.example/http://10.0.2.2:80',
      'http://192.168.1.20:56430',
      'http://host.docker.internal:56430',
      'http://127.0.0.1',
      'ftp://127.0.0.1:56430',
      ' http://127.0.0.1:56430',
    ])
      expect(() => fakeProviderConfiguration(bad)).toThrow('local http');
    expect(() => fakeProviderConfiguration('http://localhost:56430')).not.toThrow();
  });

  it('asks the local issuer for a token with the hashed nonce and maps both providers to its slot', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ idToken: 'signed.token.value' }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const configuration = fakeProviderConfiguration('http://10.0.2.2:56430');
    expect(configuration.google.authProvider).toBe('keycloak');
    expect(configuration.apple.authProvider).toBe('keycloak');
    await expect(
      configuration.apple.credential({ provider: 'apple', hashedNonce: 'abc+/=' }),
    ).resolves.toEqual({ idToken: 'signed.token.value' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://10.0.2.2:56430/mint?provider=apple&nonce=abc%2B%2F%3D',
    );
  });

  it('a 204 from the issuer is a cancelled sheet, and a failure or a token-less answer is an error', async () => {
    const configuration = fakeProviderConfiguration('http://127.0.0.1:56430');
    const answer = (status: number, body: object = {}) =>
      (global.fetch = jest.fn(async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
      })) as unknown as typeof fetch);
    answer(204);
    await expect(
      configuration.google.credential({ provider: 'google', hashedNonce: 'n' }),
    ).resolves.toBeNull();
    answer(500);
    await expect(
      configuration.google.credential({ provider: 'google', hashedNonce: 'n' }),
    ).rejects.toThrow('500');
    answer(200, {});
    await expect(
      configuration.google.credential({ provider: 'google', hashedNonce: 'n' }),
    ).rejects.toThrow('no token');
  });

  it('maps each outcome to copy: sign-in and a cancelled sheet say nothing, a clash and a failure do', () => {
    expect(providerOutcomeKey({ status: 'signed_in' })).toBeNull();
    expect(providerOutcomeKey({ status: 'cancelled' })).toBeNull();
    expect(providerOutcomeKey({ status: 'account_exists' })).toBe('authErrProviderExists');
    expect(providerOutcomeKey({ status: 'closed' })).toBe('authErrClosed');
    expect(providerOutcomeKey({ status: 'failed', reason: 'x' })).toBe('authErrProviderFailed');
    expect(providerOutcomeKey({ status: 'not_allowed', reason: 'x' })).toBe(
      'authErrProviderFailed',
    );
  });
});
