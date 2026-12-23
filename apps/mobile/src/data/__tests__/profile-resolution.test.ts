import { usableProfile } from '../profile-resolution';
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

describe('the saved profile a workspace may open on (AC32 member part, G19.cold)', () => {
  it('is this account’s saved profile', () => {
    expect(usableProfile(profile.id, profile)).toBe(profile);
  });
  it('is never another account’s', () => {
    const other = { ...profile, id: '00000000-0000-4000-8000-000000000002' };
    expect(usableProfile(profile.id, other)).toBeUndefined();
  });
  it.each(Object.keys(profile))('is not one without %s', (field) => {
    expect(usableProfile(profile.id, { ...profile, [field]: undefined })).toBeUndefined();
  });
  it.each([undefined, null, 'profile'])('is not %p', (saved) => {
    expect(usableProfile(profile.id, saved)).toBeUndefined();
  });
});
