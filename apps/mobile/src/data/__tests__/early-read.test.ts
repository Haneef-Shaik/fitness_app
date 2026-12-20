import { createEarlyRead, freshAfterFailure } from '../early-read';

/** QA-3.cold: a read begun before its consumer mounts, handed over once, never stale and never to another account. */
describe('an early read', () => {
  it('is handed to its consumer once, and only for the key it was begun for', async () => {
    const read = createEarlyRead<string>();
    read.begin('a', async () => 'answer');
    expect(await read.take('b')).toBeNull();
    // Asking for another key used it up: nothing is left to hand over.
    expect(read.take('a')).toBeNull();
    read.begin('a', async () => 'answer');
    await expect(read.take('a')).resolves.toBe('answer');
    expect(read.take('a')).toBeNull();
  });

  it('is not handed over once it is older than its limit', () => {
    let clock = 0;
    const read = createEarlyRead<string>(15_000, () => clock);
    read.begin('a', async () => 'answer');
    clock = 15_001;
    expect(read.take('a')).toBeNull();
    clock = 0;
    read.begin('a', async () => 'answer');
    clock = 15_000;
    expect(read.take('a')).not.toBeNull();
  });

  it('is begun once for a key while it is fresh, and begun again when it is old or for another key', () => {
    let clock = 0;
    const start = jest.fn(async () => 'x');
    const read = createEarlyRead<string>(1000, () => clock);
    read.begin('a', start);
    read.begin('a', start);
    expect(start).toHaveBeenCalledTimes(1);
    read.begin('b', start);
    expect(start).toHaveBeenCalledTimes(2);
    clock = 2000;
    read.begin('b', start);
    expect(start).toHaveBeenCalledTimes(3);
  });

  it('is dropped by discard, and a read nobody takes does not surface as an unhandled rejection', async () => {
    const read = createEarlyRead<string>();
    read.begin('a', async () => 'answer');
    read.discard();
    expect(read.take('a')).toBeNull();
    const seen: unknown[] = [];
    const onRejection = (reason: unknown) => seen.push(reason);
    process.on('unhandledRejection', onRejection);
    read.begin('a', () => Promise.reject(new Error('refused')));
    await new Promise((done) => setTimeout(done, 20));
    process.off('unhandledRejection', onRejection);
    expect(seen).toEqual([]);
  });

  it('hands the failure to the consumer that takes it', async () => {
    const read = createEarlyRead<string>();
    read.begin('a', () => Promise.reject(new Error('refused')));
    await expect(read.take('a')).rejects.toThrow('refused');
  });

  it('treats a start that throws at once as nothing begun', () => {
    const read = createEarlyRead<string>();
    read.begin('a', () => {
      throw new Error('no backend');
    });
    expect(read.take('a')).toBeNull();
  });
});

/** A failure that came before the screen mounted (a radio not up yet) is not the screen's answer, unless it is the server's refusal. */
describe('freshAfterFailure', () => {
  const refused = Object.assign(new Error('banned'), { status: 403, code: '42501' });

  it('hands over the early answer when it succeeds, without asking again', async () => {
    const fresh = jest.fn(async () => 'fresh');
    await expect(freshAfterFailure(Promise.resolve('early'), fresh)).resolves.toBe('early');
    expect(fresh).not.toHaveBeenCalled();
  });

  it('asks once more, afresh, when the early read failed to reach the server', async () => {
    const fresh = jest.fn(async () => 'fresh');
    await expect(
      freshAfterFailure(Promise.reject(new Error('Network request failed')), fresh),
    ).resolves.toBe('fresh');
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it('does not hide a failure of the fresh read', async () => {
    const boom = new Error('still down');
    await expect(
      freshAfterFailure(Promise.reject(new Error('x')), async () => Promise.reject(boom)),
    ).rejects.toBe(boom);
  });

  it('hands the server refusal over as it is, without asking again', async () => {
    const fresh = jest.fn(async () => 'fresh');
    await expect(freshAfterFailure(Promise.reject(refused), fresh)).rejects.toBe(refused);
    expect(fresh).not.toHaveBeenCalled();
  });
});

describe('the early cold start has no age limit of its own', () => {
  it('createEarlyRead with an infinite limit still hands over after a long wait', () => {
    let clock = 0;
    const read = createEarlyRead<string>(Number.POSITIVE_INFINITY, () => clock);
    read.begin('a', async () => 'answer');
    clock = 10 * 60_000;
    expect(read.take('a')).not.toBeNull();
  });
});
