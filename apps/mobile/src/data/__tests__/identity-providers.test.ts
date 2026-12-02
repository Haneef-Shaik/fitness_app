import { createProviderAdapter, type ProviderAuthClient, type ProviderConfiguration } from '../identity-providers';

const nonce = { randomHex: () => 'raw-nonce', sha256Hex: async (text: string) => `sha256(${text})` };
function setup({ cancelled = false } = {}) {
  const credential = jest.fn(async ({ hashedNonce }: { hashedNonce: string }) => (cancelled ? null : { idToken: `token-for-${hashedNonce}` }));
  const configuration: ProviderConfiguration = { google: { authProvider: 'google', credential }, apple: { authProvider: 'apple', credential } };
  const auth = { signInWithIdToken: jest.fn(), linkIdentity: jest.fn() } as unknown as jest.Mocked<ProviderAuthClient>;
  const beginLink = jest.fn(async () => ({ error: null as null | { message: string; code?: string } }));
  return { credential, auth, beginLink, adapter: createProviderAdapter(configuration, auth, beginLink, nonce) };
}

test('sign-in sends the provider token with the raw nonce whose hash the provider signed', async () => {
  const { auth, adapter, credential } = setup();
  auth.signInWithIdToken.mockResolvedValue({ data: { session: {} }, error: null });
  await expect(adapter.signIn('apple')).resolves.toEqual({ status: 'signed_in' });
  expect(credential).toHaveBeenCalledWith({ provider: 'apple', hashedNonce: 'sha256(raw-nonce)' });
  expect(auth.signInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'token-for-sha256(raw-nonce)', nonce: 'raw-nonce' });
});

test('a cancelled provider sheet never reaches the server', async () => {
  const { auth, adapter, beginLink } = setup({ cancelled: true });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'cancelled' });
  expect(auth.signInWithIdToken).not.toHaveBeenCalled();
  await expect(adapter.link('google')).resolves.toEqual({ status: 'cancelled' });
  expect(beginLink).toHaveBeenCalledWith('google'); expect(auth.linkIdentity).not.toHaveBeenCalled();
});

test('the server link guard reads as an existing account, never as a merge; other failures stay failures', async () => {
  const { auth, adapter } = setup();
  auth.signInWithIdToken.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Error creating identity', status: 500, code: 'unexpected_failure' } });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'account_exists' });
  auth.signInWithIdToken.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Database error', status: 500, code: 'unexpected_failure' } });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'failed', reason: 'unexpected_failure' });
  auth.signInWithIdToken.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Unverified email with google', status: 422, code: 'provider_email_needs_verification' } });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'failed', reason: 'provider_email_needs_verification' });
  auth.signInWithIdToken.mockResolvedValueOnce({ data: { session: null }, error: null });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'failed', reason: 'no_session' });
});

test('linking asks the server first and stops when the account may not link', async () => {
  const { auth, adapter, beginLink } = setup();
  beginLink.mockResolvedValueOnce({ error: { message: 'Active account required', code: '42501' } });
  await expect(adapter.link('apple')).resolves.toEqual({ status: 'not_allowed', reason: '42501' });
  beginLink.mockResolvedValueOnce({ error: { message: 'This provider is already linked', code: '23505' } });
  await expect(adapter.link('apple')).resolves.toEqual({ status: 'already_linked', reason: '23505' });
  expect(auth.linkIdentity).not.toHaveBeenCalled();
  auth.linkIdentity.mockResolvedValueOnce({ data: {}, error: null });
  await expect(adapter.link('apple')).resolves.toEqual({ status: 'linked' });
  expect(auth.linkIdentity).toHaveBeenCalledWith({ provider: 'apple', token: 'token-for-sha256(raw-nonce)', nonce: 'raw-nonce' });
  auth.linkIdentity.mockResolvedValueOnce({ data: {}, error: { message: 'Identity is already linked to another user', status: 422, code: 'identity_already_exists' } });
  await expect(adapter.link('apple')).resolves.toEqual({ status: 'already_linked', reason: 'identity_already_exists' });
});
