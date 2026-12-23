import type { Operation } from '@fitlog/domain';
import { emptyMemberData, type LocalCache, type MemberData } from '../types';
import type { Persisted } from '../cache-rows';
import { clearGymCopies, clearSyncedCopies, keptAfterSignOut } from '../sign-out-copies';
import { afterRewrites, rewriteInTurn, trackClose } from '../store-closing';
import { openCache } from '../cache';

// AP-6 and PRD 20.1.1: what was downloaded leaves the phone at sign-out; what has not reached the server yet does not.

jest.mock('../cache', () => ({ openCache: jest.fn() }));

const USER = '00000000-0000-4000-8000-000000000001';
const entity = (id: string) => ({ id });
const op = (entityId: string, status: Operation['status']) =>
  ({ id: `op-${entityId}-${status}`, entityId, status }) as Operation;

/** Every list of a member's data with one entity in it, so a list added later is covered the day it exists. */
function everything(): MemberData {
  const data = emptyMemberData() as unknown as Record<string, unknown[]>;
  for (const key of Object.keys(data)) data[key] = [entity(`${key}-1`), entity(`${key}-2`)];
  return data as unknown as MemberData;
}

const saved = (patch: Partial<Persisted> = {}): Persisted => ({
  data: everything(),
  operations: [],
  drafts: {},
  ...patch,
});

describe('what stays after a sign-out', () => {
  it('drops every downloaded record and the time it was downloaded', () => {
    const kept = keptAfterSignOut(
      saved({ drafts: { __lastLoadedAt: '2026-12-23T10:00:00.000Z' } }),
    );
    expect(Object.values(kept.data).flat()).toEqual([]);
    expect(Object.keys(kept.data).sort()).toEqual(Object.keys(emptyMemberData()).sort());
    expect(kept.drafts).toEqual({});
  });

  it('keeps unsent work, the records it is about, and drops what the server already has', () => {
    const kept = keptAfterSignOut(
      saved({
        operations: [
          op('sessions-1', 'pending'),
          op('meals-2', 'rejected'),
          op('programmes-1', 'conflict'),
          op('sessions-2', 'synced'),
        ],
      }),
    );
    expect(kept.operations.map((o) => o.entityId)).toEqual([
      'sessions-1',
      'meals-2',
      'programmes-1',
    ]);
    expect(kept.data.sessions).toEqual([entity('sessions-1')]);
    expect(kept.data.meals).toEqual([entity('meals-2')]);
    expect(kept.data.programmes).toEqual([entity('programmes-1')]);
    expect(kept.data.body).toEqual([]);
  });

  it('removes a downloaded gym roster (PRD 20.1.1: logout and account switch)', () => {
    const kept = keptAfterSignOut(
      saved({ drafts: { 'gym-roster:v1:abc': { rows: [{ name: 'Asha' }] } } }),
    );
    expect(kept.drafts).toEqual({});
  });

  it('keeps typed forms and queued gym work, without what the server has confirmed', () => {
    const kept = keptAfterSignOut(
      saved({
        drafts: {
          'meal:2026-12-23:lunch': { name: 'Dal' },
          'gym-outbox:v1': [
            { id: 'a', status: 'pending' },
            { id: 'b', status: 'confirmed', payload: { reference: 'UPI-1' } },
            { id: 'c', status: 'rejected' },
            { id: 'd', status: 'conflict' },
          ],
          'gym-checkin:v1': [
            { id: 'e', status: 'synced' },
            { id: 'f', status: 'pending' },
            { id: 'g', status: 'needs_attention' },
          ],
        },
      }),
    );
    expect(kept.drafts['meal:2026-12-23:lunch']).toEqual({ name: 'Dal' });
    expect((kept.drafts['gym-outbox:v1'] as { id: string }[]).map((o) => o.id)).toEqual([
      'a',
      'c',
      'd',
    ]);
    expect((kept.drafts['gym-checkin:v1'] as { id: string }[]).map((o) => o.id)).toEqual([
      'f',
      'g',
    ]);
  });

  it('drops the edit drafts of downloaded records, which hold a copy of them', () => {
    const kept = keptAfterSignOut(
      saved({
        operations: [op('programmes-1', 'pending')],
        drafts: {
          'body-entry-body-1': { weight: '81.5' },
          'food:foods-2': { name: 'Paneer' },
          'programme:programmes-1': { name: 'unsent edit' },
          'gym:g1:member:m1': { phone: '+919800000001' },
          'nutrition-targets': { kcal: '2300' },
          'exercise-detail': { name: 'My press' },
          'body-entry': { weight: '80' },
        },
      }),
    );
    expect(Object.keys(kept.drafts).sort()).toEqual(['body-entry', 'programme:programmes-1']);
  });

  // AI-3: the review rows are the server's analysis with edits on it; the words not yet accepted are nowhere else.
  it('drops the review of an AI analysis and keeps the meal words not yet sent, with their resend ids', () => {
    const words = { id: 'request-1', operation: 'operation-1', text: 'two eggs' };
    const kept = keptAfterSignOut(
      saved({
        drafts: {
          'ai-review:30000000-0000-4000-8000-000000000001': {
            operationId: 'o',
            rows: [{ name: 'Egg', nutrients: { kcal: 156 } }],
          },
          'ai-describe:2026-12-23:lunch': words,
        },
      }),
    );
    expect(kept.drafts).toEqual({ 'ai-describe:2026-12-23:lunch': words });
  });

  it('never changes what it was given', () => {
    const input = saved({ drafts: { 'gym-roster:v1:abc': {} } });
    const before = JSON.stringify(input);
    keptAfterSignOut(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('a member not yet added', () => {
  it('survives a sign-out like other typed work, while the edit forms of members go', () => {
    const kept = keptAfterSignOut(
      saved({
        drafts: { 'gym:g1:member:new': { name: 'Typed' }, 'gym:g1:member:m1': { name: 'Read' } },
      }),
    );
    expect(kept.drafts).toEqual({ 'gym:g1:member:new': { name: 'Typed' } });
  });
});

describe('clearing the file on the phone', () => {
  const cacheOf = (content: Persisted | null) => ({
    read: jest.fn(async () => content),
    write: jest.fn<ReturnType<LocalCache['write']>, Parameters<LocalCache['write']>>(
      async () => undefined,
    ),
    close: jest.fn(async () => undefined),
  });
  const open = jest.mocked(openCache);
  beforeEach(() => open.mockReset());

  it('writes the reduced content and closes the file', async () => {
    const cache = cacheOf(saved());
    open.mockResolvedValue(cache as unknown as LocalCache);
    await clearSyncedCopies(USER);
    expect(open).toHaveBeenCalledWith(USER);
    const [data, operations, drafts] = cache.write.mock.calls[0]!;
    expect(Object.values(data).flat()).toEqual([]);
    expect(operations).toEqual([]);
    expect(drafts).toEqual({});
    expect(cache.close).toHaveBeenCalled();
  });

  it('writes nothing for an account that was never cached', async () => {
    const cache = cacheOf(null);
    open.mockResolvedValue(cache as unknown as LocalCache);
    await clearSyncedCopies(USER);
    expect(cache.write).not.toHaveBeenCalled();
    expect(cache.close).toHaveBeenCalled();
  });

  it('leaves the account alone when it has signed in again meanwhile', async () => {
    const cache = cacheOf(saved());
    open.mockResolvedValue(cache as unknown as LocalCache);
    await clearSyncedCopies(USER, () => true);
    expect(cache.read).not.toHaveBeenCalled();
    expect(cache.write).not.toHaveBeenCalled();
  });

  it('closes the file when the write fails', async () => {
    const cache = cacheOf(saved());
    cache.write.mockRejectedValue(new Error('disk full'));
    open.mockResolvedValue(cache as unknown as LocalCache);
    await expect(clearSyncedCopies(USER)).rejects.toThrow('disk full');
    expect(cache.close).toHaveBeenCalled();
  });

  it('holds back whoever asks to run after it until the rewrite is done', async () => {
    const order: string[] = [];
    let release!: () => void;
    const slow = rewriteInTurn(USER, async () => {
      await new Promise<void>((resolve) => (release = resolve));
      order.push('rewrite');
    });
    const waiting = afterRewrites(USER).then(() => order.push('open'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);
    release();
    await Promise.all([slow, waiting]);
    expect(order).toEqual(['rewrite', 'open']);
  });

  it('waits for the open store to finish its last write before it reads', async () => {
    const cache = cacheOf(saved());
    open.mockResolvedValue(cache as unknown as LocalCache);
    let closed!: () => void;
    trackClose(USER, new Promise<void>((resolve) => (closed = resolve)));
    const done = clearSyncedCopies(USER);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(open).not.toHaveBeenCalled();
    closed();
    await done;
    expect(cache.write).toHaveBeenCalled();
  });
});

// PRD 20.1.1 purges a downloaded roster at any logout; MB-1.offline keeps the member's own records when a session only ends.
describe('a session that ended without the member asking', () => {
  const roster = 'gym-roster:v1:g1';
  const member = 'gym:g1:member:m1';

  function fileWith(content: Persisted | null) {
    const writes: Persisted[] = [];
    jest.mocked(openCache).mockResolvedValue({
      read: async () => content,
      write: async (...[data, operations, drafts]: Parameters<LocalCache['write']>) =>
        void writes.push({ data, operations, drafts }),
      close: async () => {},
    } as unknown as LocalCache);
    return writes;
  }

  it('drops the other people the phone holds (roster, member form) and nothing of the member', async () => {
    const own = saved({
      operations: [op('sessions-1', 'pending')],
      drafts: { [roster]: { rows: [] }, [member]: { phone: '1' }, __lastLoadedAt: 'then' },
    });
    const writes = fileWith(own);
    await clearGymCopies(USER);
    expect(writes).toEqual([{ ...own, drafts: { __lastLoadedAt: 'then' } }]);
  });

  it('keeps the form of a member not yet added: it was typed here and is nowhere else', async () => {
    const own = saved({
      drafts: { 'gym:g1:member:new': { name: 'Typed' }, [member]: { phone: '1' } },
    });
    const writes = fileWith(own);
    await clearGymCopies(USER);
    expect(writes[0]!.drafts).toEqual({ 'gym:g1:member:new': { name: 'Typed' } });
  });

  it('drops the gym commands the server has taken, and keeps unsent ones and the member own check-ins', async () => {
    const entry = (id: string, status: string) => ({ id, status });
    const checkins = [entry('c', 'synced'), entry('d', 'needs_attention')];
    const writes = fileWith(
      saved({
        drafts: {
          'gym-outbox:v1': [entry('a', 'pending'), entry('b', 'confirmed'), entry('e', 'rejected')],
          'gym-checkin:v1': checkins,
        },
      }),
    );
    await clearGymCopies(USER);
    expect(writes[0]!.drafts).toEqual({
      'gym-outbox:v1': [entry('a', 'pending'), entry('e', 'rejected')],
      'gym-checkin:v1': checkins,
    });
  });

  it('leaves the account alone when it has signed in again meanwhile', async () => {
    const writes = fileWith(saved({ drafts: { [roster]: { rows: [] } } }));
    await clearGymCopies(USER, () => true);
    expect(writes).toEqual([]);
  });

  it('writes nothing when the phone holds nothing for the account', async () => {
    const writes = fileWith(null);
    await clearGymCopies(USER);
    expect(writes).toEqual([]);
  });
});

describe('two rewrites of one account file', () => {
  const roster = 'gym-roster:v1:g1';
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  /** A file that keeps what was last written, and whose reads answer late, as a database does. */
  function lateFile(start: Persisted) {
    let content: Persisted | null = start;
    jest.mocked(openCache).mockImplementation(
      async () =>
        ({
          read: async () => {
            const seen = content;
            await pause(10);
            return seen;
          },
          write: async (...[data, operations, drafts]: Parameters<LocalCache['write']>) => {
            content = { data, operations, drafts };
          },
          close: async () => {},
        }) as unknown as LocalCache,
    );
    return { content: () => content, erase: async () => void (content = null) };
  }

  it('the two clearings of one account never write back what the other removed', async () => {
    const file = lateFile(saved({ drafts: { [roster]: { rows: [] } } }));
    await Promise.all([clearSyncedCopies(USER), clearGymCopies(USER)]);
    expect(Object.values(file.content()!.data).flat()).toEqual([]);
    expect(file.content()!.drafts).toEqual({});
  });

  it('an erasure asked for during a clearing waits for it, so nothing is written back', async () => {
    const file = lateFile(saved());
    const clearing = clearSyncedCopies(USER);
    await pause(3);
    await Promise.all([clearing, rewriteInTurn(USER, file.erase)]);
    expect(file.content()).toBeNull();
  });
});
