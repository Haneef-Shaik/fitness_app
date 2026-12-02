import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { LocalCache, MemberData } from './types';
import type { Operation } from '@fitlog/domain';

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
  if (!cipher?.cipher_version) { await db.closeAsync(); throw new Error('Secure local storage requires a FitLog development build.'); }
  try {
    await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM sqlite_master');
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
  return db;
}

export async function openCache(ownerId: string): Promise<LocalCache> {
  if (!/^[a-f0-9-]{36}$/i.test(ownerId)) throw new Error('Invalid account');
  const name = `fitlog_${ownerId}.db`;
  const keyName = `fitlog.database.${ownerId}`;
  let key = await SecureStore.getItemAsync(keyName);
  const newKey = !key;
  if (!key) {
    key = [...Crypto.getRandomBytes(32)].map((b) => b.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(keyName, key, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  }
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
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS member_cache (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);');
  return {
    async read() {
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM member_cache WHERE id=1');
      return row ? JSON.parse(row.value) as { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } : null;
    },
    async write(data, operations, drafts) {
      // One upsert is atomic in SQLite, and it runs on the keyed connection.
      const value = JSON.stringify({ data, operations, drafts });
      await db.runAsync('INSERT INTO member_cache(id,value) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value', value);
    },
    close: () => db.closeAsync(),
    async clear() { await db.runAsync('DELETE FROM member_cache'); },
  };
}
