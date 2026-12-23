import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Maestro's output folder records each typed text (the synthetic password and email) and the device id, and keeps a
// system-wide logcat. After every flow the runner scrubs that folder: the given secrets become placeholders in every
// text file, and on a real phone the logcat (other apps' logs) is deleted. Screenshots are kept.

const TEXT = /\.(json|log|txt|xml|html|yaml|md)$/i;
const LOGCAT = /logcat/i;

function files(dir) {
  return readdirSync(dir, { recursive: true })
    .map((name) => join(dir, String(name)))
    .filter((path) => statSync(path).isFile());
}

/** `secrets` maps each secret to its placeholder. Returns the number of files changed and removed. */
export function scrubDirectory(dir, secrets, { dropLogcat = false } = {}) {
  const pairs = Object.entries(secrets).filter(([secret]) => secret && secret.length >= 4);
  let changed = 0;
  let removed = 0;
  for (const path of files(dir)) {
    if (dropLogcat && LOGCAT.test(path)) {
      rmSync(path);
      removed += 1;
    } else if (TEXT.test(path)) {
      const text = readFileSync(path, 'utf8');
      const clean = pairs.reduce((acc, [secret, mark]) => acc.replaceAll(secret, mark), text);
      if (clean !== text) {
        writeFileSync(path, clean);
        changed += 1;
      }
    }
  }
  return { changed, removed };
}

/** Flow variables that hold a credential: a password, an email, a phone number or a one-time code. */
const SECRET_NAME = /PASSWORD|EMAIL|PHONE|CODE|OTP/;

/** The flow variables that are credentials, each value mapped to its placeholder. */
export function scrubMarks(flowEnv) {
  return Object.fromEntries(
    Object.entries(flowEnv)
      .filter(([name]) => SECRET_NAME.test(name))
      .map(([name, value]) => [value, `<${name.toLowerCase()}>`]),
  );
}
