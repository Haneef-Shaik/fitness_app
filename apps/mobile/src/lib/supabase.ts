import { createClient } from '@supabase/supabase-js';
import { authStorage } from './auth-storage';
import { authStorageKeyFor } from './auth-storage-key';
import { withRefusalEvidence } from './refusal-evidence';
import { markSignOutsDeliberate } from './sign-out-intent';
import type { Database } from '@/data/database.types';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const backendConfigured = Boolean(url && key);
export const authStorageKey = url && key ? authStorageKeyFor(url) : null;
const client =
  url && key
    ? createClient<Database>(url, key, {
        auth: {
          storage: authStorage,
          storageKey: authStorageKeyFor(url),
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          flowType: 'pkce',
        },
        global: { fetch: withRefusalEvidence() },
      })
    : null;
if (client) markSignOutsDeliberate(client.auth);
export const supabase = client;

export function requireBackend() {
  if (!supabase) throw new Error('Sign-in is temporarily unavailable. Please try again later.');
  return supabase;
}
