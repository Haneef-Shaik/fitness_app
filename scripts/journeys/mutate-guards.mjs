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
  ['stack.mjs', 'outside 586xx port guard', 'if (!JOURNEY_PORT_PATTERN.test(port))', 'if (false)'],
  ['stack.mjs', 'replay directory guard', 'if (!same) throw', 'if (false) throw'],
  ['stack.mjs', 'status API URL guard', 'if (status?.API_URL !== JOURNEY_API_URL)', 'if (false)'],
  ['seed.mjs', 'seed target guard', 'if (apiUrl !== JOURNEY_API_URL) throw', 'if (false) throw'],
  ['seed.mjs', 'setup reaches done', "if (profile?.setup_step !== 'done')", 'if (false)'],
  ['device.mjs', 'exact adb allowlist', '!ALLOWED.some((allowed) => allowed(args))', 'false'],
  [
    'device.mjs',
    'only the journey app is cleared',
    "a[2] === 'clear' && a[3] === APP_ID",
    "a[2] === 'clear'",
  ],
  ['device.mjs', 'install takes a plain .apk path', 'APK_PATH.test(a[2])', 'true'],
  [
    'device.mjs',
    'reverse only the proxy port',
    "a[0] === 'reverse' && a[1] === PORT && a[2] === PORT",
    "a[0] === 'reverse'",
  ],
  ['build-apk.mjs', 'gradle line exactly once', 'if (count > 1) throw', 'if (false) throw'],
  [
    'build-apk.mjs',
    'publishable key only',
    "if (!/^sb_publishable_/.test(publishableKey ?? ''))",
    'if (false)',
  ],
  ['build-apk.mjs', 'EXPO_PUBLIC_ flags dropped', "!name.startsWith('EXPO_PUBLIC_')", 'true'],
  ['build-apk.mjs', 'no .env files', "EXPO_NO_DOTENV: '1',", ''],
  [
    'build-apk.mjs',
    'loopback-only cleartext',
    'cleartextTrafficPermitted="false"',
    'cleartextTrafficPermitted="true"',
  ],
  [
    'apk-check.mjs',
    'APK needs its record',
    'throw new Error(`${apk} has no',
    'void new Error(`${apk} has no',
  ],
  [
    'apk-check.mjs',
    'APK file matches its record',
    'if (meta.sha256 !== sha256(apk))',
    'if (false)',
  ],
  ['apk-check.mjs', 'package inside the APK', 'if (inside !== APP_ID)', 'if (false)'],
  [
    'apk-check.mjs',
    'the passed path is installed',
    'return { ...meta, apk };',
    'return { apk, ...meta };',
  ],
  ['scrub.mjs', 'secrets replaced', 'acc.replaceAll(secret, mark)', 'acc'],
  ['scrub.mjs', 'phone logcat dropped', 'if (dropLogcat && LOGCAT.test(path))', 'if (false)'],
  [
    'fault-proxy.mjs',
    'origin-form targets only',
    "if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null;",
    '',
  ],
  [
    'fault-proxy.mjs',
    'lost reply only for listed kinds',
    '&& current.kinds.includes(operation.kind)',
    '',
  ],
  [
    'fault-proxy.mjs',
    'offline refuses at arrival',
    "if (state.mode === 'offline') return refuse(req, entry);",
    '',
  ],
  [
    'fault-proxy.mjs',
    'offline re-read after the upload delay',
    "if (current.mode === 'offline') return refuse(req, entry);",
    '',
  ],
  ['fault-proxy.mjs', 'lose-response needs kinds', '!kinds.length ||', ''],
  [
    'fault-proxy.mjs',
    'mode change is JSON from the host',
    "if (req.headers.origin || !/^application\\/json\\b/.test(req.headers['content-type'] ?? ''))",
    'if (false)',
  ],
  [
    'fault-proxy.mjs',
    'offline cuts open connections',
    "if (next.mode === 'offline') for (const socket of sockets) socket.destroy();",
    '',
  ],
  [
    'verify-server.mjs',
    'AC14 needs a committed lost reply',
    "entry.outcome === 'lost' && succeeded(entry)",
    "entry.outcome === 'lost'",
  ],
  [
    'verify-server.mjs',
    'AC14 needs offline',
    'if (offlineAt < 0)\n    problems.push',
    'if (false)\n    problems.push',
  ],
  [
    'verify-server.mjs',
    'AC14 one operation from the double tap',
    'if (before.length !== 1)',
    'if (false)',
  ],
  ['verify-server.mjs', 'AC14 one set logged offline', 'if (after.length !== 1)', 'if (false)'],
  [
    'verify-server.mjs',
    'AC14 replay must be a 2xx',
    "entry.outcome === 'passed' && succeeded(entry)",
    "entry.outcome === 'passed'",
  ],
  [
    'verify-server.mjs',
    'AC14 replay after the loss',
    '...lost.map((entry) => [entry.operation.id, proxyLog.indexOf(entry) + 1]),',
    '...lost.map((entry) => [entry.operation.id, 0]),',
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
    'date in the session zone',
    'localDateOf(session.started_at, session.timezone)',
    'session.started_at.slice(0, 10)',
  ],
  [
    'verify-server.mjs',
    'AC01 sets per exercise',
    "if (!sameMultiset(byExercise, ['8x60+8x60', '8x20']))",
    'if (false)',
  ],
  [
    'verify-server.mjs',
    'server read target guard',
    'if (apiUrl !== JOURNEY_API_URL) throw',
    'if (false) throw',
  ],
  [
    'verify-server.mjs',
    'owner id is a uuid',
    'if (!/^[0-9a-f-]{36}$/.test(ownerId)) throw',
    'if (false) throw',
  ],
  ['verify-server.mjs', 'a failed read throws', 'if (!response.ok) throw', 'if (false) throw'],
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
  [
    'run.mjs',
    '--break needs AC14',
    "if (values.break && !journeys.includes('AC14'))",
    'if (false)',
  ],
  ['run.mjs', 'a failed flow stops the journey', 'if (ran.status !== 0) break;', ''],
  [
    'run.mjs',
    'a refused pm clear means a reinstall',
    'if (/^Success\\s*$/m.test(answer))',
    'if (true)',
  ],
  [
    'run.mjs',
    'installed is marked before adb install',
    '  state.installed = true;\n  installChecked(serial, record, deps);',
    '  installChecked(serial, record, deps);\n  state.installed = true;',
  ],
  [
    'run.mjs',
    'a reinstall refuses an APK changed since the check',
    'if (again.sha256 !== record.sha256)',
    'if (false)',
  ],
  [
    'run.mjs',
    'a reinstall checks the APK again',
    '  const again = deps.checkApk(record.apk);',
    '  const again = record;',
  ],
  [
    'run.mjs',
    'a missing app does not stop the reinstall',
    "deps.adb(serial, ['uninstall', APP_ID], { allowFailure: true });",
    "deps.adb(serial, ['uninstall', APP_ID]);",
  ],
  ['run.mjs', 'the run hands its checked APK to each journey', '    apk: state.apk,\n', ''],
  [
    'run.mjs',
    'a phone loses the app at the end',
    "state.device?.kind === 'phone' && state.installed === true",
    "state.device?.kind === 'phone'",
  ],
  [
    'run.mjs',
    'each journey starts from a clean app',
    '    resetApp(options.serial, apk, deps);\n',
    '',
  ],
  [
    'run.mjs',
    'lost replies counted from this journey',
    '.slice(from)\n      .filter',
    '\n      .filter',
  ],
  [
    'run.mjs',
    'the proxy goes back to pass after a journey',
    "    proxy.setMode({ mode: 'pass' });\n    const proxyLog",
    '    const proxyLog',
  ],
  ['journeys.mjs', 'AC14 kills the app after part 1', '      { forceStop: true },\n', ''],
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
