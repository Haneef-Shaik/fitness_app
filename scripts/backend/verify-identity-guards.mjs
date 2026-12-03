import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { display, invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// MB-1 standing SQL guard checks (scripts/backend/sql/identity-guards.sql): grants and TRUNCATE on notices and consent
// events, future-dated notices, the identity-link guard for accounts made outside Auth, account status after a ban, and the
// server's date and unit refusals. The SQL runs in one transaction that is always rolled back, so the shared stack keeps
// nothing; the SQL goes on stdin through an argument array with no shell.

export const DEFAULT_SQL = join(REPO_ROOT, 'scripts/backend/sql/identity-guards.sql');
const PASS = /NOTICE:\s+(identity guards: \d+ checks passed in SQL)/;
const ANON = /NOTICE:\s+identity guards: anon lists only published notice versions/;

/** Throws when the target is refused; otherwise returns every problem found, or the result line. */
export function verifyIdentityGuards({
  sqlPath = DEFAULT_SQL,
  projectDir,
  expectedApiUrl,
  run,
} = {}) {
  const db = localDatabase({ projectDir, expectedApiUrl, run });
  const result = db.psql(['-q', '-f', '-'], readFileSync(sqlPath));
  if (result.status !== 0) return { problems: [psqlFailure(result)] };
  const passed = PASS.exec(result.stderr)?.[1];
  return {
    problems: [
      ...(passed === undefined
        ? ['the SQL check did not report that the identity guards passed']
        : []),
      ...(ANON.test(result.stderr)
        ? []
        : ['the SQL check did not report what the anonymous role lists']),
    ],
    line: `${passed}; anon lists only published notice versions [${display(sqlPath)} in ${db.container} at ${db.apiUrl}]`,
  };
}

export function main({ io = process, ...options } = {}) {
  let result;
  try {
    result = verifyIdentityGuards(options);
  } catch (error) {
    result = { problems: [error instanceof Error ? error.message : String(error)] };
  }
  if (result.problems.length) {
    io.stderr.write(`verify-identity-guards failed:\n- ${result.problems.join('\n- ')}\n`);
    return 1;
  }
  io.stdout.write(`${result.line}\n`);
  return 0;
}
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = main(projectDir ? { projectDir, expectedApiUrl } : {});
}
