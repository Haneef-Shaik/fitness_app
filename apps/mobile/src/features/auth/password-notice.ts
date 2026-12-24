import { accountPasswordSetSchema } from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';

// Whether the signed-in account has a stored password (QA-12). One chosen at sign-up is not kept when the address is
// confirmed late (20270113090000), and the member is told so rather than asked for a password that no longer works.

type Backend = ReturnType<typeof requireBackend>;

/** Yes or no, or null when the server cannot say (no connection, or a server without the call): nothing changes then. */
export async function storedPassword(backend: Backend = requireBackend()): Promise<boolean | null> {
  try {
    const { data, error } = await backend.rpc('account_password_set_v1');
    const answer = accountPasswordSetSchema.safeParse(data);
    return error || !answer.success ? null : answer.data;
  } catch {
    return null;
  }
}

/** True only for a member who signed up by email and whose account stores no password. */
export async function passwordNotKept(backend: Backend = requireBackend()): Promise<boolean> {
  try {
    const { data } = await backend.auth.getSession();
    if (data.session?.user.app_metadata?.provider !== 'email') return false;
    return (await storedPassword(backend)) === false;
  } catch {
    return false;
  }
}
