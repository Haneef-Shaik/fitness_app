import { createClient } from '@supabase/supabase-js';
import { authStorageKeyFor } from '../auth-storage-key';

describe('the stored-session key', () => {
  it.each([
    'http://127.0.0.1:55321',
    'https://abcdefghijklmnop.supabase.co',
    'https://api.example.com',
    'http://10.0.2.2:56921',
  ])('is the key the auth client itself uses for %s', (url) => {
    const client = createClient(url, 'anon', { auth: { persistSession: false } });
    const own = (client.auth as unknown as { storageKey: string }).storageKey;
    expect(authStorageKeyFor(url)).toBe(own);
  });
});
