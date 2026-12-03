import { createEligibilityDrafts, resumeStep, type KeyValueStore } from '../onboarding';

const user = '00000000-0000-4000-8000-0000000000a1';
/** Device storage that survives a "kill": a new store object over the same backing map, as a restarted app gets. */
function disk() {
  const backing = new Map<string, string>();
  const open = (): KeyValueStore => ({
    getItem: async (key) => backing.get(key) ?? null,
    setItem: async (key, value) => {
      backing.set(key, value);
    },
    removeItem: async (key) => {
      backing.delete(key);
    },
  });
  return { backing, open };
}

test('resume step follows session, verification, activation and the server setup step', () => {
  const verified = { userId: user, emailVerified: true };
  expect(resumeStep({ session: null, accountStatus: 'none', profile: null })).toBe('sign_in');
  expect(
    resumeStep({
      session: { userId: user, emailVerified: false },
      accountStatus: 'none',
      profile: null,
    }),
  ).toBe('verify_email');
  expect(resumeStep({ session: verified, accountStatus: 'none', profile: null })).toBe(
    'eligibility',
  );
  // A disabled or deletion-pending account reads no profile row, and must not be sent back into onboarding.
  expect(resumeStep({ session: verified, accountStatus: 'disabled', profile: null })).toBe(
    'unavailable',
  );
  expect(resumeStep({ session: verified, accountStatus: 'deletion_pending', profile: null })).toBe(
    'unavailable',
  );
  expect(resumeStep({ session: verified, accountStatus: 'active', profile: null })).toBe(
    'unavailable',
  );
  expect(
    resumeStep({ session: verified, accountStatus: 'active', profile: { setupStep: 'units' } }),
  ).toBe('units');
  expect(
    resumeStep({ session: verified, accountStatus: 'active', profile: { setupStep: 'schedule' } }),
  ).toBe('schedule');
  expect(
    resumeStep({ session: verified, accountStatus: 'active', profile: { setupStep: 'done' } }),
  ).toBe('home');
  expect(() =>
    resumeStep({
      session: verified,
      accountStatus: 'active',
      profile: { setupStep: 'bogus' as never },
    }),
  ).toThrow();
});

test('an eligibility draft saved before a kill is restored by a new app process', async () => {
  const device = disk();
  await createEligibilityDrafts(device.open()).save(user, {
    name: 'Asha',
    dateOfBirth: '1994-02-11',
    timezone: 'Asia/Kolkata',
  });
  const restarted = createEligibilityDrafts(device.open());
  expect(await restarted.load(user)).toEqual({
    name: 'Asha',
    dateOfBirth: '1994-02-11',
    timezone: 'Asia/Kolkata',
  });
  expect(restarted.toActivation(await restarted.load(user))).toEqual({
    ok: false,
    field: 'locale',
  });
});

test('drafts are per account and cleared after activation', async () => {
  const device = disk();
  const drafts = createEligibilityDrafts(device.open());
  const other = '00000000-0000-4000-8000-0000000000b2';
  await drafts.save(user, { name: 'Asha' });
  expect(await drafts.load(other)).toEqual({});
  await drafts.clear(user);
  expect(await drafts.load(user)).toEqual({});
  expect(device.backing.size).toBe(0);
});

test('a complete draft becomes activation arguments; invalid or unreadable drafts are refused or dropped', async () => {
  const device = disk();
  const drafts = createEligibilityDrafts(device.open());
  const complete = {
    name: 'Asha',
    dateOfBirth: '1994-02-11',
    timezone: 'Asia/Kolkata',
    locale: 'hi' as const,
    termsVersion: 'development-2026-10-17',
    privacyVersion: 'development-2026-10-17',
  };
  expect(drafts.toActivation(complete)).toEqual({ ok: true, value: complete });
  await expect(drafts.save(user, { locale: 'fr' } as never)).rejects.toThrow();
  await expect(drafts.save(user, { name: 'Asha', extra: 1 } as never)).rejects.toThrow();
  device.backing.set(`fitlog.onboarding.${user}`, '{not json');
  expect(await drafts.load(user)).toEqual({});
  await expect(drafts.load('not-an-id')).rejects.toThrow('Invalid account');
});
