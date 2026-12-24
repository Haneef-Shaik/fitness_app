import { providerName } from '../onboarding-api';

const mockGetSession = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ auth: { getSession: () => mockGetSession() } }),
}));

const signedInWith = (metadata: unknown) =>
  mockGetSession.mockResolvedValue({
    data: { session: { user: { user_metadata: metadata } } },
    error: null,
  });

describe('providerName: the name a sign-in provider gave', () => {
  it('reads full_name, then name, trimmed', async () => {
    signedInWith({ full_name: '  Asha Rao ', name: 'Other' });
    await expect(providerName()).resolves.toBe('Asha Rao');
    signedInWith({ name: 'Ravi' });
    await expect(providerName()).resolves.toBe('Ravi');
  });

  it('cuts a long name to the 100 characters a profile takes', async () => {
    signedInWith({ full_name: 'a'.repeat(140) });
    await expect(providerName()).resolves.toHaveLength(100);
  });

  it('is null for an email account, a blank or non-text name, and no session', async () => {
    for (const metadata of [{}, { full_name: '   ' }, { full_name: 42 }, undefined]) {
      signedInWith(metadata);
      await expect(providerName()).resolves.toBeNull();
    }
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(providerName()).resolves.toBeNull();
  });
});
