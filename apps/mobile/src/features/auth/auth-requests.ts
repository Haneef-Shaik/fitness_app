import * as Linking from 'expo-linking';
import { AUTH_CALLBACK_PATH } from '@/lib/auth-callback';
import { requireBackend } from '@/lib/supabase';

// The calls sign-in by an emailed code makes to Supabase Auth (G13.test, D24; no phone sign-in since 21 Dec 2026). Each throws the server's own failure, which the
// screens turn into a copy key (auth-rules authFailureKey); none of them logs, and no value passed in is ever put in a message.

export type CodeTarget = { readonly kind: 'email'; readonly email: string };

/** One call for sign-up and sign-in: Auth creates the account when the address is new, and answers alike either way. */
export async function sendCode(target: CodeTarget): Promise<void> {
  const { error } = await requireBackend().auth.signInWithOtp({
    email: target.email,
    options: { shouldCreateUser: true, emailRedirectTo: Linking.createURL(AUTH_CALLBACK_PATH) },
  });
  if (error) throw error;
}

/** Checks the code with Auth. On success the session arrives through the auth listener, as for any other sign-in. */
export async function confirmCode(target: CodeTarget, token: string): Promise<void> {
  const { error } = await requireBackend().auth.verifyOtp({
    email: target.email,
    token,
    type: 'email',
  });
  if (error) throw error;
}
