/** The part of the auth client's stored session the cold start needs. No token is kept: the client owns those. */
export interface StoredSession {
  readonly userId: string;
  /** Seconds since 1970, when the access token stops being accepted. */
  readonly expiresAt: number;
}

interface TextStore {
  getItem(key: string): Promise<string | null>;
}

const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The auth client renews a session this long before its token ends (3 ticks of 30 s), so it counts as run out from then. */
const EXPIRY_MARGIN_MS = 90_000;

/**
 * Which account the auth client's stored sign-in belongs to, and when its access token ends. Read from the same storage
 * the client uses, because while the client retries a renewal that cannot reach the server it answers nothing for about
 * 25 s (auth-refresh-mechanism.test.ts), and an admitted member must not wait that long to open their own data (D15).
 * A value that is not a readable session of a real account is no session: the client then decides alone.
 */
export async function readStoredSession(
  store: TextStore,
  key: string,
): Promise<StoredSession | null> {
  const text = await store.getItem(key);
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { refresh_token: refresh, expires_at: expiresAt, user } = value as Record<string, unknown>;
  const id = typeof user === 'object' && user !== null ? (user as { id?: unknown }).id : undefined;
  if (typeof refresh !== 'string' || refresh === '') return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  if (typeof id !== 'string' || !USER_ID.test(id)) return null;
  return { userId: id, expiresAt };
}

export function isExpired(stored: StoredSession, nowMs: number): boolean {
  return stored.expiresAt * 1000 - nowMs < EXPIRY_MARGIN_MS;
}
