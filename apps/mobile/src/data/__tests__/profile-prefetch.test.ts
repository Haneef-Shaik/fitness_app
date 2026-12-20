import { discardProfile, loadProfileEarly, prefetchProfile } from '../profile-prefetch';
import type { Profile } from '../types';

const mockLoad = jest.fn<Promise<Profile | null>, []>();
jest.mock('../api', () => ({ loadProfile: () => mockLoad() }));

const profile = (id: string): Profile => ({
  id,
  displayName: 'A',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
});

beforeEach(() => {
  mockLoad.mockReset();
  discardProfile();
});

/** QA-3.cold: the profile the workspace opens with is asked as soon as the sign-in is known, beside the account check. */
describe('the early profile read', () => {
  it('is what the workspace gets when it asks for the same member, without a second request', async () => {
    mockLoad.mockResolvedValue(profile('u1'));
    prefetchProfile('u1');
    await expect(loadProfileEarly('u1')).resolves.toEqual(profile('u1'));
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('is used up: a retry of the workspace asks the backend afresh', async () => {
    mockLoad.mockResolvedValue(profile('u1'));
    prefetchProfile('u1');
    await loadProfileEarly('u1');
    await loadProfileEarly('u1');
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('is never given to another member', async () => {
    mockLoad.mockResolvedValue(profile('u1'));
    prefetchProfile('u1');
    mockLoad.mockResolvedValue(profile('u2'));
    await expect(loadProfileEarly('u2')).resolves.toEqual(profile('u2'));
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('is dropped when the member signs out or is refused', async () => {
    mockLoad.mockResolvedValue(profile('u1'));
    prefetchProfile('u1');
    discardProfile();
    await loadProfileEarly('u1');
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('hands a refusal of the early read to the workspace as the refusal it is', async () => {
    const refused = Object.assign(new Error('banned'), { status: 403, code: '42501' });
    mockLoad.mockRejectedValue(refused);
    prefetchProfile('u1');
    await expect(loadProfileEarly('u1')).rejects.toBe(refused);
  });

  it('asks afresh, once, when the early read could not reach the server', async () => {
    mockLoad.mockRejectedValueOnce(new Error('Network request failed'));
    mockLoad.mockResolvedValueOnce(profile('u1'));
    prefetchProfile('u1');
    await expect(loadProfileEarly('u1')).resolves.toEqual(profile('u1'));
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });
});
