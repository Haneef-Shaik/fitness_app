import type * as SQLite from 'expo-sqlite';
import type { Row, RowKey } from './cache-rows';

/**
 * The statements that put rows into the member cache, on the one keyed connection (MB-3.fast).
 *
 * expo-sqlite's `runAsync` is three native round trips (prepare, execute, finalize), and a transaction adds a BEGIN and a
 * COMMIT: on the reference phone a set commit of two rows cost 8 of them, about 25 ms before the sync itself. A statement
 * with no transaction around it is atomic and durable on its own, so a handful of rows is one multi-row upsert run through
 * a statement prepared once per row count: one round trip, and it returns only after the write-ahead log was synced, which
 * is what the durable acknowledgement needs. Anything larger (a first write, removals) keeps the transaction.
 *
 * Every row goes through bound parameters. Statement text is built from row counts only, never from row content.
 */
const COLUMNS = 'INSERT INTO member_rows(kind,id,seq,value) VALUES ';
const CONFLICT = ' ON CONFLICT(kind,id) DO UPDATE SET seq=excluded.seq,value=excluded.value';
/** Most rows one statement takes: 4 variables each stays far under SQLite's limit of 999 on the oldest builds. */
const CHUNK = 100;
/** Row counts whose statement is prepared once and kept. Larger ones are rare (a first write, a migration). */
const KEPT_UP_TO = 4;
/** Prepared when the cache opens, so the first commit of a workout (a session and an operation) is not the one that pays. */
const WARM = [1, 2];

const upsertSql = (rows: number) =>
  `${COLUMNS}${Array(rows).fill('(?,?,?,?)').join(',')}${CONFLICT}`;
const deleteSql = (rows: number) =>
  `DELETE FROM member_rows WHERE (kind,id) IN (VALUES ${Array(rows).fill('(?,?)').join(',')})`;
const chunks = <T>(items: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let at = 0; at < items.length; at += CHUNK) out.push(items.slice(at, at + CHUNK));
  return out;
};
const upsertParams = (rows: readonly Row[]) =>
  rows.flatMap((row) => [row.kind, row.id, row.seq, row.value]);

export function createRowWriter(db: SQLite.SQLiteDatabase) {
  const kept = new Map<number, Promise<SQLite.SQLiteStatement>>();
  const statementFor = (rows: number) => {
    let statement = kept.get(rows);
    if (!statement) {
      statement = db.prepareAsync(upsertSql(rows));
      kept.set(rows, statement);
      // A statement that could not be prepared is not kept, so the next write tries again.
      statement.catch(() => kept.delete(rows));
    }
    return statement;
  };
  async function upsertChunk(rows: readonly Row[]) {
    const params = upsertParams(rows);
    if (rows.length <= KEPT_UP_TO) await (await statementFor(rows.length)).executeAsync(...params);
    else await db.runAsync(upsertSql(rows.length), ...params);
  }
  /**
   * Set when a transaction could not be closed (its ROLLBACK failed too): the connection may still be inside it. A later
   * single statement would then run inside that open transaction and report success without ever being committed, so every
   * write is refused until the cache is opened again (a new connection, a new writer). Reads are not affected.
   */
  let unusable: Error | undefined;
  const assertUsable = () => {
    if (unusable)
      throw new Error('Local storage is in an uncertain state; restart the app to keep writing', {
        cause: unusable,
      });
  };
  /** Inside one transaction on this connection (`withExclusiveTransactionAsync` would open the unkeyed one). */
  async function transaction(task: () => Promise<void>) {
    assertUsable();
    await db.execAsync('BEGIN');
    try {
      await task();
      await db.execAsync('COMMIT');
    } catch (error) {
      // The write's own error is the one reported. If the rollback fails too, nothing more can be said about the connection.
      await db.execAsync('ROLLBACK').catch(() => {
        unusable = error instanceof Error ? error : new Error(String(error));
      });
      throw error;
    }
  }
  const upsertRows = async (rows: readonly Row[]) => {
    for (const chunk of chunks(rows)) await upsertChunk(chunk);
  };
  const deleteRows = async (keys: readonly RowKey[]) => {
    for (const chunk of chunks(keys))
      await db.runAsync(deleteSql(chunk.length), ...chunk.flatMap((key) => [key.kind, key.id]));
  };
  return {
    transaction,
    upsertRows,
    /** The rows of one write, all or none, and durable when this resolves. */
    async commit(upserts: readonly Row[], deletes: readonly RowKey[]) {
      assertUsable();
      if (upserts.length === 0 && deletes.length === 0) return;
      if (deletes.length === 0 && upserts.length <= KEPT_UP_TO) return upsertChunk(upserts);
      await transaction(async () => {
        await upsertRows(upserts);
        await deleteRows(deletes);
      });
    },
    warm: async () => {
      for (const rows of WARM) await statementFor(rows);
    },
    /** Finalizes the kept statements. Closing the database finalizes any that this misses, so a failure here is not fatal. */
    async close() {
      const statements = [...kept.values()];
      kept.clear();
      await Promise.allSettled(
        statements.map(async (statement) => (await statement).finalizeAsync()),
      );
    },
  };
}
