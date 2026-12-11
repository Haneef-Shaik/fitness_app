import assert from 'node:assert/strict';
import { brief } from './identity-harness.mjs';
import { localDatabase, psqlFailure } from './local-stack.mjs';

// Shared plumbing for MB-7's suites (verify-account, verify-erasure, verify-inbox): SQL reads and admin writes through psql
// in the target project's own database container (never another host), and the service-role RPC calls the account worker
// makes. Every account is synthetic and removed afterwards.

/** The target's database, refused unless `supabase status` reports the expected loopback API URL. */
export function database(options, target) {
  return localDatabase({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl ?? target.apiUrl,
  });
}

/** Rows of one SELECT as JSON objects, read as postgres. */
export function rows(db, query) {
  const out = db.psql([
    '-At',
    '-c',
    `select coalesce(json_agg(x), '[]'::json) from (${query}) x`,
  ]);
  assert.equal(out.status, 0, psqlFailure(out));
  return JSON.parse(out.stdout.trim());
}
/** One scalar. */
export const scalar = (db, query) => {
  const [row] = rows(db, `select (${query}) as v`);
  return row.v;
};
/** Runs SQL as postgres and asserts success. */
export function exec(db, sql) {
  const out = db.psql(['-c', sql]);
  assert.equal(out.status, 0, psqlFailure(out));
  return out.stdout;
}
/** Runs SQL as postgres and returns the failure text (or null when it succeeded). */
export function execError(db, sql) {
  const out = db.psql(['-c', sql]);
  return out.status === 0 ? null : out.stderr;
}

export const sqlstate = (result) => result.data?.code ?? result.data?.error_code;
/** An RPC as the service role (the worker's credential). */
export const serviceRpc = (h, name, body) =>
  h.call(`/rest/v1/rpc/${name}`, { method: 'POST', body, admin: true });
export function okData(result, what) {
  assert.equal(result.ok, true, `${what}: ${brief(result)}`);
  return result.data;
}
export function refused(result, status, code, what) {
  assert.equal(result.status, status, `${what}: ${brief(result)}`);
  if (code) assert.equal(sqlstate(result), code, `${what}: ${brief(result)}`);
}
