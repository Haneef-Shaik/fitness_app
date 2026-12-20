import {
  discardAccountSnapshot,
  identityOf,
  loadAccountSnapshotEarly,
  prefetchAccountSnapshot,
} from '../snapshot-prefetch';
const OWNER = '00000000-0000-4000-8000-000000000001';

const mockLoad = jest.fn();
jest.mock('../onboarding-api', () => ({
  loadAccountSnapshot: (...args: unknown[]) => mockLoad(...args),
}));

const identity = { userId: OWNER, emailVerified: true };

beforeEach(() => {
  mockLoad.mockReset();
  mockLoad.mockResolvedValue({ answers: {} });
  discardAccountSnapshot();
});

/** QA-3.cold: the account check is asked when the sign-in is known, not when the gate's screen mounts. */
describe('the early account snapshot', () => {
  it('is what the gate gets for the same account, without a second request', async () => {
    prefetchAccountSnapshot(identity);
    await expect(loadAccountSnapshotEarly(identity)).resolves.toEqual({ answers: {} });
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockLoad).toHaveBeenCalledWith(identity);
  });

  it('is used up: a retry of the gate asks the server afresh', async () => {
    prefetchAccountSnapshot(identity);
    await loadAccountSnapshotEarly(identity);
    await loadAccountSnapshotEarly(identity);
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('is never given to another account, nor for another verification state of the same one', async () => {
    prefetchAccountSnapshot(identity);
    await loadAccountSnapshotEarly({ ...identity, userId: '00000000-0000-4000-8000-0000000000aa' });
    expect(mockLoad).toHaveBeenCalledTimes(2);
    prefetchAccountSnapshot(identity);
    await loadAccountSnapshotEarly({ ...identity, emailVerified: false });
    expect(mockLoad).toHaveBeenCalledTimes(4);
  });

  it('is dropped when the member signs out or is refused', async () => {
    prefetchAccountSnapshot(identity);
    discardAccountSnapshot();
    await loadAccountSnapshotEarly(identity);
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('hands a refusal of the early read to the gate as the refusal it is', async () => {
    const refused = Object.assign(new Error('banned'), { status: 403, code: '42501' });
    mockLoad.mockRejectedValue(refused);
    prefetchAccountSnapshot(identity);
    await expect(loadAccountSnapshotEarly(identity)).rejects.toBe(refused);
  });

  it('asks afresh, once, when the early read could not reach the server', async () => {
    mockLoad.mockRejectedValueOnce(new Error('Network request failed'));
    mockLoad.mockResolvedValueOnce({ answers: { fresh: true } });
    prefetchAccountSnapshot(identity);
    await expect(loadAccountSnapshotEarly(identity)).resolves.toEqual({ answers: { fresh: true } });
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('identityOf reads the account and its verification the way the gate does: an email or a phone confirmation counts', () => {
    const user = (over: object) => ({ user: { id: OWNER, ...over } }) as never;
    expect(identityOf(user({ email_confirmed_at: '2026-12-01' }))).toEqual(identity);
    expect(identityOf(user({ phone_confirmed_at: '2026-12-01' }))).toEqual(identity);
    expect(identityOf(user({ email_confirmed_at: null }))).toEqual({
      userId: OWNER,
      emailVerified: false,
    });
    expect(identityOf(user({}))).toEqual({ userId: OWNER, emailVerified: false });
  });
});
