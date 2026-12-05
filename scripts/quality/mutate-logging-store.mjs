// Mutation check for the member store, the owner binding and the gym outbox guard (MB-3 boxes 1 to 3).
// Breaks one guard at a time, runs the three data test files and requires a named test to fail; restores every file
// byte for byte. Usage: node scripts/quality/mutate-logging-store.mjs
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const data = 'apps/mobile/src/data/';
const store = `${data}member-store.ts`;
const guard = `${data}owner-guard.ts`;
const gym = `${data}gym-outbox.ts`;
const profileResolution = `${data}profile-resolution.ts`;
const tests = ['outbox-faults', 'owner-guard', 'gym-outbox', 'profile-resolution'].map(
  (n) => `src/data/__tests__/${n}.test.ts`,
);

export const mutants = [
  [
    store,
    'a double tap makes a second set',
    'if (isDoubleTap(lastCommit?.sessionId === sessionId ? lastCommit : null, input, at)) return;',
    '',
  ],
  [
    store,
    'a retried mutation id makes a second set',
    'if (snapshot.operations.some((o) => o.id === mutationId)) return;',
    '',
  ],
  [
    store,
    'a closed store still starts a sync and sends (both closed checks removed)',
    ['if (closed) return Promise.resolve();', 'if (closed) return outcome;'],
    ['', ''],
  ],
  [store, 'a closing store keeps sending its in-flight queue', 'if (closed) return outcome;', ''],
  [
    store,
    'a conflict is recorded as pending and retried forever',
    "status: kind === 'retry' ? 'pending' : kind,",
    "status: 'pending',",
  ],
  [
    store,
    'a rejection is recorded as a conflict',
    "status: kind === 'retry' ? 'pending' : kind,",
    "status: kind === 'retry' ? 'pending' : 'conflict',",
  ],
  [
    store,
    'a failed send does not count an attempt',
    'attempts: o.attempts + 1,',
    'attempts: o.attempts,',
  ],
  [
    store,
    'no backoff between tries',
    'if ((retryAt.get(operation.id) ?? 0) > clock()) continue;',
    '',
  ],
  [
    store,
    'an operation is sent before the one it depends on is synced',
    'if (snapshot.operations.some((o) => operation.dependencies.includes(o.id) && isUnsynced(o)))\n        continue;',
    '',
  ],
  [store, 'an expired session marks the operation failed', "return 'paused';", 'continue;'],
  [
    store,
    'the server copy overwrites unsynced local work',
    '...snapshot.data.sessions.filter((s) => unsynced.has(s.id)),',
    '',
  ],
  [
    store,
    'a conflict is not shown on the session',
    "? ('conflict' as const)",
    "? ('pending' as const)",
  ],
  [
    store,
    'keep server leaves the operations queued behind the conflict',
    'o.dependencies.some((d) => dropped.has(d))',
    'false',
  ],
  [
    store,
    'a superset rests after every exercise',
    'restSecondsForCommit(\n          supersetInstances(current, input.instanceId, restSeconds),\n          liveSetCounts(sets),\n          input.instanceId,\n        )',
    'restSeconds',
  ],
  [
    guard,
    'work is sent under whichever account is signed in',
    "      if (operation.ownerId !== ownerId) throw new Error('Account cache mismatch');\n      await assertOwner();\n",
    '',
  ],
  [
    guard,
    'an operation that names another owner is sent',
    "if (operation.ownerId !== ownerId) throw new Error('Account cache mismatch');",
    '',
  ],
  [
    guard,
    'a refusal after an account switch is recorded against the operation',
    "if ((error as { code?: string }).code === '42501') await assertOwner();",
    '',
  ],
  [
    guard,
    'another account’s data is loaded after the read',
    '      const data = await deps.load();\n      await assertOwner();\n',
    '      const data = await deps.load();\n',
  ],
  [
    guard,
    'another account’s data is loaded before the read',
    '    async load() {\n      await assertOwner();\n',
    '    async load() {\n',
  ],
  [
    gym,
    'a gym operation is sent under another account',
    'await store.assertSignedIn();\n        const result',
    'const result',
  ],
  [
    gym,
    'a gym refusal after an account switch is recorded',
    "if (error.code === '42501') {\n          try {\n            await store.assertSignedIn();\n          } catch {\n            return;\n          }\n        }",
    '',
  ],
  [
    profileResolution,
    'a profile saved for another account opens the workspace',
    '!saved || saved.id !== userId',
    '!saved',
  ],
  [
    profileResolution,
    'a backend failure with a saved profile is not survived',
    'return saved;',
    'throw error;',
  ],
];

const TIMEOUT_MS = 90_000;
/** Runs the three data suites; a mutant that hangs the suite is killed with its whole process group and counts as caught. */
function run() {
  return new Promise((resolve) => {
    const child = spawn(
      'pnpm',
      ['--filter', '@fitlog/mobile', 'exec', 'jest', '--no-watchman', '--verbose', ...tests],
      { cwd: root, detached: true },
    );
    let text = '';
    child.stdout.on('data', (chunk) => (text += chunk));
    child.stderr.on('data', (chunk) => (text += chunk));
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
    }, TIMEOUT_MS);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      const failed = text
        .split('\n')
        .filter((line) => /^\s+✕/.test(line))
        .map((line) => line.trim());
      if (signal === 'SIGKILL') failed.push('(timed out: the mutant hangs the suite)');
      resolve({ status: status ?? 1, failed });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = [...new Set(mutants.map(([file]) => file))];
  const originals = new Map(files.map((file) => [file, readFileSync(`${root}${file}`, 'utf8')]));
  let survived = 0;
  try {
    for (const [file, name, from, to] of mutants) {
      const original = originals.get(file);
      const pairs = Array.isArray(from) ? from.map((f, i) => [f, to[i]]) : [[from, to]];
      let mutated = original;
      for (const [f, t] of pairs) {
        if (!mutated.includes(f)) throw new Error(`mutation target not found: ${name}`);
        mutated = mutated.replace(f, t);
      }
      writeFileSync(`${root}${file}`, mutated);
      const { status, failed } = await run();
      writeFileSync(`${root}${file}`, original);
      if (status === 0 || failed.length === 0) {
        survived += 1;
        console.log(`SURVIVED  ${name}`);
      } else
        console.log(`killed    ${name}\n            -> ${failed[0]} (${failed.length} failing)`);
    }
  } finally {
    for (const [file, original] of originals) writeFileSync(`${root}${file}`, original);
  }
  const after = await run();
  const same = [...originals].every(
    ([file, original]) => readFileSync(`${root}${file}`, 'utf8') === original,
  );
  console.log(
    `restored: ${same ? 'byte for byte' : 'DIFFERS'}; suites ${after.status === 0 ? 'green' : 'RED'}`,
  );
  console.log(`${mutants.length - survived} of ${mutants.length} mutants killed`);
  process.exit(survived === 0 && after.status === 0 && same ? 0 : 1);
}
