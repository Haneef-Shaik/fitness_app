import {
  createProviderAdapter,
  subjectOf,
  type ProviderAuthClient,
  type ProviderConfiguration,
} from '../identity-providers';

const nonce = {
  randomHex: () => 'raw-nonce',
  sha256Hex: async (text: string) => `sha256(${text})`,
};
const encode = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A token shaped like a provider ID token; the adapter only reads its subject, and Auth verifies the real thing. */
const idToken = (claims: object) => `${encode({ alg: 'RS256' })}.${encode(claims)}.signature`;
function setup({
  cancelled = false,
  token = (hashedNonce: string) => idToken({ sub: 'provider-sub', nonce: hashedNonce }),
} = {}) {
  const credential = jest.fn(async ({ hashedNonce }: { hashedNonce: string }) =>
    cancelled ? null : { idToken: token(hashedNonce) },
  );
  const configuration: ProviderConfiguration = {
    google: { authProvider: 'google', credential },
    apple: { authProvider: 'apple', credential },
  };
  const auth = {
    signInWithIdToken: jest.fn(),
    linkIdentity: jest.fn(),
  } as unknown as jest.Mocked<ProviderAuthClient>;
  const beginLink = jest.fn(async (_provider: string, _subject: string) => ({
    error: null as null | { message: string; code?: string },
  }));
  return {
    credential,
    auth,
    beginLink,
    adapter: createProviderAdapter(configuration, auth, beginLink, nonce),
  };
}
const signed = idToken({ sub: 'provider-sub', nonce: 'sha256(raw-nonce)' });

test('sign-in sends the provider token with the raw nonce whose hash the provider signed', async () => {
  const { auth, adapter, credential } = setup();
  auth.signInWithIdToken.mockResolvedValue({ data: { session: {} }, error: null });
  await expect(adapter.signIn('apple')).resolves.toEqual({ status: 'signed_in' });
  expect(credential).toHaveBeenCalledWith({ provider: 'apple', hashedNonce: 'sha256(raw-nonce)' });
  expect(auth.signInWithIdToken).toHaveBeenCalledWith({
    provider: 'apple',
    token: signed,
    nonce: 'raw-nonce',
  });
});

test('a cancelled provider sheet never reaches the server and leaves no link request', async () => {
  const { auth, adapter, beginLink } = setup({ cancelled: true });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'cancelled' });
  expect(auth.signInWithIdToken).not.toHaveBeenCalled();
  await expect(adapter.link('google')).resolves.toEqual({ status: 'cancelled' });
  expect(beginLink).not.toHaveBeenCalled();
  expect(auth.linkIdentity).not.toHaveBeenCalled();
});

test('the server link guard reads as an existing account, never as a merge; other failures stay failures', async () => {
  const { auth, adapter } = setup();
  auth.signInWithIdToken.mockResolvedValueOnce({
    data: { session: null },
    error: { message: 'Error creating identity', status: 500, code: 'unexpected_failure' },
  });
  await expect(adapter.signIn('google')).resolves.toEqual({ status: 'account_exists' });
  auth.signInWithIdToken.mockResolvedValueOnce({
    data: { session: null },
    error: { message: 'Database error', status: 500, code: 'unexpected_failure' },
  });
  await expect(adapter.signIn('google')).resolves.toEqual({
    status: 'failed',
    reason: 'unexpected_failure',
  });
  auth.signInWithIdToken.mockResolvedValueOnce({
    data: { session: null },
    error: {
      message: 'Unverified email with google',
      status: 422,
      code: 'provider_email_needs_verification',
    },
  });
  await expect(adapter.signIn('google')).resolves.toEqual({
    status: 'failed',
    reason: 'provider_email_needs_verification',
  });
  auth.signInWithIdToken.mockResolvedValueOnce({
    data: { session: null },
    error: { message: 'Network request failed' },
  });
  await expect(adapter.signIn('google')).resolves.toEqual({
    status: 'failed',
    reason: 'Network request failed',
  });
  auth.signInWithIdToken.mockResolvedValueOnce({ data: { session: null }, error: null });
  await expect(adapter.signIn('google')).resolves.toEqual({
    status: 'failed',
    reason: 'no_session',
  });
});

test('linking asks the server for exactly the chosen provider account, then links it', async () => {
  const { auth, adapter, beginLink } = setup();
  beginLink.mockResolvedValueOnce({ error: { message: 'Active account required', code: '42501' } });
  await expect(adapter.link('apple')).resolves.toEqual({ status: 'not_allowed', reason: '42501' });
  expect(beginLink).toHaveBeenLastCalledWith('apple', 'provider-sub');
  beginLink.mockResolvedValueOnce({
    error: { message: 'This provider is already linked', code: '23505' },
  });
  await expect(adapter.link('apple')).resolves.toEqual({
    status: 'already_linked',
    reason: '23505',
  });
  expect(auth.linkIdentity).not.toHaveBeenCalled();
  auth.linkIdentity.mockResolvedValueOnce({ data: {}, error: null });
  await expect(adapter.link('apple')).resolves.toEqual({ status: 'linked' });
  expect(auth.linkIdentity).toHaveBeenCalledWith({
    provider: 'apple',
    token: signed,
    nonce: 'raw-nonce',
  });
});

test("link failures: another account's identity, an expired request, and other errors", async () => {
  const { auth, adapter } = setup();
  auth.linkIdentity.mockResolvedValueOnce({
    data: {},
    error: {
      message: 'Identity is already linked to another user',
      status: 422,
      code: 'identity_already_exists',
    },
  });
  await expect(adapter.link('apple')).resolves.toEqual({
    status: 'already_linked',
    reason: 'identity_already_exists',
  });
  auth.linkIdentity.mockResolvedValueOnce({
    data: {},
    error: { message: 'Error creating identity', status: 500, code: 'unexpected_failure' },
  });
  await expect(adapter.link('apple')).resolves.toEqual({
    status: 'not_allowed',
    reason: 'link_request_expired',
  });
  auth.linkIdentity.mockResolvedValueOnce({
    data: {},
    error: { message: 'Manual linking is disabled', status: 404, code: 'manual_linking_disabled' },
  });
  await expect(adapter.link('apple')).resolves.toEqual({
    status: 'failed',
    reason: 'manual_linking_disabled',
  });
});

test('a credential without a readable subject is never sent', async () => {
  const { auth, adapter, beginLink } = setup({ token: () => 'not-a-jwt' });
  await expect(adapter.link('google')).resolves.toEqual({
    status: 'failed',
    reason: 'invalid_token',
  });
  expect(beginLink).not.toHaveBeenCalled();
  expect(auth.linkIdentity).not.toHaveBeenCalled();
  expect(subjectOf(idToken({ sub: '' }))).toBeNull();
  expect(subjectOf(idToken({ sub: 'x'.repeat(256) }))).toBeNull();
  expect(subjectOf(idToken({ sub: 'a-b_c' }))).toBe('a-b_c');
});

test('a provider with no credential source is unavailable: it never reaches the server and leaves no link request', async () => {
  const auth = {
    signInWithIdToken: jest.fn(),
    linkIdentity: jest.fn(),
  } as unknown as jest.Mocked<ProviderAuthClient>;
  const beginLink = jest.fn(async () => ({ error: null }));
  const credential = jest.fn(async () => null);
  const adapter = createProviderAdapter(
    { google: { authProvider: 'google', credential } },
    auth,
    beginLink,
    nonce,
  );
  await expect(adapter.signIn('apple')).resolves.toEqual({
    status: 'failed',
    reason: 'unavailable',
  });
  await expect(adapter.link('apple')).resolves.toEqual({
    status: 'failed',
    reason: 'unavailable',
  });
  expect(credential).not.toHaveBeenCalled();
  expect(auth.signInWithIdToken).not.toHaveBeenCalled();
  expect(beginLink).not.toHaveBeenCalled();
});
