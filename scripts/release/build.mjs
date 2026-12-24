import { fileURLToPath } from 'node:url';
import { REPORT_URL, PUBLIC_NAMES, build } from '../staging/build-aab.mjs';

// Play release, step 2: the unsigned tester bundle, from the job's environment. No signing or store credential is here.
//   node scripts/release/build.mjs    writes artifacts/play/fitlog-testing-<code>-unsigned.aab

export const OUT = 'artifacts/play';

/** Play refuses a version code it has seen: this one rises with every run and with every retry of a run. */
export function versionCode(env) {
  const run = Number(env.GITHUB_RUN_NUMBER);
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (
    !Number.isInteger(run) ||
    run < 1 ||
    !Number.isInteger(attempt) ||
    attempt < 1 ||
    attempt > 99
  )
    throw new Error(
      'GITHUB_RUN_NUMBER and GITHUB_RUN_ATTEMPT must be whole numbers from 1 (attempt to 99)',
    );
  return run * 100 + attempt;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = [...PUBLIC_NAMES, REPORT_URL];
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length) {
    console.error(`::error::the play environment has no ${missing.join(', ')}`);
    process.exitCode = 1;
  } else {
    const values = Object.fromEntries(names.map((name) => [name, process.env[name]]));
    const meta = build({ out: OUT, values, versionCode: versionCode(process.env) });
    console.log(`built version code ${meta.versionCode} (${meta.bytes} bytes) from ${meta.commit}`);
  }
}
