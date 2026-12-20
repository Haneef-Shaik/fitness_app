import { loadAcceptedConsent, loadGymAccess } from '../access';
import {
  PREFETCH_MAX_AGE_MS,
  discardShellAccess,
  prefetchShellAccess,
  takeShellAccess,
} from '../access-prefetch';

jest.mock('../access', () => ({
  loadGymAccess: jest.fn(),
  loadAcceptedConsent: jest.fn(),
}));

const loadGyms = jest.mocked(loadGymAccess);
const loadConsent = jest.mocked(loadAcceptedConsent);
const ACCESS = { roles: new Map(), linked: new Map() };

beforeEach(() => {
  jest.resetAllMocks();
  discardShellAccess();
  loadGyms.mockResolvedValue(ACCESS);
  loadConsent.mockResolvedValue(new Set(['terms']));
});

describe('early gym roles read (QA-3.rest cold start)', () => {
  it('asks the gym roles once, at prefetch time, and hands the same answer to the first taker', async () => {
    prefetchShellAccess('user-1', () => 1_000);
    expect(loadGyms).toHaveBeenCalledTimes(1);
    const taken = takeShellAccess('user-1', () => 1_500);
    await expect(taken?.gyms).resolves.toBe(ACCESS);
    expect(loadGyms).toHaveBeenCalledTimes(1);
  });

  it('does not ask the consent early: it is off the way to Today, and each early request costs the shaped uplink', () => {
    prefetchShellAccess('user-1', () => 1_000);
    expect(loadConsent).not.toHaveBeenCalled();
    expect(takeShellAccess('user-1', () => 1_100)).not.toHaveProperty('consent');
  });

  it('is used up by the first taker, so a later look asks the server again', () => {
    prefetchShellAccess('user-1', () => 1_000);
    expect(takeShellAccess('user-1', () => 1_100)).not.toBeNull();
    expect(takeShellAccess('user-1', () => 1_200)).toBeNull();
  });

  it('is never handed to a different member', () => {
    prefetchShellAccess('user-1', () => 1_000);
    expect(takeShellAccess('user-2', () => 1_100)).toBeNull();
    // and the other member's take did not spend it, because it was dropped as not theirs
    expect(takeShellAccess('user-1', () => 1_200)).toBeNull();
  });

  it('is dropped once it is older than the maximum age, so a revoked role is never served from a stale read', () => {
    prefetchShellAccess('user-1', () => 1_000);
    expect(takeShellAccess('user-1', () => 1_000 + PREFETCH_MAX_AGE_MS + 1)).toBeNull();
  });

  it('keeps the answers for the same member when the read is asked for again while one is held', () => {
    prefetchShellAccess('user-1', () => 1_000);
    prefetchShellAccess('user-1', () => 1_100);
    expect(loadGyms).toHaveBeenCalledTimes(1);
  });

  it('a read that fails reaches the taker as a rejection and never as an unhandled one', async () => {
    const boom = new Error('network');
    loadGyms.mockRejectedValue(boom);
    prefetchShellAccess('user-1', () => 1_000);
    // let the unattended rejection settle: it must not crash the run
    await new Promise((resolve) => setTimeout(resolve, 0));
    const taken = takeShellAccess('user-1', () => 1_100);
    await expect(taken?.gyms).rejects.toBe(boom);
  });

  it('discard forgets what is held', () => {
    prefetchShellAccess('user-1', () => 1_000);
    discardShellAccess();
    expect(takeShellAccess('user-1', () => 1_100)).toBeNull();
  });

  it('a prefetch that throws at once holds nothing and does not break the start', () => {
    loadGyms.mockImplementation(() => {
      throw new Error('no backend');
    });
    expect(() => prefetchShellAccess('user-1', () => 1_000)).not.toThrow();
    expect(takeShellAccess('user-1', () => 1_100)).toBeNull();
  });
});
