import { openCache } from '../cache.native';
import { emptyMemberData } from '../types';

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
interface FakeFile {
  key: string | null;
  rows: Map<number, string>;
}
const mockFiles = new Map<string, FakeFile>();
const mockSecure = new Map<string, string>();
const mockDeleted: string[] = [];
let mockConnections = 0;
let mockCloseFails = false;

function mockConnection(name: string) {
  mockConnections += 1;
  let key: string | null = null;
  const file = () => {
    const existing = mockFiles.get(name);
    if (existing) return existing;
    const created: FakeFile = { key, rows: new Map() };
    mockFiles.set(name, created);
    return created;
  };
  const readable = () => {
    const f = file();
    if (f.key !== key) throw new Error(NOT_A_DATABASE);
    return f;
  };
  const db = {
    async execAsync(sql: string) {
      const match = /^PRAGMA key = "x'([0-9a-f]+)'";$/.exec(sql);
      if (match) {
        key = match[1] ?? null;
        return;
      }
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return;
      readable();
    },
    async getFirstAsync(sql: string) {
      if (sql === 'PRAGMA cipher_version') return { cipher_version: '4.6.1 community' };
      const f = readable();
      if (sql.startsWith('SELECT value FROM member_cache')) {
        const value = f.rows.get(1);
        return value === undefined ? null : { value };
      }
      if (sql.startsWith('SELECT count(*)')) return { n: 0 };
      throw new Error(`unexpected query ${sql}`);
    },
    async runAsync(sql: string, ...params: unknown[]) {
      const f = readable();
      if (sql.startsWith('INSERT INTO member_cache')) f.rows.set(1, params[0] as string);
      else if (sql.startsWith('DELETE FROM member_cache')) f.rows.delete(1);
      else throw new Error(`unexpected statement ${sql}`);
      return { changes: 1, lastInsertRowId: 1 };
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
    mockFiles.set(dbName, { key: 'ab'.repeat(32), rows: new Map([[1, '{"pending":true}']]) });
    const secure = jest.requireMock<{ getItemAsync: jest.Mock }>('expo-secure-store');
    secure.getItemAsync.mockImplementationOnce(async () => {
      throw new Error('User interaction is not allowed');
    });
    await expect(openCache(owner)).rejects.toThrow('User interaction is not allowed');
    expect(mockDeleted).toEqual([]);
    expect(mockFiles.get(dbName)?.rows.get(1)).toBe('{"pending":true}');
    await expect((await openCache(owner)).read()).resolves.toEqual({ pending: true });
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
