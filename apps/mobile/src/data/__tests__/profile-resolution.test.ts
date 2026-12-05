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
    await expect(resolveProfile(profile.id, offline, undefined)).rejects.toThrow('Network request failed');
  });
  it('never opens with a profile saved for another account', async () => {
    const other = { ...profile, id: '00000000-0000-4000-8000-000000000002' };
    await expect(resolveProfile(profile.id, offline, other)).rejects.toThrow('Network request failed');
  });
});
