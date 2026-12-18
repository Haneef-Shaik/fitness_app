import * as Linking from 'expo-linking';
import { AUTH_CALLBACK_PATH } from '@/lib/auth-callback';
import { requireBackend } from '@/lib/supabase';

// The calls sign-in by phone or by code makes to Supabase Auth (G13.test, D24). Each throws the server's own failure, which the
// screens turn into a copy key (auth-rules authFailureKey); none of them logs, and no value passed in is ever put in a message.

export type CodeTarget =
  | { readonly kind: 'phone'; readonly phone: string }
  | { readonly kind: 'email'; readonly email: string };

/** One call for sign-up and sign-in: Auth creates the account when the number or address is new, and answers alike either way. */
export async function sendCode(target: CodeTarget): Promise<void> {
  const { auth } = requireBackend();
  const { error } =
    target.kind === 'phone'
      ? await auth.signInWithOtp({ phone: target.phone, options: { shouldCreateUser: true } })
      : await auth.signInWithOtp({
          email: target.email,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: Linking.createURL(AUTH_CALLBACK_PATH),
          },
        });
  if (error) throw error;
}

/** Checks the code with Auth. On success the session arrives through the auth listener, as for any other sign-in. */
export async function confirmCode(target: CodeTarget, token: string): Promise<void> {
  const { auth } = requireBackend();
  const { error } = await auth.verifyOtp(
    target.kind === 'phone'
      ? { phone: target.phone, token, type: 'sms' }
      : { email: target.email, token, type: 'email' },
  );
  if (error) throw error;
}

/** Creates a phone account with a password. Auth then texts a code, and the phone must be confirmed before it can sign in. */
export async function signUpWithPhone(phone: string, password: string): Promise<void> {
  const { error } = await requireBackend().auth.signUp({ phone, password });
  if (error) throw error;
}

export async function signInWithPhone(phone: string, password: string): Promise<void> {
  const { error } = await requireBackend().auth.signInWithPassword({ phone, password });
  if (error) throw error;
}
