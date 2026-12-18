import { createClient } from '@supabase/supabase-js';
import { markSignOutsDeliberate, signOutIsDeliberate } from '../sign-out-intent';

// D17 needs to tell the member's own sign-out from the server ending a session; both arrive as SIGNED_OUT from the real client.

const KEY = 'sb-backend-auth-token';
const OWNER = '00000000-0000-4000-8000-000000000001';
const stored = () =>
  JSON.stringify({
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 7200,
    user: { id: OWNER },
  });

function client(fetchImpl: typeof fetch) {
  const kept = new Map([[KEY, stored()]]);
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
    global: { fetch: fetchImpl },
  });
  return markSignOutsDeliberate(supabase.auth);
}

async function signedOutEvents(run: (auth: ReturnType<typeof client>) => Promise<unknown>) {
  const auth = client((async () => new Response('{}', { status: 204 })) as unknown as typeof fetch);
  const seen: boolean[] = [];
  auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') seen.push(signOutIsDeliberate());
  });
  await auth.getSession();
  await run(auth);
  return seen;
}

describe('the sign-outs of the app client', () => {
  it('the member signing out is deliberate while the event is delivered, and not after', async () => {
    const seen = await signedOutEvents((auth) => auth.signOut());
    expect(seen).toEqual([true]);
    expect(signOutIsDeliberate()).toBe(false);
  });

  it('a local sign-out (after a deletion request) is deliberate too', async () => {
    expect(await signedOutEvents((auth) => auth.signOut({ scope: 'local' }))).toEqual([true]);
  });

  it('the client ending a session by itself is not deliberate', async () => {
    const seen = await signedOutEvents(async (auth) => {
      // what a refused renewal does inside the client: it removes the session and says SIGNED_OUT
      await (auth as unknown as { _removeSession(): Promise<void> })._removeSession();
    });
    expect(seen).toEqual([false]);
  });

  it('a sign-out that fails still leaves the mark off', async () => {
    const auth = client((async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch);
    await auth.signOut();
    expect(signOutIsDeliberate()).toBe(false);
  });
});
