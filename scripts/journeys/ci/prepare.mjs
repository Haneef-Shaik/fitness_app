import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { invokedDirectly, REPO_ROOT } from '../../backend/local-stack.mjs';
import { build } from '../build-apk.mjs';
import * as stack from '../stack.mjs';

// The hosted journeys' heavy work, done before the emulator starts: the replay, then the release APK built with its
// key. Built beside a running emulator, the 19-minute build starved it: its home screen froze, and "Pixel Launcher
// isn't responding" stayed over the app until every journey failed (runs of 22, 26 and 28 December 2026).

export function parsePrepareArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      out: { type: 'string' },
      'stack-dir': { type: 'string' },
      abi: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });
  for (const name of ['out', 'stack-dir', 'abi'])
    if (!values[name]) throw new Error(`--${name} is required`);
  return { out: values.out, stackDir: values['stack-dir'], abi: values.abi };
}

/** Gradle's daemon keeps the build's memory for hours; the emulator needs it next. */
function stopGradle() {
  const run = spawnSync('./gradlew', ['--stop'], {
    cwd: join(REPO_ROOT, 'apps/mobile/android'),
    stdio: 'inherit',
  });
  if (run.status !== 0)
    throw new Error(`gradlew --stop failed (${run.error?.message ?? `exit ${run.status}`})`);
}

/** Leaves the replay running for `--stack-dir` and the APK in `out` for `--apk`; returns the line to print. */
export function prepare({ out, stackDir, abi }, deps = { stack, build, stopGradle }) {
  deps.stack.create(stackDir);
  deps.stack.start(stackDir);
  const { publishableKey } = deps.stack.keys(stackDir);
  const made = deps.build({ out, publishableKey, abi });
  deps.stopGradle();
  return `built ${made.apk} (${made.bytes} bytes, ${made.sha256}); the replay is up in ${stackDir}\n`;
}

if (invokedDirectly(import.meta.url))
  process.stdout.write(prepare(parsePrepareArgs(process.argv.slice(2))));
