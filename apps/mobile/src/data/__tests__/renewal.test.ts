import { createRenewal, gateSessionDeps, unreachableError } from '../renewal';
import { isServerRefusal, type RenewalOutcome } from '../session-outcome';
import { classifyOperationFailure } from '@fitlog/domain';

// An account opened offline keeps asking whether the sign-in can be renewed (D15) and closes when the server refuses it (D17).

const session = { user: { id: 'u' } } as never;
let clock = 0;
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function make(
  first: Promise<RenewalOutcome>,
  retry: () => Promise<RenewalOutcome> = async () => ({ kind: 'unreachable' }),
) {
  const onRefused = jest.fn();
  const onOnline = jest.fn();
  const retryFn = jest.fn(retry);
  const renewal = createRenewal({
    settled: first,
    retry: retryFn,
    onRefused,
    onOnline,
    now: () => clock,
    retryAfterMs: 15_000,
  });
  return { renewal, onRefused, onOnline, retry: retryFn };
}

beforeEach(() => {
  clock = 0;
});

describe('the renewal of an account opened offline', () => {
  it('starts offline, and a late success puts it online without anyone asking again', async () => {
    let finish: (o: RenewalOutcome) => void = () => {};
    const { renewal, retry } = make(new Promise((resolve) => (finish = resolve)));
    expect(renewal.isOnline()).toBe(false);
    finish({ kind: 'session', session });
    await flush();
    expect(renewal.isOnline()).toBe(true);
    renewal.poke();
    expect(retry).not.toHaveBeenCalled();
  });

  it('reports coming online once, and never after a refusal', async () => {
    const good = make(Promise.resolve({ kind: 'session', session }));
    await flush();
    expect(good.onOnline).toHaveBeenCalledTimes(1);
    const bad = make(Promise.resolve({ kind: 'refused' }));
    await flush();
    expect(bad.onOnline).not.toHaveBeenCalled();
  });

  it('a late refusal closes the account once', async () => {
    let finish: (o: RenewalOutcome) => void = () => {};
    const { renewal, onRefused } = make(new Promise((resolve) => (finish = resolve)));
    finish({ kind: 'refused' });
    await flush();
    expect(renewal.isOnline()).toBe(false);
    expect(onRefused).toHaveBeenCalledTimes(1);
    clock = 60_000;
    renewal.poke();
    await flush();
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('while the first renewal is still running, a poke starts nothing', async () => {
    const { renewal, retry } = make(new Promise(() => {}));
    clock = 100_000;
    renewal.poke();
    expect(retry).not.toHaveBeenCalled();
  });

  it('after an unreachable answer it asks again no sooner than the retry gap, and not twice at once', async () => {
    const { renewal, retry } = make(Promise.resolve({ kind: 'unreachable' }));
    await flush();
    clock = 14_999;
    renewal.poke();
    expect(retry).not.toHaveBeenCalled();
    clock = 15_000;
    renewal.poke();
    renewal.poke();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('a retry that succeeds puts it online, one that is refused closes the account', async () => {
    const good = make(Promise.resolve({ kind: 'unreachable' }), async () => ({
      kind: 'session',
      session,
    }));
    await flush();
    clock = 20_000;
    good.renewal.poke();
    await flush();
    expect(good.renewal.isOnline()).toBe(true);

    const bad = make(Promise.resolve({ kind: 'unreachable' }), async () => ({ kind: 'refused' }));
    await flush();
    clock = 40_000;
    bad.renewal.poke();
    await flush();
    expect(bad.onRefused).toHaveBeenCalledTimes(1);
  });

  it('signed_out from the client is "lost", never a refusal: nothing says the server took the account back', async () => {
    const lost = jest.fn();
    const onRefused = jest.fn();
    createRenewal({
      settled: Promise.resolve({ kind: 'signed_out' }),
      retry: async () => ({ kind: 'unreachable' }),
      onRefused,
      onLost: lost,
      now: () => clock,
    });
    await flush();
    expect(onRefused).not.toHaveBeenCalled();
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('after a failed retry it waits the whole gap again before the next one', async () => {
    const { renewal, retry } = make(Promise.resolve({ kind: 'unreachable' }));
    await flush();
    clock = 15_000;
    renewal.poke();
    await flush();
    expect(retry).toHaveBeenCalledTimes(1);
    renewal.poke();
    clock = 29_999;
    renewal.poke();
    expect(retry).toHaveBeenCalledTimes(1);
    clock = 30_000;
    renewal.poke();
    expect(retry).toHaveBeenCalledTimes(2);
  });
});

describe('the work an offline account asks of the server', () => {
  const deps = () => ({
    loadProfile: jest.fn(async () => null),
    currentUserId: jest.fn(async () => 'u'),
    load: jest.fn(async () => ({}) as never),
    send: jest.fn(async () => undefined),
    uuid: () => 'x',
  });

  it('fails at once, as no network, while offline, and never reaches the client', async () => {
    const base = deps();
    const { renewal } = make(new Promise(() => {}));
    const gated = gateSessionDeps(base, renewal);
    for (const call of [
      () => gated.loadProfile(),
      () => gated.currentUserId(),
      () => gated.load(),
      () => gated.send({} as never),
    ]) {
      const failure = await call().then(
        () => null,
        (e: unknown) => e,
      );
      expect(failure).toMatchObject({ status: 0 });
      // read as "no network" by every layer: not a refusal, and queued work is retried, not rejected
      expect(isServerRefusal(failure)).toBe(false);
      expect(classifyOperationFailure(failure as never)).toBe('retry');
    }
    expect(base.loadProfile).not.toHaveBeenCalled();
    expect(base.currentUserId).not.toHaveBeenCalled();
    expect(base.load).not.toHaveBeenCalled();
    expect(base.send).not.toHaveBeenCalled();
  });

  it('every refused call nudges the renewal to try again when it is time', async () => {
    const base = deps();
    const { renewal, retry } = make(Promise.resolve({ kind: 'unreachable' }));
    await flush();
    const gated = gateSessionDeps(base, renewal);
    clock = 30_000;
    await gated.load().catch(() => undefined);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('goes straight through once the renewal succeeded', async () => {
    const base = deps();
    const { renewal } = make(Promise.resolve({ kind: 'session', session }));
    await flush();
    const gated = gateSessionDeps(base, renewal);
    await gated.load();
    await gated.loadProfile();
    expect(base.load).toHaveBeenCalledTimes(1);
    expect(base.loadProfile).toHaveBeenCalledTimes(1);
  });

  it('keeps the other deps of the session as they were', () => {
    const base = deps();
    const gated = gateSessionDeps(base, make(new Promise(() => {})).renewal);
    expect(gated.uuid).toBe(base.uuid);
    expect(unreachableError()).toMatchObject({ status: 0 });
  });
});

describe('what a refused renewal tells the account (AC30)', () => {
  it('hands on that the server said the account is gone', async () => {
    const { onRefused } = make(Promise.resolve({ kind: 'refused', erased: true }));
    await flush();
    expect(onRefused).toHaveBeenCalledWith(true);
  });

  it('a refusal that is not an erasure hands on nothing', async () => {
    const { onRefused } = make(Promise.resolve({ kind: 'refused' }));
    await flush();
    expect(onRefused).toHaveBeenCalledWith(undefined);
  });
});
