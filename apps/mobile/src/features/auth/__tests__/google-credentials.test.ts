import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  googleProviderSlot,
  loadNativeGoogle,
  type NativeGoogleCredential,
} from '../google-credentials';

const mockRequire = jest.fn();
jest.mock('expo', () => ({ requireNativeModule: (name: string) => mockRequire(name) }));

const WEB_CLIENT = '1234567890-web.apps.googleusercontent.com';
const request = { provider: 'google' as const, hashedNonce: 'hash-of-raw-nonce' };

function nativeReturning(result: string | null | Error) {
  const signIn = jest.fn(async (_webClientId: string, _hashedNonce: string) => {
    if (result instanceof Error) throw result;
    return result;
  });
  const native: NativeGoogleCredential = { signIn };
  return { native, signIn };
}

describe('the native Google credential source', () => {
  it('asks the picker for an ID token for the hashed nonce, with the web client id, and returns it', async () => {
    const { native, signIn } = nativeReturning('header.payload.signature');
    const slot = googleProviderSlot(WEB_CLIENT, () => native);
    expect(slot.authProvider).toBe('google');
    await expect(slot.credential(request)).resolves.toEqual({
      idToken: 'header.payload.signature',
    });
    expect(signIn).toHaveBeenCalledWith(WEB_CLIENT, 'hash-of-raw-nonce');
  });

  it('returns null, which the adapter reads as cancelled, when the member cancels the picker', async () => {
    const { native } = nativeReturning(null);
    const slot = googleProviderSlot(WEB_CLIENT, () => native);
    await expect(slot.credential(request)).resolves.toBeNull();
  });

  it('never loads the native module until a sign-in is asked for', () => {
    const load = jest.fn(() => nativeReturning('t').native);
    googleProviderSlot(WEB_CLIENT, load);
    expect(load).not.toHaveBeenCalled();
  });

  it('lets a native failure through, so the screen shows its failure copy rather than a cancel', async () => {
    const failure = Object.assign(new Error('no google account on this phone'), {
      code: 'ERR_NO_ACCOUNT',
    });
    const { native } = nativeReturning(failure);
    const slot = googleProviderSlot(WEB_CLIENT, () => native);
    await expect(slot.credential(request)).rejects.toBe(failure);
  });

  it('refuses an empty answer instead of sending a blank token to Auth', async () => {
    for (const empty of ['', '   ']) {
      const { native } = nativeReturning(empty);
      const slot = googleProviderSlot(WEB_CLIENT, () => native);
      await expect(slot.credential(request)).rejects.toThrow('no token');
    }
  });

  it('serves Google only: Apple is never answered by this source', async () => {
    const { native, signIn } = nativeReturning('t');
    const slot = googleProviderSlot(WEB_CLIENT, () => native);
    await expect(slot.credential({ provider: 'apple', hashedNonce: 'n' })).rejects.toThrow(
      'Google only',
    );
    expect(signIn).not.toHaveBeenCalled();
  });

  it('refuses to be built without a web client id', () => {
    for (const blank of ['', '  '])
      expect(() => googleProviderSlot(blank, () => nativeReturning('t').native)).toThrow(
        'web client id',
      );
  });

  it('a missing native module surfaces as the loader failing at use, never at import', () => {
    mockRequire.mockImplementation(() => {
      throw new Error('Cannot find native module');
    });
    expect(() => loadNativeGoogle()).toThrow('Cannot find native module');
  });

  it('trims the web client id and refuses a non-string answer from a misbehaving module', async () => {
    const { native, signIn } = nativeReturning('t.t.t');
    await googleProviderSlot(`  ${WEB_CLIENT}  `, () => native).credential(request);
    expect(signIn).toHaveBeenCalledWith(WEB_CLIENT, request.hashedNonce);
    const odd = { signIn: async () => undefined as unknown as string };
    await expect(googleProviderSlot(WEB_CLIENT, () => odd).credential(request)).rejects.toThrow(
      'no token',
    );
  });

  it('asks for the native module by the name the Kotlin module and its config declare', () => {
    mockRequire.mockReturnValue({ signIn: jest.fn() });
    loadNativeGoogle();
    expect(mockRequire).toHaveBeenCalledWith('FitlogGoogleCredential');
    const root = join(__dirname, '../../../../modules/fitlog-google-credential');
    const kotlin = readFileSync(
      join(
        root,
        'android/src/main/java/expo/modules/fitlogglecredential/FitlogGoogleCredentialModule.kt',
      ),
      'utf8',
    );
    const config = JSON.parse(readFileSync(join(root, 'expo-module.config.json'), 'utf8')) as {
      android: { modules: string[] };
    };
    expect(kotlin).toContain('Name("FitlogGoogleCredential")');
    expect(kotlin).toContain('package expo.modules.fitlogglecredential');
    expect(kotlin).toContain(
      'AsyncFunction("signIn") Coroutine { webClientId: String, hashedNonce: String ->',
    );
    expect(config.android.modules).toEqual([
      'expo.modules.fitlogglecredential.FitlogGoogleCredentialModule',
    ]);
    expect(kotlin).toContain('"ERR_NO_ACCOUNT"');
  });
});
