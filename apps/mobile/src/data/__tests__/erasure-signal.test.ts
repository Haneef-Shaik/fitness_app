import { confirmedErased, ERASURE_ASK_TIMEOUT_MS } from '../erasure-signal';

/**
 * PL-11: the phone deletes unsent data on `erased`, so only one reply counts: a 200 that is exactly {status:'erased'}. The
 * call carries no session.
 */
const USER = '00000000-0000-4000-8000-000000000001';
const URL_KEY = 'EXPO_PUBLIC_SUPABASE_URL';
const KEY_KEY = 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY';
const saved = [process.env[URL_KEY], process.env[KEY_KEY]];

beforeEach(() => {
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://backend.example';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
});
afterAll(() => {
  if (saved[0] === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  else process.env.EXPO_PUBLIC_SUPABASE_URL = saved[0];
  if (saved[1] === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  else process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = saved[1];
});

const reply = (status: number, body: unknown) =>
  jest.fn(async () => ({
    status,
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    },
  })) as unknown as jest.MockedFunction<typeof fetch>;

it('asks by POST with the publishable key and no session', async () => {
  const send = reply(200, { status: 'erased' });
  await expect(confirmedErased(USER, send)).resolves.toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0]!;
  expect(url).toBe('https://backend.example/rest/v1/rpc/account_erasure_status_v1');
  expect(init?.method).toBe('POST');
  expect(init?.headers).toEqual({
    apikey: 'sb_publishable_test',
    'Content-Type': 'application/json',
  });
  expect(JSON.parse(String(init?.body))).toEqual({ p_user: USER });
});

it.each([
  ['unknown', 200, { status: 'unknown' }],
  ['rate limited', 429, { code: 'PT429' }],
  ['an error status with an erased body', 500, { status: 'erased' }],
  ['more than the status', 200, { status: 'erased', at: '2026-12-01' }],
  ['another word', 200, { status: 'deleted' }],
  ['a bare string', 200, 'erased'],
  ['nothing', 200, null],
  ['a page that is not JSON', 200, new SyntaxError('<html>')],
])('is not erased on %s', async (_, status, body) => {
  await expect(confirmedErased(USER, reply(status, body))).resolves.toBe(false);
});

it('is not erased when the server cannot be reached', async () => {
  const send = jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as unknown as typeof fetch;
  await expect(confirmedErased(USER, send)).resolves.toBe(false);
});

it('gives up after the deadline, even if the request never settles', async () => {
  jest.useFakeTimers();
  try {
    let signal: AbortSignal | null | undefined;
    const send = jest.fn((_: unknown, init?: RequestInit) => {
      signal = init?.signal;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const answer = confirmedErased(USER, send);
    expect(ERASURE_ASK_TIMEOUT_MS).toBe(5000);
    await jest.advanceTimersByTimeAsync(5000);
    await expect(answer).resolves.toBe(false);
    expect(signal?.aborted).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

it.each(['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'])(
  'asks nobody when %s is not configured',
  async (name) => {
    delete process.env[name];
    const send = reply(200, { status: 'erased' });
    await expect(confirmedErased(USER, send)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  },
);
