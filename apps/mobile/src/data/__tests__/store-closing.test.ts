import { afterStoreClosed, trackClose } from '../store-closing';

// The wipe of a refused account waits for every store of that account that is still closing (D17).

const deferred = () => {
  let done!: () => void;
  const promise = new Promise<void>((resolve) => (done = resolve));
  return { promise, done };
};

describe('store-closing', () => {
  it('resolves at once when nothing is closing', async () => {
    await expect(afterStoreClosed('nobody')).resolves.toBeUndefined();
  });

  it('waits for a close that is running, and for none after it settles', async () => {
    const close = deferred();
    trackClose('u1', close.promise);
    let waited = false;
    const after = afterStoreClosed('u1').then(() => (waited = true));
    await Promise.resolve();
    expect(waited).toBe(false);
    close.done();
    await after;
    expect(waited).toBe(true);
  });

  it('waits for both when a second close of the same account starts first-in, last-out', async () => {
    const first = deferred();
    const second = deferred();
    trackClose('u2', first.promise);
    trackClose('u2', second.promise);
    let waited = false;
    const after = afterStoreClosed('u2').then(() => (waited = true));
    second.done();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(waited).toBe(false);
    first.done();
    await after;
    expect(waited).toBe(true);
  });

  it('a close that fails still lets the wipe go ahead', async () => {
    trackClose('u3', Promise.reject(new Error('disk full')));
    await expect(afterStoreClosed('u3')).resolves.toBeUndefined();
  });

  it('keeps accounts apart', async () => {
    const mine = deferred();
    trackClose('u4', mine.promise);
    await expect(afterStoreClosed('u5')).resolves.toBeUndefined();
    mine.done();
  });
});
