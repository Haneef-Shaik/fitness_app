import { resolveProfile } from '../profile-resolution';
import type { Profile } from '../types';

const profile: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const offline = async (): Promise<Profile | null> => {
  throw new Error('Network request failed');
};

describe('the workspace opens with the backend down (AC32 member part)', () => {
  it('uses the backend profile when it answers', async () => {
    const fresh = { ...profile, displayName: 'Fresh' };
    await expect(resolveProfile(profile.id, async () => fresh, profile)).resolves.toEqual(fresh);
  });
  it('reports a member with no profile yet as none, never as the saved one', async () => {
    await expect(resolveProfile(profile.id, async () => null, profile)).resolves.toBeNull();
  });
  it('falls back to the profile saved on this device for this account', async () => {
    await expect(resolveProfile(profile.id, offline, profile)).resolves.toEqual(profile);
  });
  it('fails when there is nothing saved to open with', async () => {
    await expect(resolveProfile(profile.id, offline, undefined)).rejects.toThrow(
      'Network request failed',
    );
  });
  it('never opens with a profile saved for another account', async () => {
    const other = { ...profile, id: '00000000-0000-4000-8000-000000000002' };
    await expect(resolveProfile(profile.id, offline, other)).rejects.toThrow(
      'Network request failed',
    );
  });
});

describe('a backend that neither answers nor refuses', () => {
  const slow = (ms: number, value: Profile | null) =>
    new Promise<Profile | null>((resolve) => setTimeout(() => resolve(value), ms));
  it('opens from the saved profile once the wait is over', async () => {
    await expect(resolveProfile(profile.id, () => slow(200, null), profile, 10)).resolves.toEqual(
      profile,
    );
  });
  it('takes the backend answer when it comes inside the wait', async () => {
    const fresh = { ...profile, displayName: 'Fresh' };
    await expect(resolveProfile(profile.id, () => slow(5, fresh), profile, 200)).resolves.toEqual(
      fresh,
    );
  });
  it('waits for the backend when nothing is saved: there is no profile to open with', async () => {
    const fresh = { ...profile, displayName: 'Fresh' };
    await expect(resolveProfile(profile.id, () => slow(40, fresh), undefined, 10)).resolves.toEqual(
      fresh,
    );
  });
  it('does not open from the saved profile of another account, however long the wait', async () => {
    const mine = { ...profile, id: '00000000-0000-4000-8000-0000000000ff' };
    await expect(resolveProfile(profile.id, () => slow(40, null), mine, 10)).resolves.toBeNull();
  });
});

describe('a saved profile never outranks a refusal from the server (D17)', () => {
  const saved = {
    id: '00000000-0000-4000-8000-000000000001',
    displayName: 'Arjun',
    timezone: 'Asia/Kolkata',
    locale: 'en',
    weightUnit: 'kg',
    lengthUnit: 'cm',
    weeklyGoal: 3,
  } as const;
  it.each([
    ['a revoked session', { status: 403, code: 'session_not_found' }],
    ['a banned account (403)', { status: 403, code: 'user_banned' }],
    ['a deleted account', { status: 403, code: 'user_not_found' }],
  ])('%s is thrown, not answered from the saved profile', async (_, refusal) => {
    await expect(
      resolveProfile(saved.id, async () => Promise.reject(refusal), { ...saved }),
    ).rejects.toBe(refusal);
  });
  it.each([
    ['no network', { status: 0, message: 'Network request failed' }],
    ['a gateway error', { status: 502 }],
    ['a proxy page (403, no code)', { status: 403 }],
    ['an expired token in flight (PGRST301)', { code: 'PGRST301', message: 'JWT expired' }],
    ['a bad token (bad_jwt)', { status: 401, code: 'bad_jwt' }],
    ['a backend that has moved on (404)', { status: 404, code: 'PGRST202' }],
    ['a plain error', new Error('boom')],
  ])('%s still opens from the saved profile', async (_, failure) => {
    await expect(
      resolveProfile(saved.id, async () => Promise.reject(failure), { ...saved }),
    ).resolves.toEqual(saved);
  });
});
