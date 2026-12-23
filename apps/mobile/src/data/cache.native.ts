import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { LocalCache } from './types';
import {
  DRAFT_KIND,
  OPERATION_KIND,
  fromRows,
  toRows,
  type Persisted,
  type Row,
} from './cache-rows';
import { QUEUE_KEYS, joinQueue, unsentEntries } from './queued-work';
import { createRowIndex, type RowIndex } from './row-index';
import { createRowWriter } from './row-writer';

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
    'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS member_cache (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS member_rows (kind TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY (kind, id)); CREATE TABLE IF NOT EXISTS member_parked (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, value TEXT NOT NULL);',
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

const READ_ROWS = 'SELECT kind,id,seq,value FROM member_rows';
/** Work a refused account had not sent (D17). A table of its own, so no read and no row plan ever sees it. */
const READ_PARKED = 'SELECT id,seq,value FROM member_parked';
type Parked = Omit<Row, 'kind'>;
/** A parked row is one operation, under its id, or one whole gym queue, under this and its draft key. */
const QUEUE = 'queue/';

/** The gym queues that still hold unsent entries, joined to what an earlier refusal parked. */
function queuesToPark(rows: readonly Row[], parked: readonly Parked[]): Parked[] {
  return QUEUE_KEYS.flatMap((key) => {
    const draft = rows.find((row) => row.kind === DRAFT_KIND && row.id === key);
    const waiting = draft ? unsentEntries(key, JSON.parse(draft.value)) : [];
    if (waiting.length === 0) return [];
    const earlier = parked.find((row) => row.id === QUEUE + key);
    const value = joinQueue(earlier ? JSON.parse(earlier.value) : [], waiting);
    return [{ id: QUEUE + key, seq: 0, value: JSON.stringify(value) }];
  });
}

/** The draft rows that put the parked queues back, joined to whatever is queued by now. */
function queuesToRestore(parked: readonly Parked[], rows: readonly Row[]): Row[] {
  return parked
    .filter((row) => row.id.startsWith(QUEUE))
    .map((row) => {
      const id = row.id.slice(QUEUE.length);
      const here = rows.find((r) => r.kind === DRAFT_KIND && r.id === id);
      const value = joinQueue(JSON.parse(row.value), here ? JSON.parse(here.value) : []);
      return { kind: DRAFT_KIND, id, seq: here?.seq ?? 0, value: JSON.stringify(value) };
    });
}

/**
 * The cache as rows on the one keyed connection. A write sends only the rows that changed (the row index finds them without
 * walking the whole member) and the row writer sends them in one statement where it can, or one transaction. Both run on this
 * connection, because `withExclusiveTransactionAsync` would open the unkeyed one. A cache written by an earlier version, one
 * JSON value, is split into rows on the first open, in one transaction with the removal of that value.
 */
async function rowCache(db: SQLite.SQLiteDatabase): Promise<LocalCache> {
  const writer = createRowWriter(db);
  let index: RowIndex | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };
  const loadIndex = async () => (index ??= createRowIndex(await db.getAllAsync<Row>(READ_ROWS)));
  async function migrateLegacy() {
    const legacy = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM member_cache WHERE id=1',
    );
    if (!legacy) return;
    const existing = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM member_rows');
    const next = existing?.n ? [] : toRows(JSON.parse(legacy.value) as Persisted);
    await writer.transaction(async () => {
      await writer.upsertRows(next);
      await db.runAsync('DELETE FROM member_cache');
    });
  }
  await migrateLegacy();
  // Only an optimisation: a statement that cannot be prepared now is prepared, and its error reported, by the write that needs it.
  await writer.warm().catch(() => undefined);
  return {
    async read() {
      const rows = await db.getAllAsync<Row>(READ_ROWS);
      index ??= createRowIndex(rows);
      return fromRows(rows);
    },
    write: (data, operations, drafts) =>
      exclusive(async () => {
        const plan = (await loadIndex()).plan({ data, operations, drafts });
        try {
          await writer.commit(plan.upserts, plan.deletes);
        } catch (error) {
          // Unknown how far the write got: the next write reads the rows back and compares against what is really there.
          index = undefined;
          throw error;
        }
        index = plan.index;
      }),
    close: () =>
      exclusive(async () => {
        await writer.close();
        await db.closeAsync();
      }),
    clear: () =>
      exclusive(async () => {
        await writer.transaction(async () => {
          await db.runAsync('DELETE FROM member_rows');
          await db.runAsync('DELETE FROM member_cache');
          await db.runAsync('DELETE FROM member_parked');
        });
        index = createRowIndex([]);
      }),
    park: () =>
      exclusive(async () => {
        const rows = await db.getAllAsync<Row>(READ_ROWS);
        const operations = rows.filter((row) => row.kind === OPERATION_KIND);
        const queues = queuesToPark(rows, await db.getAllAsync<Parked>(READ_PARKED));
        // One transaction: the work is in the parked table before the rows it came from are gone, or nothing moved.
        await writer.transaction(async () => {
          for (const row of [...operations, ...queues])
            await db.runAsync(
              'INSERT OR REPLACE INTO member_parked(id,seq,value) VALUES (?,?,?)',
              row.id,
              row.seq,
              row.value,
            );
          await db.runAsync('DELETE FROM member_rows');
          await db.runAsync('DELETE FROM member_cache');
        });
        index = createRowIndex([]);
        return (
          operations.length +
          queues.reduce((n, row) => n + (JSON.parse(row.value) as unknown[]).length, 0)
        );
      }),
    restoreParked: () =>
      exclusive(async () => {
        const parked = await db.getAllAsync<Parked>(READ_PARKED);
        if (parked.length === 0) return 0;
        const operations: Row[] = parked
          .filter((row) => !row.id.startsWith(QUEUE))
          .sort((a, b) => a.seq - b.seq)
          .map((row) => ({ kind: OPERATION_KIND, id: row.id, seq: row.seq, value: row.value }));
        const queues = queuesToRestore(parked, await db.getAllAsync<Row>(READ_ROWS));
        // The upsert is keyed by operation id and by draft key, so nothing already there is doubled.
        await writer.transaction(async () => {
          await writer.upsertRows([...operations, ...queues]);
          await db.runAsync('DELETE FROM member_parked');
        });
        // The next write compares against what is really on disk.
        index = undefined;
        return parked.reduce(
          (n, row) =>
            n + (row.id.startsWith(QUEUE) ? (JSON.parse(row.value) as unknown[]).length : 1),
          0,
        );
      }),
  };
}
