import { isNetworkFailure } from '../auth-rules';
import { SERVER_WAIT_MS, waitedTooLong, withDeadline } from '../deadline';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('the wait for the server on a cold start', () => {
  it('passes an answer that arrives in time, and leaves no timer behind', async () => {
    await expect(withDeadline(Promise.resolve('home'))).resolves.toBe('home');
    expect(jest.getTimerCount()).toBe(0);
  });

  it("passes the promise's own failure through unchanged, and leaves no timer behind", async () => {
    const failure = { code: '42501', message: 'permission denied' };
    await expect(withDeadline(Promise.reject(failure))).rejects.toBe(failure);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('gives up after the limit with a failure that counts as no answer from the server', async () => {
    const pending = withDeadline(new Promise(() => {}));
    const outcome = pending.catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(SERVER_WAIT_MS - 1);
    expect(jest.getTimerCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(1);
    const failure = await outcome;
    expect(failure).toMatchObject({ name: 'TimeoutError', status: 0 });
    expect(isNetworkFailure(failure)).toBe(true);
  });

  it('is ten seconds by default', () => {
    expect(SERVER_WAIT_MS).toBe(10_000);
    expect(waitedTooLong(5).message).toContain('5 ms');
  });
});
