/** G15.app: the phone's side of pro_status_v1 and store-v1/verify. The server's codes pick the outcome; nothing is cached. */
import { asProError, nativeProPort, proClient, ProError, type ProPort } from '../pro';

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
let mockSession: { user: { id: string }; access_token: string } | null = null;
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: mockRpc,
    functions: { invoke: mockInvoke },
    auth: { getSession: async () => ({ data: { session: mockSession } }) },
  }),
}));

const STATUS = {
  entitlement: {
    state: 'free',
    entitled: false,
    source: null,
    expiresAt: null,
    graceUntil: null,
    willRenew: false,
    pending: false,
  },
  allowance: {
    day: '2026-12-24',
    resetsAt: '2026-12-25T00:00:00.000Z',
    text: { limit: 20, used: 0, remaining: 20 },
    photo: { limit: 10, used: 0, remaining: 10 },
  },
};
const port = (over: Partial<ProPort> = {}): ProPort => ({
  status: jest.fn(async () => STATUS),
  verify: jest.fn(async () => ({ outcome: 'applied', status: STATUS })),
  ...over,
});
const httpError = (code: string, name = 'FunctionsHttpError') => ({
  name,
  message: 'Edge Function returned a non-2xx status code',
  context: { json: async () => ({ code, message: 'server words that are never shown' }) },
});

beforeEach(() => {
  mockSession = { user: { id: 'me' }, access_token: 'jwt-me' };
  mockRpc.mockReset();
  mockInvoke.mockReset();
});

test('status is the server answer in the contract shape, and a malformed one is refused', async () => {
  await expect(proClient(port()).status()).resolves.toEqual(STATUS);
  const odd = port({ status: async () => ({ entitlement: { state: 'gold' } }) });
  await expect(proClient(odd).status()).rejects.toEqual(new ProError('failed'));
});

test('verify sends exactly the store and its token, and returns the server status', async () => {
  const calls = port();
  await expect(proClient(calls).verify('play', 'tok-1')).resolves.toEqual({
    outcome: 'applied',
    status: STATUS,
  });
  expect(calls.verify).toHaveBeenCalledWith({ provider: 'play', token: 'tok-1' });
});

test('an empty token or a bad store name is never sent', async () => {
  const calls = port();
  await expect(proClient(calls).verify('play', '')).rejects.toBeInstanceOf(ProError);
  await expect(proClient(calls).verify('Play Store', 'x')).rejects.toBeInstanceOf(ProError);
  expect(calls.verify).not.toHaveBeenCalled();
});

test.each([
  ['STORE_NOT_CONFIGURED', 'not_configured'],
  ['PURCHASE_IN_USE', 'in_use'],
  ['PURCHASE_NOT_FOUND', 'not_found'],
  ['ACCOUNT_UNAVAILABLE', 'account'],
  ['UNAUTHORIZED', 'unauthorized'],
  ['TRY_AGAIN', 'failed'],
  ['STORE_UNAVAILABLE', 'failed'],
  ['NOT_RECORDED', 'failed'],
])('the function code %s is the outcome %s', async (code, outcome) => {
  mockInvoke.mockResolvedValue({ data: null, error: httpError(code) });
  await expect(proClient(nativeProPort('me')).verify('play', 't')).rejects.toEqual(
    new ProError(outcome as ProError['code']),
  );
});

test('the native port asks pro_status_v1 and posts to store-v1/verify', async () => {
  mockRpc.mockResolvedValue({ data: STATUS, error: null });
  mockInvoke.mockResolvedValue({ data: { outcome: 'unchanged', status: STATUS }, error: null });
  const client = proClient(nativeProPort('me'));
  await client.status();
  await client.verify('play', 'tok-2');
  expect(mockRpc).toHaveBeenCalledWith('pro_status_v1');
  expect(mockInvoke).toHaveBeenCalledWith('store-v1/verify', {
    body: { provider: 'play', token: 'tok-2' },
    headers: { Authorization: 'Bearer jwt-me' },
  });
});

test('a purchase is never sent with another account’s session, or with none', async () => {
  for (const session of [null, { user: { id: 'someone-else' }, access_token: 'jwt-x' }]) {
    mockSession = session;
    await expect(proClient(nativeProPort('me')).verify('play', 't')).rejects.toEqual(
      new ProError('unauthorized'),
    );
  }
  expect(mockInvoke).not.toHaveBeenCalled();
});

test('no answer at all is offline, for the rpc and the function', async () => {
  mockInvoke.mockResolvedValue({
    data: null,
    error: { name: 'FunctionsFetchError', message: 'x' },
  });
  await expect(proClient(nativeProPort('me')).verify('play', 't')).rejects.toEqual(
    new ProError('offline'),
  );
  mockRpc.mockResolvedValue({
    data: null,
    error: { message: 'TypeError: Network request failed' },
  });
  await expect(proClient(nativeProPort('me')).status()).rejects.toEqual(new ProError('offline'));
});

test('anything else, including an unreadable error body, is failed and keeps no server words', async () => {
  mockInvoke.mockResolvedValue({
    data: null,
    error: { name: 'FunctionsHttpError', message: 'boom', context: { json: async () => null } },
  });
  await expect(proClient(nativeProPort('me')).verify('play', 't')).rejects.toEqual(
    new ProError('failed'),
  );
  expect(asProError(new Error('secret token abc')).message).toBe('pro:failed');
});
