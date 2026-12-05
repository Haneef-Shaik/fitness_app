import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { display, invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// MB-2 standing SQL guards (scripts/backend/sql/plans-guards.sql): row-level security on every table, no anonymous or
// TRUNCATE access, command-only writes on the training tables, owner-scoped policies, RPC execute rights and the write
// guards. The SQL only reads the catalogue, so the shared stack keeps nothing; it goes on stdin through an argument array
// with no shell.

export const DEFAULT_SQL = join(REPO_ROOT, 'scripts/backend/sql/plans-guards.sql');
const PASS = /NOTICE:\s+(plans guards: \d+ groups of checks passed in SQL)/;

/** Throws when the target is refused; otherwise returns every problem found, or the result line. */
export function verifyPlansGuards({ sqlPath = DEFAULT_SQL, projectDir, expectedApiUrl, run } = {}) {
  const db = localDatabase({ projectDir, expectedApiUrl, run });
  const result = db.psql(['-q', '-f', '-'], readFileSync(sqlPath));
  if (result.status !== 0) return { problems: [psqlFailure(result)] };
  const passed = PASS.exec(result.stderr)?.[1];
  return {
    problems:
      passed === undefined ? ['the SQL check did not report that the plans guards passed'] : [],
    line: `${passed} [${display(sqlPath)} in ${db.container} at ${db.apiUrl}]`,
  };
}

export function main({ io = process, ...options } = {}) {
  let result;
  try {
    result = verifyPlansGuards(options);
  } catch (error) {
    result = { problems: [error instanceof Error ? error.message : String(error)] };
  }
  if (result.problems.length) {
    io.stderr.write(`verify-plans-guards failed:\n- ${result.problems.join('\n- ')}\n`);
    return 1;
  }
  io.stdout.write(`${result.line}\n`);
  return 0;
}
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = main(projectDir ? { projectDir, expectedApiUrl } : {});
}
