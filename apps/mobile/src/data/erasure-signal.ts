import { accountErasureStatusSchema } from '@fitlog/domain';

/**
 * The erasure signal (PL-11, OD19-ER). A refused sign-in looks the same for an erased account and a revoked session, so the
 * phone asks account_erasure_status_v1. It asks with a plain request and no session: after a refusal there is none, and the
 * auth client must not be re-entered (it would attach the dead token or try to renew it).
 */
export const ERASURE_ASK_TIMEOUT_MS = 5000;

/**
 * True only when the server's tombstone register has confirmed the erasure. The phone deletes unsent data on true, so every
 * other outcome is false: `unknown`, a rate limit, no network, a slow or unreadable reply, no configured backend.
 */
export async function confirmedErased(
  userId: string,
  send: typeof fetch = (input, init) => fetch(input, init),
): Promise<boolean> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return false;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve(false);
    }, ERASURE_ASK_TIMEOUT_MS);
  });
  const asked = (async () => {
    const response = await send(`${url}/rest/v1/rpc/account_erasure_status_v1`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: userId }),
      signal: abort.signal,
    });
    if (response.status !== 200) return false;
    const reply = accountErasureStatusSchema.safeParse(await response.json());
    return reply.success && reply.data.status === 'erased';
  })().catch(() => false);
  try {
    return await Promise.race([asked, late]);
  } finally {
    clearTimeout(timer);
  }
}
