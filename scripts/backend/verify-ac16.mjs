import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { display, invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// MB-1 box 4, SQL side: runs the rollback-only AC16 check against the shared fixture, as verify-fixtures.mjs does for AC03.
// The fixture's exact bytes travel as one psql variable and the SQL goes on stdin, through an argument array with no shell.
// The check's own sha256 notice must equal the file's, so a fixture altered on the way cannot pass.

export const DEFAULT_FIXTURE = join(REPO_ROOT, 'packages/domain/fixtures/ac16-dates-units.v1.json');
export const DEFAULT_SQL = join(REPO_ROOT, 'scripts/backend/sql/ac16-fixtures.sql');
const HASH_NOTICE = /NOTICE:\s+ac16 fixture text sha256 ([0-9a-f]{64})/;
const PASS_NOTICE = /NOTICE:\s+(ac16: [^\n]* passed in SQL)/;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Throws when the target is refused or a file cannot be read; otherwise returns every problem found, or the result line. */
export function verifyAc16({
  sqlPath = DEFAULT_SQL,
  fixturePath = DEFAULT_FIXTURE,
  projectDir,
  expectedApiUrl,
  run,
} = {}) {
  const db = localDatabase({ projectDir, expectedApiUrl, run });
  const bytes = readFileSync(fixturePath);
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (text.includes('\0'))
    throw new Error(
      `${display(fixturePath)} contains a NUL byte, which no command-line argument can carry`,
    );
  JSON.parse(text);
  const result = db.psql(['-q', '-v', `fixture=${text}`, '-f', '-'], readFileSync(sqlPath));
  if (result.status !== 0) return { problems: [psqlFailure(result)] };
  const hash = sha256(bytes);
  const received = HASH_NOTICE.exec(result.stderr)?.[1];
  const passed = PASS_NOTICE.exec(result.stderr)?.[1];
  return {
    problems: [
      ...(received === undefined
        ? ['the SQL check did not report the sha256 of the fixture text it received']
        : received !== hash
          ? [
              `psql received fixture text with sha256 ${received}, but ${display(fixturePath)} has sha256 ${hash}`,
            ]
          : []),
      ...(passed === undefined
        ? ['the SQL check did not report that the AC16 vectors passed']
        : []),
    ],
    line: `AC16 SQL check passed for ${display(fixturePath)} (sha256 ${hash}, received unchanged): ${passed} [${display(sqlPath)} in ${db.container} at ${db.apiUrl}]`,
  };
}

export function main({ io = process, ...options } = {}) {
  let result;
  try {
    result = verifyAc16(options);
  } catch (error) {
    result = { problems: [error instanceof Error ? error.message : String(error)] };
  }
  if (result.problems.length) {
    io.stderr.write(`verify-ac16 failed:\n- ${result.problems.join('\n- ')}\n`);
    return 1;
  }
  io.stdout.write(`${result.line}\n`);
  return 0;
}
if (invokedDirectly(import.meta.url)) {
  // A disposable replay project may be named explicitly; local-stack.mjs still refuses anything but a loopback URL.
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = main(projectDir ? { projectDir, expectedApiUrl } : {});
}
