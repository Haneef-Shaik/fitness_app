import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPORT_URL, PUBLIC_NAMES, build, pushLine } from '../staging/build-aab.mjs';
import { seal } from './sealed.mjs';

// Play release, step 2: the unsigned tester bundle, from the job's environment. No signing or store credential is here.
//   PLAN=<plan.mjs's output> node scripts/release/build.mjs    writes artifacts/play/bundle.sealed

export const OUT = 'artifacts/play';
export const SEALED = join(OUT, 'bundle.sealed');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = [...PUBLIC_NAMES, REPORT_URL];
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length) {
    console.error(`::error::the play-build environment has no ${missing.join(', ')}`);
    process.exitCode = 1;
  } else {
    const values = Object.fromEntries(names.map((name) => [name, process.env[name]]));
    const meta = build({ out: OUT, values, versionCode: JSON.parse(process.env.PLAN).code });
    writeFileSync(SEALED, seal(readFileSync(meta.aab), values[REPORT_URL]));
    console.log(`built version code ${meta.versionCode} (${meta.bytes} bytes) from ${meta.commit}`);
    console.log(pushLine(meta.push));
  }
}
