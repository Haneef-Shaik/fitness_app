import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { LocalCache } from './types';
import { changesBetween, fromRows, keyOf, toRows, type Persisted, type Row } from './cache-rows';

/** SQLCipher's answer when a file is read without its key (SQLITE_NOTADB). */
const unreadable = /file is not a database|SQLITE_NOTADB/i;

/**
 * Opens the per-member SQLCipher file on one connection and applies the key before anything reads it.
 *
 * Every statement must run on this one keyed connection. expo-sqlite's `withExclusiveTransactionAsync`
 * opens a second native connection that never receives `PRAGMA key`, so on a release build its first
 * statement failed with "file is not a database" and no member got past sign-in (DS-1, 2 Dec 2026).
 */
async function openKeyed(name: string, key: string) {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync(`PRAGMA key = "x'${key}'";`);
  const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) {
    await db.closeAsync();
    throw new Error('Secure local storage requires a FitLog development build.');
  }
  try {
    await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM sqlite_master');
  } catch (error) {
    // Closing must not hide the original error, which decides whether the file can be recovered.
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
  return db;
}

/** One open at a time per member, so two first-launch opens cannot create two keys for one file. */
const opening = new Map<string, Promise<unknown>>();

export async function openCache(ownerId: string): Promise<LocalCache> {
  if (!/^[a-f0-9-]{36}$/i.test(ownerId)) throw new Error('Invalid account');
  const previous = opening.get(ownerId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(() => openSerially(ownerId));
  opening.set(ownerId, current);
  try {
    return await current;
  } finally {
    if (opening.get(ownerId) === current) opening.delete(ownerId);
  }
}

async function openSerially(ownerId: string): Promise<LocalCache> {
  const name = `fitlog_${ownerId}.db`;
  const keyName = `fitlog.database.${ownerId}`;
  const stored = await SecureStore.getItemAsync(keyName);
  const newKey = !stored;
  const key =
    stored ?? [...Crypto.getRandomBytes(32)].map((b) => b.toString(16).padStart(2, '0')).join('');
  let db: SQLite.SQLiteDatabase;
  try {
    db = await openKeyed(name, key);
  } catch (error) {
    // A file we cannot read with a key we have just created belongs to a key that no longer exists (an earlier
    // install, or a restored backup without its keystore entry): nothing in it can ever be decrypted, so it is
    // replaced. With a stored key the file is never deleted, because unsynced work may still be in it.
    if (!newKey || !(error instanceof Error) || !unreadable.test(error.message)) throw error;
    await SQLite.deleteDatabaseAsync(name);
    db = await openKeyed(name, key);
  }
  await db.execAsync(
    'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS member_cache (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS member_rows (kind TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY (kind, id));',
  );
  // The new key is saved only once the file opens with it. If anything before this fails, the next launch
  // still sees no key and may recover again; the file then holds no member data, because nothing has been
  // written to it yet.
  if (newKey) {
    try {
      await SecureStore.setItemAsync(keyName, key, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    } catch (error) {
      await db.closeAsync().catch(() => undefined);
      throw error;
    }
  }
  try {
    return await rowCache(db);
  } catch (error) {
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
}

const UPSERT =
  'INSERT INTO member_rows(kind,id,seq,value) VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET seq=excluded.seq,value=excluded.value';

/**
 * The cache as rows on the one keyed connection. A write sends only the rows that changed, inside one transaction
 * (BEGIN and COMMIT run on this connection; `withExclusiveTransactionAsync` would open the unkeyed one). A cache written
 * by an earlier version, one JSON value, is split into rows on the first open, in one transaction with the removal of that value.
 */
async function rowCache(db: SQLite.SQLiteDatabase): Promise<LocalCache> {
  let written: Map<string, Row> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };
  const transaction = async (task: () => Promise<void>) => {
    await db.execAsync('BEGIN');
    try {
      await task();
      await db.execAsync('COMMIT');
    } catch (error) {
      await db.execAsync('ROLLBACK').catch(() => undefined);
      throw error;
    }
  };
  const load = async () => {
    if (written) return written;
    const rows = await db.getAllAsync<Row>('SELECT kind,id,seq,value FROM member_rows');
    written = new Map(rows.map((row) => [keyOf(row), row]));
    return written;
  };
  async function apply(next: Row[]) {
    const before = await load();
    const { upserts, deletes } = changesBetween(before, next);
    if (upserts.length === 0 && deletes.length === 0) return;
    await transaction(async () => {
      for (const row of upserts) await db.runAsync(UPSERT, row.kind, row.id, row.seq, row.value);
      for (const row of deletes)
        await db.runAsync('DELETE FROM member_rows WHERE kind=? AND id=?', row.kind, row.id);
    });
    written = new Map(next.map((row) => [keyOf(row), row]));
  }
  async function migrateLegacy() {
    const legacy = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM member_cache WHERE id=1',
    );
    if (!legacy) return;
    const existing = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM member_rows');
    const next = existing?.n ? [] : toRows(JSON.parse(legacy.value) as Persisted);
    const before = await load();
    await transaction(async () => {
      for (const row of next) await db.runAsync(UPSERT, row.kind, row.id, row.seq, row.value);
      await db.runAsync('DELETE FROM member_cache');
    });
    for (const row of next) before.set(keyOf(row), row);
  }
  await migrateLegacy();
  return {
    async read() {
      const rows = await db.getAllAsync<Row>('SELECT kind,id,seq,value FROM member_rows');
      written ??= new Map(rows.map((row) => [keyOf(row), row]));
      return fromRows(rows);
    },
    write: (data, operations, drafts) =>
      exclusive(async () => {
        await apply(toRows({ data, operations, drafts }));
      }),
    close: () => exclusive(() => db.closeAsync()),
    clear: () =>
      exclusive(async () => {
        await transaction(async () => {
          await db.runAsync('DELETE FROM member_rows');
          await db.runAsync('DELETE FROM member_cache');
        });
        written = new Map();
      }),
  };
}
