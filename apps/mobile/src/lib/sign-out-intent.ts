/**
 * Whether a sign-out is one the member asked for. The auth client reports every end of a session as the same SIGNED_OUT
 * event, whether the member signed out or the server refused a renewal (account deleted, disabled or revoked). Only the
 * second must clear the account's cache (D17), so a sign-out the member asks for says so while it runs: the event is
 * delivered before `signOut` returns.
 *
 * Every `signOut` of the app's client is marked this way at the one place the client is made (`markSignOutsDeliberate` in
 * supabase.ts), so no screen can forget to.
 */
let running = 0;

export async function deliberately<T>(work: () => Promise<T>): Promise<T> {
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
  }
}

export const signOutIsDeliberate = (): boolean => running > 0;

/** Makes every `auth.signOut` call of this client a deliberate sign-out. Returns the same client. */
export function markSignOutsDeliberate<A extends { signOut(...args: never[]): Promise<unknown> }>(
  auth: A,
): A {
  const original = auth.signOut.bind(auth) as (...args: unknown[]) => Promise<unknown>;
  auth.signOut = ((...args: unknown[]) => deliberately(() => original(...args))) as A['signOut'];
  return auth;
}
