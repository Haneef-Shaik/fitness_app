import { createClient, type Session } from '@supabase/supabase-js';
import {
  noteRefusal,
  takeRefusal,
  takeRefusalDetail,
  withRefusalEvidence,
} from '../refusal-evidence';

// The real auth client ends a session with SIGNED_OUT for any renewal reply it does not retry, a refusal or not. Only a
// refused renewal the wrapped fetch saw may wipe a member's cache (D17).

const KEY = 'sb-backend-auth-token';
const expired = () =>
  JSON.stringify({
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) - 7200,
    user: { id: '00000000-0000-4000-8000-000000000001' },
  } as unknown as Session);

async function renewalAnswered(status: number, body: string, contentType = 'application/json') {
  const kept = new Map([[KEY, expired()]]);
  const reply = async () =>
    new Response(body, { status, headers: { 'content-type': contentType } });
  const supabase = createClient('http://backend.invalid', 'anon', {
    auth: {
      storage: {
        getItem: async (k) => kept.get(k) ?? null,
        setItem: async (k, v) => void kept.set(k, v),
        removeItem: async (k) => void kept.delete(k),
      },
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: withRefusalEvidence(reply as unknown as typeof fetch) },
  });
  const events: string[] = [];
  supabase.auth.onAuthStateChange((event) => void events.push(event));
  await supabase.auth.getSession();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { events, sessionKept: kept.has(KEY), noted: takeRefusal() };
}

beforeEach(() => void takeRefusal());

describe('what the client does with a renewal it will not retry, and what is noted', () => {
  it('a refused refresh token ends the session and is noted as a refusal', async () => {
    const got = await renewalAnswered(
      400,
      JSON.stringify({ error_code: 'refresh_token_not_found', msg: 'x' }),
    );
    expect(got).toMatchObject({ sessionKept: false, noted: true });
    expect(got.events).toContain('SIGNED_OUT');
  });

  it('a banned user (403, user_banned) is noted', async () => {
    const got = await renewalAnswered(403, JSON.stringify({ error_code: 'user_banned', msg: 'x' }));
    expect(got.noted).toBe(true);
  });

  it.each([
    [
      'too many requests',
      429,
      JSON.stringify({ error_code: 'over_request_rate_limit', msg: 'slow down' }),
      'application/json',
    ],
    ['a captive portal', 511, '<html>log in to the wifi</html>', 'text/html'],
    ['a proxy forbidding it', 403, JSON.stringify({ msg: 'forbidden' }), 'application/json'],
    [
      'a missing route after a deploy',
      404,
      JSON.stringify({ msg: 'not found' }),
      'application/json',
    ],
    [
      'a refresh token used twice',
      400,
      JSON.stringify({ error_code: 'refresh_token_already_used', msg: 'x' }),
      'application/json',
    ],
  ])(
    '%s ends the session too, but is not noted: the cache must stay',
    async (_, status, body, type) => {
      const got = await renewalAnswered(status, body, type);
      expect(got.noted).toBe(false);
      expect(got.sessionKept).toBe(false);
      expect(got.events).toContain('SIGNED_OUT');
    },
  );
});

describe('the wrapper', () => {
  it('a gateway error (502) on the token endpoint notes nothing', async () => {
    const wrapped = withRefusalEvidence(
      (async () => new Response('bad gateway', { status: 502 })) as unknown as typeof fetch,
    );
    await wrapped('http://backend.invalid/auth/v1/token?grant_type=refresh_token');
    expect(takeRefusal()).toBe(false);
  });

  it('a refused password grant notes nothing: a wrong password says nothing about the account', async () => {
    const wrapped = withRefusalEvidence(
      (async () =>
        new Response(JSON.stringify({ error_code: 'user_banned', msg: 'x' }), {
          status: 403,
        })) as unknown as typeof fetch,
    );
    await wrapped('http://backend.invalid/auth/v1/token?grant_type=password');
    expect(takeRefusal()).toBe(false);
  });

  it.each([
    ['user_not_found in error_code', { error_code: 'user_not_found' }],
    ['a bare code field (no error_code)', { code: 'session_not_found' }],
  ])('a refused refresh grant with %s is noted, given as a URL object too', async (_, body) => {
    const wrapped = withRefusalEvidence(
      (async () => new Response(JSON.stringify(body), { status: 403 })) as unknown as typeof fetch,
    );
    await wrapped(new URL('http://backend.invalid/auth/v1/token?grant_type=refresh_token'));
    expect(takeRefusal()).toBe(true);
  });

  it('a refused refresh grant is noted even when other query parameters come first or after', async () => {
    const refused = () =>
      withRefusalEvidence(
        (async () =>
          new Response(JSON.stringify({ error_code: 'session_not_found', msg: 'x' }), {
            status: 400,
          })) as unknown as typeof fetch,
      );
    await refused()('http://backend.invalid/auth/v1/token?a=1&grant_type=refresh_token&b=2');
    expect(takeRefusal()).toBe(true);
    await refused()('http://backend.invalid/auth/v1/token?grant_type=refresh_token_x');
    expect(takeRefusal()).toBe(false);
  });

  it('passes every response through unread, and only watches the token endpoint', async () => {
    const response = new Response(JSON.stringify({ code: 'PGRST301' }), { status: 401 });
    const wrapped = withRefusalEvidence((async () => response) as unknown as typeof fetch);
    expect(await wrapped('http://backend.invalid/rest/v1/profiles')).toBe(response);
    expect(takeRefusal()).toBe(false);
    expect(await response.json()).toEqual({ code: 'PGRST301' });
  });

  it('a note expires after a minute', async () => {
    noteRefusal(1_000);
    expect(takeRefusal(1_000 + 60_001)).toBe(false);
    noteRefusal(1_000);
    expect(takeRefusal(1_000 + 60_000)).toBe(true);
  });
});

describe('the evidence says whether the account was erased (AC30)', () => {
  const refused = (body: unknown) =>
    withRefusalEvidence(
      (async () => new Response(JSON.stringify(body), { status: 403 })) as unknown as typeof fetch,
    )('http://backend.invalid/auth/v1/token?grant_type=refresh_token');

  it('user_not_found is an erasure, used up with the refusal', async () => {
    await refused({ error_code: 'user_not_found' });
    expect(takeRefusalDetail()).toEqual({ refused: true, erased: true });
    expect(takeRefusalDetail()).toEqual({ refused: false, erased: false });
  });

  it('a banned account is a refusal and not an erasure', async () => {
    await refused({ error_code: 'user_banned' });
    expect(takeRefusalDetail()).toEqual({ refused: true, erased: false });
  });

  it('an erasure noted earlier does not mark a later, different refusal', async () => {
    await refused({ error_code: 'user_not_found' });
    await refused({ error_code: 'session_not_found' });
    expect(takeRefusalDetail()).toEqual({ refused: true, erased: false });
  });
});
