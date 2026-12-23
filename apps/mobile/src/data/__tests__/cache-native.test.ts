import { openCache } from '../cache.native';
import type { Operation, WorkoutSession } from '@fitlog/domain';
import { REALISTIC_HISTORY, seedMemberData } from '../commit-benchmark-seed';
import { emptyMemberData, type MemberData } from '../types';
import { openMemberStore } from '../member-session';
import { gymCommand } from '../gym-api';
import { gymCheckin } from '../gym-visits-api';
import { syncGymOutbox } from '../gym-outbox';
import { syncCheckins } from '../gym-checkin-outbox';

jest.mock('../gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('../gym-visits-api', () => ({ gymCheckin: jest.fn() }));

/**
 * The encrypted member cache (SQLCipher, key in SecureStore) on a native build.
 *
 * The fake below models the two expo-sqlite facts that broke the Android release build (DS-1, 2 Dec 2026):
 * - `PRAGMA key` applies only to the native connection it runs on;
 * - `withExclusiveTransactionAsync` opens a NEW native connection (expo-sqlite 57,
 *   `Transaction.createAsync` sets `useNewConnection: true`), which never receives the key.
 * An encrypted file read without its key fails with SQLCipher's "file is not a database".
 */

const NOT_A_DATABASE =
  "Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: Error code : file is not a database";
interface FakeRow {
  kind: string;
  id: string;
  seq: number;
  value: string;
}
interface FakeFile {
  key: string | null;
  /** The value the first version of the cache stored: one JSON document in row 1. */
  rows: Map<number, string>;
  /** The rows table, by kind and id. */
  table?: Map<string, FakeRow>;
  /** Unsent operations set aside by a refusal (D17), by id. */
  parked?: Map<string, { id: string; seq: number; value: string }>;
}
const mockFiles = new Map<string, FakeFile>();
const mockSecure = new Map<string, string>();
const mockDeleted: string[] = [];
let mockConnections = 0;
let mockCloseFails = false;
/** Every statement that changed a row, in order. */
const mockWrites: string[] = [];
/** Every call that reaches the native module, in order: the hops a commit costs. */
const mockCalls: string[] = [];
/** Rows in each INSERT and DELETE statement that ran, in order. */
const mockStatementSizes: { insert: number[]; remove: number[] } = { insert: [], remove: [] };
/** Makes the next prepare fail, and the next ROLLBACK. */
let mockFailPrepare = false;
let mockFailRollback = false;
/** The next COMMIT fails and leaves the transaction open on the connection. */
let mockFailCommit = false;
/** The next INSERT is applied and then reports an error, like a native call that fails after the commit. */
let mockFailAfterApply = false;
/** Statements prepared and not yet finalized. */
let mockOpenStatements = 0;
/** Fails the n-th row write of the next transaction (1 is the first). */
let mockFailRowWrite: number | null = null;
/** Holds the next row write until it is released, so two writes can overlap. */
let mockHold: Promise<void> | null = null;

function mockConnection(name: string) {
  mockConnections += 1;
  let key: string | null = null;
  const file = () => {
    const existing = mockFiles.get(name);
    if (existing) return existing;
    const created: FakeFile = { key, rows: new Map(), table: new Map() };
    mockFiles.set(name, created);
    return created;
  };
  const readable = () => {
    const f = file();
    if (f.key !== key) throw new Error(NOT_A_DATABASE);
    return f;
  };
  let snapshot: {
    table: Map<string, FakeRow>;
    rows: Map<number, string>;
    parked: Map<string, { id: string; seq: number; value: string }>;
  } | null = null;
  let rowWrites = 0;
  async function runStatement(sql: string, params: unknown[]) {
    const f = readable();
    const table = (f.table ??= new Map());
    if (sql.startsWith('INSERT INTO member_rows')) {
      const hold = mockHold;
      mockHold = null;
      if (hold) await hold;
      // Outside a transaction every statement is its own write, so its rows are counted from one.
      if (!snapshot) rowWrites = 0;
      // One statement is atomic: if any row of it fails, none of it is applied.
      const groups: [string, string, number, string][] = [];
      for (let i = 0; i < params.length; i += 4)
        groups.push(params.slice(i, i + 4) as [string, string, number, string]);
      mockStatementSizes.insert.push(groups.length);
      groups.forEach(() => {
        rowWrites += 1;
        if (mockFailRowWrite !== null && rowWrites === mockFailRowWrite) {
          mockFailRowWrite = null;
          throw new Error('disk full');
        }
      });
      for (const [kind, id, seq, value] of groups) {
        table.set(`${kind}\u0000${id}`, { kind, id, seq, value });
        mockWrites.push(`upsert ${kind}`);
      }
      if (mockFailAfterApply) {
        mockFailAfterApply = false;
        throw new Error('lost the answer');
      }
    } else if (sql.startsWith('DELETE FROM member_rows WHERE')) {
      const pairs = params as string[];
      mockStatementSizes.remove.push(pairs.length / 2);
      for (let i = 0; i < pairs.length; i += 2) {
        table.delete(`${pairs[i]}\u0000${pairs[i + 1]}`);
        mockWrites.push(`delete ${pairs[i]}`);
      }
    } else if (sql === 'DELETE FROM member_rows') table.clear();
    else if (sql.startsWith('INSERT OR REPLACE INTO member_parked')) {
      const [id, seq, value] = params as [string, number, string];
      (f.parked ??= new Map()).set(id, { id, seq, value });
      mockWrites.push('park');
    } else if (sql === 'DELETE FROM member_parked') (f.parked ??= new Map()).clear();
    else if (sql.startsWith('DELETE FROM member_cache')) f.rows.clear();
    else throw new Error(`unexpected statement ${sql}`);
    return { changes: 1, lastInsertRowId: 1 };
  }
  const db = {
    async execAsync(sql: string) {
      mockCalls.push(`exec ${sql.slice(0, 400)}`);
      const match = /^PRAGMA key = "x'([0-9a-f]+)'";$/.exec(sql);
      if (match) {
        key = match[1] ?? null;
        return;
      }
      if (sql === 'BEGIN') {
        // SQLite refuses a transaction inside a transaction on the same connection.
        if (snapshot) throw new Error('cannot start a transaction within a transaction');
        const f = readable();
        f.table ??= new Map();
        snapshot = {
          table: new Map(f.table),
          rows: new Map(f.rows),
          parked: new Map(f.parked ?? []),
        };
        rowWrites = 0;
        return;
      }
      if (sql === 'COMMIT') {
        if (mockFailCommit) {
          mockFailCommit = false;
          throw new Error('commit failed');
        }
        snapshot = null;
        return;
      }
      if (sql === 'ROLLBACK') {
        if (mockFailRollback) throw new Error('rollback failed');
        const f = readable();
        if (snapshot) Object.assign(f, snapshot);
        snapshot = null;
        return;
      }
      readable();
    },
    async getFirstAsync(sql: string) {
      if (sql === 'PRAGMA cipher_version') return { cipher_version: '4.6.1 community' };
      const f = readable();
      if (sql.startsWith('SELECT value FROM member_cache')) {
        const value = f.rows.get(1);
        return value === undefined ? null : { value };
      }
      if (sql.startsWith('SELECT count(*) AS n FROM member_rows'))
        return { n: (f.table ??= new Map()).size };
      if (sql.startsWith('SELECT count(*)')) return { n: 0 };
      throw new Error(`unexpected query ${sql}`);
    },
    async getAllAsync(sql: string) {
      const f = readable();
      if (sql.startsWith('SELECT id,seq,value FROM member_parked'))
        return [...(f.parked ??= new Map()).values()].map((row) => ({ ...row }));
      if (!sql.startsWith('SELECT kind,id,seq,value FROM member_rows'))
        throw new Error(`unexpected query ${sql}`);
      return [...(f.table ??= new Map()).values()].map((row) => ({ ...row }));
    },
    async runAsync(sql: string, ...params: unknown[]) {
      mockCalls.push(`run ${sql.slice(0, 20)}`);
      return runStatement(sql, params);
    },
    async prepareAsync(sql: string) {
      mockCalls.push('prepare');
      if (mockFailPrepare) {
        mockFailPrepare = false;
        throw new Error('prepare failed');
      }
      mockOpenStatements += 1;
      let open = true;
      return {
        async executeAsync(...params: unknown[]) {
          if (!open) throw new Error('statement finalized');
          mockCalls.push('execute');
          return runStatement(sql, params);
        },
        async finalizeAsync() {
          mockCalls.push('finalize');
          if (!open) throw new Error('statement already finalized');
          open = false;
          mockOpenStatements -= 1;
        },
      };
    },
    async withExclusiveTransactionAsync(task: (tx: unknown) => Promise<void>) {
      const tx = mockConnection(name);
      await tx.execAsync('BEGIN');
      await task(tx);
      await tx.execAsync('COMMIT');
    },
    async withTransactionAsync(task: () => Promise<void>) {
      await task();
    },
    async closeAsync() {
      if (mockCloseFails) throw new Error('close failed');
    },
  };
  return db;
}

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async (name: string) => mockConnection(name)),
  deleteDatabaseAsync: jest.fn(async (name: string) => {
    mockDeleted.push(name);
    mockFiles.delete(name);
  }),
}));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async (k: string) => mockSecure.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockSecure.set(k, v);
  }),
}));
let mockByte = 0;
jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => Uint8Array.from({ length: n }, () => (mockByte += 7) % 256),
}));

const owner = '00000000-0000-4000-8000-0000000000aa';
const dbName = `fitlog_${owner}.db`;
const keyName = `fitlog.database.${owner}`;

beforeEach(() => {
  mockFiles.clear();
  mockSecure.clear();
  mockDeleted.length = 0;
  mockConnections = 0;
  mockCloseFails = false;
  mockWrites.length = 0;
  mockCalls.length = 0;
  mockStatementSizes.insert.length = 0;
  mockStatementSizes.remove.length = 0;
  mockFailPrepare = false;
  mockFailRollback = false;
  mockFailCommit = false;
  mockFailAfterApply = false;
  mockOpenStatements = 0;
  mockFailRowWrite = null;
  mockHold = null;
});

describe('encrypted member cache (native)', () => {
  it('writes and reads back through the keyed connection, so a durable write never meets an unkeyed one', async () => {
    const cache = await openCache(owner);
    const data = emptyMemberData();
    await cache.write(data, [], { note: 'kept' });
    await expect(cache.read()).resolves.toEqual({ data, operations: [], drafts: { note: 'kept' } });
    expect(mockConnections).toBe(1);
  });

  it('reopens the same file with the stored key after a restart', async () => {
    await (await openCache(owner)).write(emptyMemberData(), [], { n: 1 });
    const again = await openCache(owner);
    await expect(again.read()).resolves.toMatchObject({ drafts: { n: 1 } });
    expect(mockDeleted).toEqual([]);
  });

  it('replaces a file left without a key (a previous install), since nothing in it can ever be read', async () => {
    mockFiles.set(dbName, { key: 'ffff', rows: new Map([[1, '{"orphan":true}']]) });
    const cache = await openCache(owner);
    expect(mockDeleted).toEqual([dbName]);
    await expect(cache.read()).resolves.toBeNull();
    await cache.write(emptyMemberData(), [], {});
    await expect(cache.read()).resolves.not.toBeNull();
  });

  it('never deletes a file whose stored key exists but does not open it: unsynced work may still be in it', async () => {
    mockSecure.set(keyName, 'ab'.repeat(32));
    mockFiles.set(dbName, { key: 'cd'.repeat(32), rows: new Map([[1, '{"pending":true}']]) });
    await expect(openCache(owner)).rejects.toThrow(/file is not a database/);
    expect(mockDeleted).toEqual([]);
    expect(mockFiles.get(dbName)?.rows.get(1)).toBe('{"pending":true}');
  });

  it('gives the recovery another chance when replacing the orphan file fails, because the new key is saved only after success', async () => {
    mockFiles.set(dbName, { key: 'ffff', rows: new Map() });
    const sqlite = jest.requireMock<{ deleteDatabaseAsync: jest.Mock }>('expo-sqlite');
    sqlite.deleteDatabaseAsync.mockImplementationOnce(async () => {
      throw new Error('Database is open');
    });
    await expect(openCache(owner)).rejects.toThrow('Database is open');
    expect(mockSecure.has(keyName)).toBe(false);
    const cache = await openCache(owner);
    expect(mockDeleted).toEqual([dbName]);
    await cache.write(emptyMemberData(), [], {});
    await expect((await openCache(owner)).read()).resolves.not.toBeNull();
  });

  it('opens one owner at a time on first launch, so two opens cannot encrypt the file under two keys', async () => {
    const [first, second] = await Promise.all([openCache(owner), openCache(owner)]);
    await first.write(emptyMemberData(), [], { from: 'first' });
    await second.write(emptyMemberData(), [], { from: 'second' });
    await expect((await openCache(owner)).read()).resolves.toMatchObject({
      drafts: { from: 'second' },
    });
    expect(mockDeleted).toEqual([]);
  });

  it('rethrows a new-key failure that is not a key mismatch without deleting anything', async () => {
    mockFiles.set(dbName, { key: 'ffff', rows: new Map() });
    const sqlite = jest.requireMock<{ openDatabaseAsync: jest.Mock }>('expo-sqlite');
    sqlite.openDatabaseAsync.mockImplementationOnce(async () => {
      throw new Error('disk I/O error');
    });
    await expect(openCache(owner)).rejects.toThrow('disk I/O error');
    expect(mockDeleted).toEqual([]);
  });

  it('never treats a failed key read as "no key": the file and its unsynced work are kept', async () => {
    mockSecure.set(keyName, 'ab'.repeat(32));
    const blob = JSON.stringify({
      data: emptyMemberData(),
      operations: [],
      drafts: { pending: true },
    });
    mockFiles.set(dbName, { key: 'ab'.repeat(32), rows: new Map([[1, blob]]) });
    const secure = jest.requireMock<{ getItemAsync: jest.Mock }>('expo-secure-store');
    secure.getItemAsync.mockImplementationOnce(async () => {
      throw new Error('User interaction is not allowed');
    });
    await expect(openCache(owner)).rejects.toThrow('User interaction is not allowed');
    expect(mockDeleted).toEqual([]);
    expect(mockFiles.get(dbName)?.rows.get(1)).toBe(blob);
    await expect((await openCache(owner)).read()).resolves.toEqual({
      data: emptyMemberData(),
      operations: [],
      drafts: { pending: true },
    });
  });

  it('fails the first open when the new key cannot be saved, so nothing is written under a key that is lost', async () => {
    const secure = jest.requireMock<{ setItemAsync: jest.Mock }>('expo-secure-store');
    secure.setItemAsync.mockImplementationOnce(async () => {
      throw new Error('keystore unavailable');
    });
    await expect(openCache(owner)).rejects.toThrow('keystore unavailable');
    expect(mockSecure.has(keyName)).toBe(false);
    const cache = await openCache(owner);
    await cache.write(emptyMemberData(), [], { after: 'retry' });
    await expect((await openCache(owner)).read()).resolves.toMatchObject({
      drafts: { after: 'retry' },
    });
  });

  it('still replaces an orphan file when closing the unreadable connection also fails', async () => {
    mockFiles.set(dbName, { key: 'ffff', rows: new Map() });
    mockCloseFails = true;
    const cache = await openCache(owner);
    expect(mockDeleted).toEqual([dbName]);
    mockCloseFails = false;
    await cache.write(emptyMemberData(), [], {});
    await expect(cache.read()).resolves.not.toBeNull();
  });

  it('clears the member cache on sign-out', async () => {
    const cache = await openCache(owner);
    await cache.write(emptyMemberData(), [], { note: 'x' });
    await cache.clear();
    await expect(cache.read()).resolves.toBeNull();
    await expect((await openCache(owner)).read()).resolves.toBeNull();
  });

  it('rejects an owner id that is not a UUID before touching storage', async () => {
    await expect(openCache('../escape')).rejects.toThrow('Invalid account');
    expect(mockConnections).toBe(0);
  });
});

describe('the cache as rows (MB-3 durable commit)', () => {
  const history = {
    exercises: 6,
    foods: 5,
    completedSessions: 4,
    setsPerSession: 3,
    meals: 6,
    bodyEntries: 3,
  };
  const world = () => seedMemberData(owner, history);
  const operation = (n: number) =>
    ({
      id: `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`,
      ownerId: owner,
      entityId: '00000000-0000-4000-8000-000000000001',
      kind: 'set.commit',
      baseRevision: n,
      payload: { n },
      dependencies: [],
      attempts: 0,
      status: 'pending',
      error: null,
      createdAt: '2026-12-06T10:00:00.000Z',
    }) as unknown as Operation;

  it('reads back exactly what was written, lists in order, with operations and drafts', async () => {
    const cache = await openCache(owner);
    const data = world();
    const operations = [operation(1), operation(2), operation(3)];
    await cache.write(data, operations, { a: 1, b: { nested: [1, 2] } });
    await expect(cache.read()).resolves.toEqual({
      data,
      operations,
      drafts: { a: 1, b: { nested: [1, 2] } },
    });
  });

  it('writes only the rows that changed: one session and one operation for a set commit', async () => {
    const cache = await openCache(owner);
    const data = world();
    await cache.write(data, [operation(1)], {});
    mockWrites.length = 0;
    const [first, ...rest] = data.sessions;
    const changed = { ...(first as WorkoutSession), revision: 99 };
    await cache.write({ ...data, sessions: [changed, ...rest] }, [operation(1), operation(2)], {});
    expect([...mockWrites].sort()).toEqual(['upsert operation', 'upsert sessions']);
    const back = await cache.read();
    expect(back?.data.sessions[0]?.revision).toBe(99);
    expect(back?.operations).toHaveLength(2);
  });

  it('writes nothing when nothing changed, even for a new copy of the same data', async () => {
    const cache = await openCache(owner);
    const data = world();
    await cache.write(data, [operation(1)], { k: 'v' });
    mockWrites.length = 0;
    await cache.write(structuredClone(data), [operation(1)], { k: 'v' });
    expect(mockWrites).toEqual([]);
  });

  it('removes the row of a deleted entity, a dropped operation and a dropped draft', async () => {
    const cache = await openCache(owner);
    const data = world();
    await cache.write(data, [operation(1), operation(2)], { gone: true });
    mockWrites.length = 0;
    await cache.write({ ...data, meals: data.meals.slice(1) }, [operation(2)], {});
    const back = await cache.read();
    expect(back?.data.meals).toHaveLength(data.meals.length - 1);
    expect(back?.operations.map((o) => o.baseRevision)).toEqual([2]);
    expect(back?.drafts).toEqual({});
    expect(mockWrites).toContain('delete meals');
    expect(mockWrites).toContain('delete operation');
    expect(mockWrites).toContain('delete draft');
  });

  it('keeps the order of a list that is reordered', async () => {
    const cache = await openCache(owner);
    const data = world();
    await cache.write(data, [], {});
    mockWrites.length = 0;
    const [a, b, ...rest] = data.sessions as WorkoutSession[];
    const reordered = [b, a, ...rest] as WorkoutSession[];
    await cache.write({ ...data, sessions: reordered }, [], {});
    expect(mockWrites).toEqual(['upsert sessions', 'upsert sessions']);
    expect((await cache.read())?.data.sessions.map((s) => s.id)).toEqual(
      reordered.map((s) => s.id),
    );
  });

  it('a commit that fails part way changes nothing, and the next write goes through', async () => {
    const cache = await openCache(owner);
    const data = world();
    await cache.write(data, [operation(1)], {});
    const [first, ...rest] = data.sessions;
    const nextData = {
      ...data,
      sessions: [{ ...(first as WorkoutSession), revision: 50 }, ...rest],
    };
    const nextOperations = [operation(1), operation(2)];
    mockFailRowWrite = 2;
    await expect(cache.write(nextData, nextOperations, {})).rejects.toThrow('disk full');
    const kept = await cache.read();
    expect(kept?.operations).toHaveLength(1);
    expect(kept?.data.sessions[0]?.revision).toBe(data.sessions[0]?.revision);
    await cache.write(nextData, nextOperations, {});
    const after = await cache.read();
    expect(after?.operations).toHaveLength(2);
    expect(after?.data.sessions[0]?.revision).toBe(50);
  });

  it('two writes started together are applied in order', async () => {
    const cache = await openCache(owner);
    const data = world();
    await Promise.all([
      cache.write(data, [operation(1)], {}),
      cache.write(data, [operation(1), operation(2)], {}),
    ]);
    expect((await cache.read())?.operations).toHaveLength(2);
  });

  it('a write that starts while another is in its transaction waits for it', async () => {
    const cache = await openCache(owner);
    const data = world();
    let release: () => void = () => undefined;
    mockHold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = cache.write(data, [operation(1)], {});
    const second = cache.write(data, [operation(1), operation(2)], {});
    release();
    await Promise.all([first, second]);
    expect((await cache.read())?.operations).toHaveLength(2);
  });

  it('survives a relaunch: a new open of the same file sees every committed row', async () => {
    const data = world();
    await (await openCache(owner)).write(data, [operation(1), operation(2)], { d: 1 });
    const again = await openCache(owner);
    await expect(again.read()).resolves.toEqual({
      data,
      operations: [operation(1), operation(2)],
      drafts: { d: 1 },
    });
    mockWrites.length = 0;
    await again.write(data, [operation(1), operation(2), operation(3)], { d: 1 });
    expect(mockWrites).toEqual(['upsert operation']);
  });

  it('splits a cache written as one JSON value into rows on the first open, then removes the value', async () => {
    const data = world();
    const legacy = JSON.stringify({ data, operations: [operation(1)], drafts: { d: 2 } });
    mockSecure.set(keyName, 'ab'.repeat(32));
    mockFiles.set(dbName, { key: 'ab'.repeat(32), rows: new Map([[1, legacy]]) });
    const cache = await openCache(owner);
    await expect(cache.read()).resolves.toEqual({
      data,
      operations: [operation(1)],
      drafts: { d: 2 },
    });
    expect(mockFiles.get(dbName)?.rows.size).toBe(0);
    mockWrites.length = 0;
    await cache.write(data, [operation(1)], { d: 2 });
    expect(mockWrites).toEqual([]);
  });

  it('a migration that fails leaves the original value untouched, and the next open completes it', async () => {
    const data = world();
    const legacy = JSON.stringify({ data, operations: [operation(1)], drafts: {} });
    mockSecure.set(keyName, 'ab'.repeat(32));
    mockFiles.set(dbName, { key: 'ab'.repeat(32), rows: new Map([[1, legacy]]) });
    mockFailRowWrite = 3;
    await expect(openCache(owner)).rejects.toThrow('disk full');
    expect(mockFiles.get(dbName)?.rows.get(1)).toBe(legacy);
    expect(mockFiles.get(dbName)?.table?.size).toBe(0);
    const cache = await openCache(owner);
    await expect(cache.read()).resolves.toMatchObject({ operations: [operation(1)] });
    expect(mockFiles.get(dbName)?.rows.size).toBe(0);
  });

  it('clears every row, and the next write puts everything back', async () => {
    const cache = await openCache(owner);
    const data = world();
    await cache.write(data, [operation(1)], {});
    await cache.clear();
    await expect(cache.read()).resolves.toBeNull();
    mockWrites.length = 0;
    await cache.write(data, [operation(1)], {});
    expect(mockWrites.length).toBeGreaterThan(data.sessions.length);
    await expect(cache.read()).resolves.toMatchObject({ operations: [operation(1)] });
  });

  it('stores every list a member has, including recipes and favourites added after the first version', async () => {
    const cache = await openCache(owner);
    const data = {
      ...world(),
      recipes: [{ id: '00000000-0000-4000-8000-0000000000c1', name: 'Dal' }],
      favourites: [{ kind: 'food', id: '00000000-0000-4000-8000-0000000000c2' }],
    } as unknown as MemberData;
    expect(Object.keys(data).sort()).toEqual(Object.keys(emptyMemberData()).sort());
    await cache.write(data, [], {});
    await expect(cache.read()).resolves.toMatchObject({
      data: { recipes: data.recipes, favourites: data.favourites },
    });
  });

  it('keeps every version of an exercise: the server keys exercises by id and version', async () => {
    const cache = await openCache(owner);
    const data = world();
    const v1 = data.exercises[0] as MemberData['exercises'][number];
    const v2 = { ...v1, version: v1.version + 1, name: `${v1.name} v2` };
    const withVersions = { ...data, exercises: [v1, v2, ...data.exercises.slice(1)] };
    await cache.write(withVersions, [], {});
    expect((await cache.read())?.data.exercises).toEqual(withVersions.exercises);
    const again = await openCache(owner);
    expect((await again.read())?.data.exercises).toEqual(withVersions.exercises);
  });

  it('keeps a food favourite and a recipe favourite that carry the same id', async () => {
    const cache = await openCache(owner);
    const id = '00000000-0000-4000-8000-0000000000c3';
    const favourites = [
      { kind: 'food', id },
      { kind: 'recipe', id },
    ] as MemberData['favourites'];
    await cache.write({ ...world(), favourites }, [], {});
    expect((await cache.read())?.data.favourites).toEqual(favourites);
  });

  it('refuses to write two entities that would share a row, instead of silently dropping one', async () => {
    const cache = await openCache(owner);
    const data = world();
    const first = data.meals[0] as MemberData['meals'][number];
    await expect(
      cache.write({ ...data, meals: [first, { ...first, revision: first.revision + 1 }] }, [], {}),
    ).rejects.toThrow(/same row/);
  });

  it('migrates a cache written before recipes and favourites existed', async () => {
    const { recipes: _recipes, favourites: _favourites, ...before } = world();
    const legacy = JSON.stringify({ data: before, operations: [operation(1)], drafts: {} });
    mockSecure.set(keyName, 'ab'.repeat(32));
    mockFiles.set(dbName, { key: 'ab'.repeat(32), rows: new Map([[1, legacy]]) });
    const cache = await openCache(owner);
    await expect(cache.read()).resolves.toMatchObject({
      data: { ...before, recipes: [], favourites: [] },
      operations: [operation(1)],
    });
    expect(mockFiles.get(dbName)?.rows.size).toBe(0);
  });

  it('a legacy value found beside rows never overwrites them, and is removed', async () => {
    const data = world();
    const cache = await openCache(owner);
    await cache.write(data, [operation(1), operation(2)], {});
    const [first, ...rest] = data.sessions as WorkoutSession[];
    const older = {
      ...(first as WorkoutSession),
      revision: (first as WorkoutSession).revision - 1,
    };
    const stale = JSON.stringify({
      data: { ...data, sessions: [older, ...rest] },
      operations: [operation(1)],
      drafts: {},
    });
    mockFiles.get(dbName)?.rows.set(1, stale);
    const reopened = await openCache(owner);
    await expect(reopened.read()).resolves.toMatchObject({
      data,
      operations: [operation(1), operation(2)],
    });
    expect(mockFiles.get(dbName)?.rows.size).toBe(0);
  });

  it('stays on the one keyed connection: no second connection opens for a transaction', async () => {
    const cache = await openCache(owner);
    await cache.write(world(), [operation(1)], {});
    await cache.read();
    expect(mockConnections).toBe(1);
  });

  describe('the durable commit is one native statement (MB-3.fast)', () => {
    const seeded = async () => {
      const cache = await openCache(owner);
      const data = world();
      await cache.write(data, [operation(1)], {});
      const session = data.sessions[0] as WorkoutSession;
      const changed = {
        ...data,
        sessions: [{ ...session, revision: session.revision + 1 }, ...data.sessions.slice(1)],
      };
      return { cache, data, changed };
    };

    it('writes a set commit (one session row, one operation row) with a single statement run: no BEGIN, no COMMIT, no per-row prepare', async () => {
      const { cache, changed } = await seeded();
      // A first commit of this size prepares its statement once; warm it first so the next one shows the steady state.
      await cache.write(changed, [operation(1), operation(2)], {});
      const again = {
        ...changed,
        sessions: [
          { ...(changed.sessions[0] as WorkoutSession), revision: 99 },
          ...changed.sessions.slice(1),
        ],
      };
      mockCalls.length = 0;
      await cache.write(again, [operation(1), operation(2), operation(3)], {});
      expect(mockCalls).toEqual(['execute']);
      expect((await cache.read())?.operations).toHaveLength(3);
    });

    it('prepares a statement once per row count and reuses it', async () => {
      const { cache, changed } = await seeded();
      mockCalls.length = 0;
      await cache.write(changed, [operation(1), operation(2)], {});
      const prepares = mockCalls.filter((call) => call === 'prepare').length;
      expect(prepares).toBeLessThanOrEqual(1);
      mockCalls.length = 0;
      const next = {
        ...changed,
        sessions: [
          { ...(changed.sessions[0] as WorkoutSession), revision: 50 },
          ...changed.sessions.slice(1),
        ],
      };
      await cache.write(next, [operation(1), operation(2), operation(3)], {});
      expect(mockCalls).not.toContain('prepare');
    });

    it('a statement that fails writes none of its rows, and nothing is left half done', async () => {
      const { cache, data, changed } = await seeded();
      mockFailRowWrite = 2;
      await expect(cache.write(changed, [operation(1), operation(2)], {})).rejects.toThrow(
        'disk full',
      );
      const back = await cache.read();
      expect(back?.data.sessions).toEqual(data.sessions);
      expect(back?.operations).toHaveLength(1);
      await cache.write(changed, [operation(1), operation(2)], {});
      expect((await cache.read())?.operations).toHaveLength(2);
    });

    it('a write that also removes rows runs as one transaction, and a failure undoes the removals too', async () => {
      const { cache, data, changed } = await seeded();
      const call = () =>
        cache.write({ ...changed, meals: data.meals.slice(1) }, [operation(1), operation(2)], {});
      mockCalls.length = 0;
      mockFailRowWrite = 1;
      await expect(call()).rejects.toThrow('disk full');
      expect(mockCalls.filter((c) => c.startsWith('exec BEGIN')).length).toBe(1);
      expect(mockCalls.some((c) => c.startsWith('exec ROLLBACK'))).toBe(true);
      expect((await cache.read())?.data.meals).toHaveLength(data.meals.length);
      await call();
      expect((await cache.read())?.data.meals).toHaveLength(data.meals.length - 1);
    });

    it("splits a large write into statements that stay under SQLite's variable limit, inside one transaction", async () => {
      const cache = await openCache(owner);
      mockCalls.length = 0;
      await cache.write(seedMemberData(owner, REALISTIC_HISTORY), [], {});
      expect(mockCalls.filter((c) => c.startsWith('exec BEGIN'))).toHaveLength(1);
      expect(mockCalls.filter((c) => c.startsWith('exec COMMIT'))).toHaveLength(1);
      const back = await cache.read();
      expect(back?.data.sessions).toHaveLength(REALISTIC_HISTORY.completedSessions);
    });

    it('finalizes its prepared statements when the cache closes', async () => {
      const { cache, changed } = await seeded();
      await cache.write(changed, [operation(1), operation(2)], {});
      expect(mockOpenStatements).toBeGreaterThan(0);
      await cache.close();
      expect(mockOpenStatements).toBe(0);
      const finalized = mockCalls.filter((call) => call === 'finalize').length;
      await cache.close();
      expect(mockCalls.filter((call) => call === 'finalize')).toHaveLength(finalized);
    });

    it('asks for full synchronous commits on the write-ahead log, so the acknowledgement follows the sync', async () => {
      await openCache(owner);
      const init = mockCalls.find((c) => c.includes('journal_mode'));
      expect(init).toMatch(/journal_mode = WAL/);
      expect(init).toMatch(/synchronous = FULL/);
    });

    const bump = (data: MemberData, count: number, by = 1): MemberData => ({
      ...data,
      sessions: data.sessions.map((session, at) =>
        at < count ? { ...session, revision: session.revision + by } : session,
      ),
    });
    const bigWorld = () => seedMemberData(owner, { ...history, completedSessions: 12 });

    it('writes up to four changed rows as one statement and five as one transaction', async () => {
      const cache = await openCache(owner);
      const data = bigWorld();
      await cache.write(data, [operation(1)], {});
      mockCalls.length = 0;
      await cache.write(bump(data, 4), [operation(1)], {});
      expect(mockCalls.filter((call) => call === 'prepare')).toHaveLength(1);
      expect(mockCalls.some((call) => call.startsWith('exec BEGIN'))).toBe(false);
      mockCalls.length = 0;
      await cache.write(bump(data, 5, 5), [operation(1)], {});
      expect(mockCalls[0]).toMatch(/^exec BEGIN/);
      expect(mockCalls.at(-1)).toMatch(/^exec COMMIT/);
      expect(mockCalls).not.toContain('prepare');
      mockCalls.length = 0;
      await cache.write(bump(data, 5, 5), [operation(1)], {});
      expect(mockCalls).toEqual([]);
    });

    it('keeps every statement within 100 rows: 250 rows are 100, 100 and 50', async () => {
      const cache = await openCache(owner);
      const data = seedMemberData(owner, {
        ...history,
        foods: 250,
        completedSessions: 1,
        meals: 1,
      });
      mockStatementSizes.insert.length = 0;
      await cache.write(data, [], {});
      const foods = data.foods.length;
      expect(Math.max(...mockStatementSizes.insert)).toBeLessThanOrEqual(100);
      expect(mockStatementSizes.insert.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(foods);
      mockStatementSizes.remove.length = 0;
      await cache.write({ ...data, foods: [] }, [], {});
      expect(mockStatementSizes.remove).toEqual([100, 100, 50]);
      expect((await cache.read())?.data.foods).toEqual([]);
    });

    it('a prepare that fails is not kept: the next commit prepares again and goes through', async () => {
      const cache = await openCache(owner);
      const data = bigWorld();
      await cache.write(data, [operation(1)], {});
      mockFailPrepare = true;
      // Three rows: a statement size that was not prepared when the cache opened.
      await expect(cache.write(bump(data, 2), [operation(1), operation(2)], {})).rejects.toThrow(
        'prepare failed',
      );
      expect((await cache.read())?.operations).toHaveLength(1);
      mockCalls.length = 0;
      await cache.write(bump(data, 2), [operation(1), operation(2)], {});
      expect(mockCalls).toContain('prepare');
      expect((await cache.read())?.operations).toHaveLength(2);
    });

    it('opens even when warming the statements fails, and the first commit prepares its own', async () => {
      mockFailPrepare = true;
      const cache = await openCache(owner);
      await cache.write(world(), [operation(1)], {});
      await cache.write(bump(world(), 1), [operation(1)], {});
      expect((await cache.read())?.operations).toHaveLength(1);
    });

    it('prepares the two warm statements when the cache opens, so the first commit does not', async () => {
      await openCache(owner);
      expect(mockCalls.filter((call) => call === 'prepare')).toHaveLength(2);
    });

    it('when the rollback itself fails, the error of the write is the one that surfaces', async () => {
      const cache = await openCache(owner);
      const data = bigWorld();
      await cache.write(data, [operation(1)], {});
      mockFailRowWrite = 1;
      mockFailRollback = true;
      await expect(cache.write(bump(data, 6), [operation(1)], {})).rejects.toThrow('disk full');
    });

    it('after a failed write the next one compares with what is on disk, not with what it hoped to write', async () => {
      const cache = await openCache(owner);
      const data = bigWorld();
      await cache.write(data, [operation(1)], {});
      mockFailRowWrite = 1;
      await expect(cache.write(bump(data, 6), [operation(1)], {})).rejects.toThrow('disk full');
      mockWrites.length = 0;
      await cache.write(data, [operation(1)], {});
      expect(mockWrites).toEqual([]);
    });

    it('a write whose answer was lost may have landed: the next write removes what it left behind', async () => {
      const cache = await openCache(owner);
      const data = bigWorld();
      await cache.write(data, [operation(1)], {});
      const extra = {
        ...(data.meals[0] as MemberData['meals'][number]),
        id: data.meals[0]?.id.replace(/.$/, 'f') ?? '',
      };
      mockFailAfterApply = true;
      await expect(
        cache.write({ ...data, meals: [...data.meals, extra] }, [operation(1)], {}),
      ).rejects.toThrow('lost the answer');
      await cache.write(data, [operation(1)], {});
      expect((await cache.read())?.data.meals).toHaveLength(data.meals.length);
    });

    describe('a transaction that cannot be closed (MB-3.fast verifier finding)', () => {
      const bump = (data: MemberData, count: number): MemberData => ({
        ...data,
        sessions: data.sessions.map((session, at) =>
          at < count ? { ...session, revision: session.revision + 1 } : session,
        ),
      });
      const open = async () => {
        const cache = await openCache(owner);
        const data = seedMemberData(owner, { ...history, completedSessions: 12 });
        await cache.write(data, [operation(1)], {});
        return { cache, data };
      };

      it('when COMMIT and then ROLLBACK both fail, the writer refuses every later write instead of running it inside the open transaction', async () => {
        const { cache, data } = await open();
        mockFailCommit = true;
        mockFailRollback = true;
        await expect(cache.write(bump(data, 6), [operation(1)], {})).rejects.toThrow(
          'commit failed',
        );
        // One changed row is a lone statement: inside an open transaction it would "succeed" without being committed.
        // (The fake keeps the failed transaction's rows, so the disk now holds the six bumped sessions.)
        await expect(cache.write(bump(data, 6), [operation(1), operation(2)], {})).rejects.toThrow(
          /uncertain state/i,
        );
        // A write with removals and a clear take the transaction path.
        await expect(cache.write(data, [operation(1)], {})).rejects.toThrow(/uncertain state/i);
        await expect(cache.clear()).rejects.toThrow(/uncertain state/i);
        // Reading changes nothing, so it still works.
        await expect(cache.read()).resolves.not.toBeNull();
      });

      it('the refusal ends when the cache is opened again', async () => {
        const { cache, data } = await open();
        mockFailCommit = true;
        mockFailRollback = true;
        await expect(cache.write(bump(data, 6), [operation(1)], {})).rejects.toThrow();
        const again = await openCache(owner);
        mockFailRollback = false;
        await again.write(bump(data, 6), [operation(1), operation(2)], {});
        expect((await again.read())?.operations).toHaveLength(2);
      });

      it('when ROLLBACK works the writer is not refused: the next write goes through', async () => {
        const { cache, data } = await open();
        mockFailCommit = true;
        await expect(cache.write(bump(data, 6), [operation(1)], {})).rejects.toThrow(
          'commit failed',
        );
        await cache.write(bump(data, 1), [operation(1), operation(2)], {});
        expect((await cache.read())?.operations).toHaveLength(2);
      });
    });
  });
});

/**
 * D17 follow-up (QA-3): when the server refuses the account, the sets not yet synced are parked, never wiped. They stay in
 * the account's own encrypted file, in a table `read()` never looks at, until the same account is admitted again.
 */
describe('parked operations (a refused account keeps its unsent work)', () => {
  const other = '00000000-0000-4000-8000-0000000000bb';
  const op = (account: string, n: number) =>
    ({
      id: `00000000-0000-4000-8000-${String(700 + n).padStart(12, '0')}`,
      ownerId: account,
      entityId: '00000000-0000-4000-8000-000000000001',
      kind: 'set.commit',
      baseRevision: n,
      payload: { n },
      dependencies: [],
      attempts: 0,
      status: 'pending',
      error: null,
      createdAt: '2026-12-06T10:00:00.000Z',
    }) as unknown as Operation;
  const filled = async (account = owner) => {
    const cache = await openCache(account);
    const data = seedMemberData(account, {
      exercises: 3,
      foods: 2,
      completedSessions: 2,
      setsPerSession: 3,
      meals: 2,
      bodyEntries: 2,
    });
    await cache.write(data, [op(account, 1), op(account, 2)], { __profile: { id: account } });
    return cache;
  };

  it('park clears the member data and hides the unsent operations from read()', async () => {
    const cache = await filled();
    await expect(cache.park()).resolves.toBe(2);
    await expect(cache.read()).resolves.toBeNull();
  });

  it('restoreParked returns the operations, in order, to the outbox; the member data stays cleared', async () => {
    const cache = await filled();
    await cache.park();
    await expect(cache.restoreParked()).resolves.toBe(2);
    const back = await cache.read();
    expect(back?.operations.map((o) => o.id)).toEqual([op(owner, 1).id, op(owner, 2).id]);
    expect(back?.operations[0]).toEqual(op(owner, 1));
    expect(back?.data.sessions).toEqual([]);
    expect(back?.drafts).toEqual({});
  });

  it('survives a relaunch: a new connection to the same file still holds the parked operations', async () => {
    const cache = await filled();
    await cache.park();
    await cache.close();
    const again = await openCache(owner);
    await expect(again.read()).resolves.toBeNull();
    await expect(again.restoreParked()).resolves.toBe(2);
  });

  it('restoring twice returns the operations once (a second restore finds nothing)', async () => {
    const cache = await filled();
    await cache.park();
    await cache.restoreParked();
    await expect(cache.restoreParked()).resolves.toBe(0);
    expect((await cache.read())?.operations).toHaveLength(2);
  });

  it('parking again after a restore does not duplicate an operation that is already in the outbox', async () => {
    const cache = await filled();
    await cache.park();
    await cache.restoreParked();
    await cache.park();
    await cache.restoreParked();
    expect((await cache.read())?.operations).toHaveLength(2);
  });

  it('clear() is the erasure: it removes the parked operations too', async () => {
    const cache = await filled();
    await cache.park();
    await cache.clear();
    await expect(cache.restoreParked()).resolves.toBe(0);
    await expect(cache.read()).resolves.toBeNull();
  });

  it('a failed park changes nothing: the member data and the outbox are still there', async () => {
    const cache = await filled();
    mockFailCommit = true;
    await expect(cache.park()).rejects.toThrow('commit failed');
    expect((await cache.read())?.operations).toHaveLength(2);
    await expect(cache.restoreParked()).resolves.toBe(0);
  });

  it("another account's file never holds or returns the first account's parked operations", async () => {
    const first = await filled();
    await first.park();
    const second = await openCache(other);
    await expect(second.restoreParked()).resolves.toBe(0);
    await expect(second.read()).resolves.toBeNull();
    expect(mockFiles.get(`fitlog_${other}.db`)?.parked?.size ?? 0).toBe(0);
    expect(mockFiles.get(dbName)?.parked?.size).toBe(2);
  });

  it('parking an empty outbox parks nothing and still clears the member data', async () => {
    const cache = await openCache(owner);
    await cache.write(emptyMemberData(), [], { __profile: { id: owner } });
    await expect(cache.park()).resolves.toBe(0);
    await expect(cache.read()).resolves.toBeNull();
  });
});

/**
 * AP-6: a staff member's payments and visit marks, and a member's own check-ins, wait in two drafts. They are unsent work like
 * a set, so a refusal parks them with the operations (D17, PRD 20.1.1) instead of clearing them with the rest of the drafts.
 */
describe('parked gym work (a refused account keeps what it had not sent)', () => {
  const other = '00000000-0000-4000-8000-0000000000bb';
  const gym = '00000000-0000-4000-8000-00000000a001';
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
  const command = (n: number, status: string) => ({
    id: uuid(n),
    gymId: gym,
    ownerId: owner,
    kind: n % 2 ? 'payment.record' : 'visit.record',
    payload: { amountPaise: n },
    createdAt: '2026-12-23T10:00:00.000Z',
    status,
    result: null,
    error: null,
  });
  const checkin = (n: number, status: string) => ({
    id: uuid(n),
    visitId: uuid(n + 50),
    gymId: gym,
    ownerId: owner,
    occurredAt: '2026-12-23T10:00:00.000Z',
    locationBand: 'unknown',
    createdAt: '2026-12-23T10:00:00.000Z',
    status,
    result: null,
  });
  const commands = [
    command(1, 'pending'),
    command(2, 'rejected'),
    command(3, 'conflict'),
    command(4, 'confirmed'),
  ];
  const checkins = [checkin(11, 'pending'), checkin(12, 'needs_attention'), checkin(13, 'synced')];
  const drafts = {
    __profile: { id: owner },
    'gym-outbox:v1': commands,
    'gym-checkin:v1': checkins,
    [`gym-roster:v1:${gym}`]: { rows: ['other people'] },
    'food:typed': { name: 'typed' },
  };
  const waiting = {
    'gym-outbox:v1': commands.slice(0, 3),
    'gym-checkin:v1': checkins.slice(0, 2),
  };
  const filled = async () => {
    const cache = await openCache(owner);
    await cache.write(emptyMemberData(), [], drafts);
    return cache;
  };
  const restored = async (cache: Awaited<ReturnType<typeof openCache>>) =>
    (await cache.read())?.drafts;

  it('park hides the queued work and restoreParked brings back what was not sent, and nothing else', async () => {
    const cache = await filled();
    await expect(cache.park()).resolves.toBe(5);
    await expect(cache.read()).resolves.toBeNull();
    await expect(cache.restoreParked()).resolves.toBe(5);
    expect(await restored(cache)).toEqual(waiting);
    await expect(cache.restoreParked()).resolves.toBe(0);
  });

  it('survives a relaunch, and a second refusal before the account is back', async () => {
    const cache = await filled();
    await cache.park();
    await cache.park();
    await cache.close();
    const again = await openCache(owner);
    await again.restoreParked();
    expect(await restored(again)).toEqual(waiting);
  });

  it('a later refusal adds what is newly queued to what is parked, each entry once and as it is now', async () => {
    const cache = await filled();
    await cache.park();
    const later = { ...commands[0]!, status: 'rejected', error: 'refused' };
    await cache.write(emptyMemberData(), [], { 'gym-outbox:v1': [later, command(5, 'pending')] });
    await cache.park();
    await cache.restoreParked();
    expect((await restored(cache))?.['gym-outbox:v1']).toEqual([
      commands[1],
      commands[2],
      later,
      command(5, 'pending'),
    ]);
  });

  it('restoring joins a queue that is already there, each entry once', async () => {
    const cache = await filled();
    await cache.park();
    await cache.write(emptyMemberData(), [], {
      'gym-outbox:v1': [commands[0], command(5, 'pending')],
    });
    await cache.restoreParked();
    expect((await restored(cache))?.['gym-outbox:v1']).toEqual([
      commands[1],
      commands[2],
      commands[0],
      command(5, 'pending'),
    ]);
  });

  it('clear() is the erasure: it removes the parked gym work too', async () => {
    const cache = await filled();
    await cache.park();
    await cache.clear();
    await expect(cache.restoreParked()).resolves.toBe(0);
    await expect(cache.read()).resolves.toBeNull();
    expect(mockFiles.get(dbName)?.parked?.size ?? 0).toBe(0);
  });

  it("another account's file never holds or returns the first account's queued work", async () => {
    await (await filled()).park();
    const second = await openCache(other);
    await expect(second.restoreParked()).resolves.toBe(0);
    await expect(second.read()).resolves.toBeNull();
  });

  it('a park or a restore that fails to commit changes nothing', async () => {
    const cache = await filled();
    mockFailCommit = true;
    await expect(cache.park()).rejects.toThrow('commit failed');
    expect((await restored(cache))?.['gym-outbox:v1']).toEqual(commands);
    await cache.park();
    mockFailCommit = true;
    await expect(cache.restoreParked()).rejects.toThrow('commit failed');
    await expect(cache.read()).resolves.toBeNull();
    await cache.restoreParked();
    expect(await restored(cache)).toEqual(waiting);
  });

  it('once the same account is admitted again, the queued payment, visit mark and check-in are sent', async () => {
    const cache = await filled();
    const visit = command(6, 'pending');
    await cache.write(emptyMemberData(), [], { ...drafts, 'gym-outbox:v1': [...commands, visit] });
    await cache.park();
    jest.mocked(gymCommand).mockResolvedValue({ receipt: 'TEST/1' });
    jest.mocked(gymCheckin).mockRejectedValue(new Error('offline'));
    const profile = { id: owner, timezone: 'Asia/Kolkata' };
    const opened = await openMemberStore(
      owner,
      await openCache(owner),
      {
        loadProfile: async () => profile as never,
        currentUserId: async () => owner,
        load: async () => emptyMemberData(),
        send: async () => ({}),
        uuid: () => uuid(99),
      },
      () => true,
    );
    if (opened?.kind !== 'ready') throw new Error('not opened');
    await syncGymOutbox(opened.store);
    await syncCheckins(opened.store);
    // The pending payment and visit mark; the rejected and conflicting ones wait for a person, as before the refusal.
    expect(jest.mocked(gymCommand).mock.calls.map((call) => [call[1], call[3], call[4]])).toEqual([
      ['payment.record', uuid(1), owner],
      ['visit.record', uuid(6), owner],
    ]);
    expect(
      jest.mocked(gymCheckin).mock.calls.map((call) => (call[0] as { id: string }).id),
    ).toEqual([uuid(11)]);
    await opened.store.close();
  });
});
