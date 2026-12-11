import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedDirectly, REPO_ROOT } from '../backend/local-stack.mjs';

// QA-11 mutation check: breaks each guard of the journey runner on purpose, one at a time, runs `pnpm journeys:test`,
// and expects it to fail with a named test. Every source is restored byte for byte in a finally; after an interrupted
// run, check `git status`. Prints one line per mutant and exits 1 if any mutant survived.
//   node scripts/journeys/mutate-guards.mjs

const DIR = join(REPO_ROOT, 'scripts/journeys');
export const MUTANTS = [
  ['stack.mjs', 'outside 586xx port guard', 'if (!/^586\\d\\d$/.test(port))', 'if (false)'],
  ['stack.mjs', 'replay directory guard', 'if (!same) throw', 'if (false) throw'],
  ['stack.mjs', 'status API URL guard', 'if (status?.API_URL !== JOURNEY_API_URL)', 'if (false)'],
  ['seed.mjs', 'seed target guard', 'if (apiUrl !== JOURNEY_API_URL) throw', 'if (false) throw'],
  ['seed.mjs', 'setup reaches done', "if (profile?.setup_step !== 'done')", 'if (false)'],
  [
    'device.mjs',
    'other package refused',
    'if (packages.some((name) => name !== APP_ID))',
    'if (false)',
  ],
  ['device.mjs', 'reverse port guard', 'if (!add && !remove)', 'if (false)'],
  [
    'device.mjs',
    'unknown shell command refused',
    "if (args[0] === 'shell' && !touchesApps",
    'if (false && !touchesApps',
  ],
  ['build-apk.mjs', 'gradle line exactly once', 'if (count > 1) throw', 'if (false) throw'],
  [
    'build-apk.mjs',
    'publishable key only',
    "if (!/^sb_publishable_/.test(publishableKey ?? ''))",
    'if (false)',
  ],
  ['build-apk.mjs', 'EXPO_PUBLIC_ flags dropped', "!name.startsWith('EXPO_PUBLIC_')", 'true'],
  [
    'build-apk.mjs',
    'loopback-only cleartext',
    'cleartextTrafficPermitted="false"',
    'cleartextTrafficPermitted="true"',
  ],
  [
    'fault-proxy.mjs',
    'lost reply only for listed kinds',
    '&& current.kinds.includes(operation.kind)',
    '',
  ],
  [
    'fault-proxy.mjs',
    'offline refuses',
    "if (current.mode === 'offline') {",
    "if (current.mode === 'never') {",
  ],
  ['fault-proxy.mjs', 'lose-response needs kinds', '!kinds.length ||', ''],
  [
    'verify-server.mjs',
    'AC14 needs a lost reply',
    'if (!lost.length) problems.push',
    'if (false) problems.push',
  ],
  [
    'verify-server.mjs',
    'AC14 needs offline',
    "if (!proxyLog.some((entry) => entry.outcome === 'refused'))",
    'if (false)',
  ],
  [
    'verify-server.mjs',
    'AC14 lost operation replayed',
    'if (!replayed) problems.push',
    'if (false) problems.push',
  ],
  ['verify-server.mjs', 'AC14 set count', 'if (live.length !== expectedSets)', 'if (false)'],
  [
    'verify-server.mjs',
    'duplicate mutation id',
    'if (new Set(ids).size !== ids.length)',
    'if (false)',
  ],
  [
    'verify-server.mjs',
    'start-local date',
    'if (session.local_date !== expectedDate)',
    'if (false)',
  ],
  [
    'verify-server.mjs',
    'owner id is a uuid',
    'if (!/^[0-9a-f-]{36}$/.test(ownerId)) throw',
    'if (false) throw',
  ],
  [
    'results.mjs',
    'a requested journey must have run',
    'requested.every((id) => ran.has(id)) &&',
    '',
  ],
  ['results.mjs', 'a journey with no flow fails', 'journey.flows.length > 0 &&', ''],
  ['results.mjs', 'an empty suite never passes', 'if (!requested.length) return 1;', ''],
  [
    'results.mjs',
    'device label guard',
    "if (!LABEL.test(label) || label.includes('..')) throw",
    'if (false) throw',
  ],
];

function testRun() {
  const run = spawnSync(process.execPath, ['--test', ...testFiles()], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const failed = [...`${run.stdout}`.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
  return { status: run.status, failed };
}

function testFiles() {
  return spawnSync('git', ['ls-files', '--others', '--cached', 'scripts/journeys/*.test.mjs'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .stdout.split('\n')
    .filter(Boolean);
}

export function mutate() {
  const lines = [];
  let survived = 0;
  for (const [file, name, find, replace] of MUTANTS) {
    const path = join(DIR, file);
    const original = readFileSync(path, 'utf8');
    if (original.split(find).length !== 2) {
      lines.push(`ERROR  ${file}: ${name}: the text to mutate is not there exactly once`);
      survived += 1;
      continue;
    }
    try {
      writeFileSync(path, original.replace(find, replace));
      const { status, failed } = testRun();
      if (status === 0) {
        survived += 1;
        lines.push(`SURVIVED  ${file}: ${name}`);
      } else lines.push(`killed  ${file}: ${name}  <-  ${failed.join(' | ') || `exit ${status}`}`);
    } finally {
      writeFileSync(path, original);
    }
  }
  return { lines, survived };
}

if (invokedDirectly(import.meta.url)) {
  const { lines, survived } = mutate();
  process.stdout.write(`${lines.join('\n')}\n`);
  process.stdout.write(
    `${MUTANTS.length - survived} of ${MUTANTS.length} mutants killed; sources restored\n`,
  );
  process.exitCode = survived ? 1 : 0;
}
