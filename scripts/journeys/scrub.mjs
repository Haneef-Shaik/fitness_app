import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { testOtps } from '../backend/auth-config.mjs';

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

const GROUP = /^(\d{3})(\d{3})(\d{4})$/;

/** The first local test number of a config text (full number, national digits, code), or nothing. */
function firstTestNumber(configText) {
  const entry = testOtps(configText).find((item) => item.table === 'auth.sms.test_otp');
  if (!entry) return null;
  const national = /^91\d{10}$/.test(entry.number) ? entry.number.slice(2) : entry.number;
  return { number: entry.number, national, code: entry.code };
}

/**
 * The flow variable that carries the local test number (read from the config text at run time, never written to a flow file):
 * `{ TEST_PHONE: <national digits>, TEST_PHONE_GROUPED: <the same in groups of 3, 3 and 4, as the field may show it> }`, or `{}`
 * when the config lists none.
 */
export function testPhoneEnv(configText) {
  const first = firstTestNumber(configText);
  return first
    ? { TEST_PHONE: first.national, TEST_PHONE_GROUPED: first.national.replace(GROUP, '$1 $2 $3') }
    : {};
}

/**
 * Every written form of the local test numbers and codes of a config text, each mapped to a placeholder, for the scrub: the full
 * number, the national digits, the national digits in groups of three, three and four, and the same with the country code.
 */
export function testSecrets(configText) {
  const secrets = {};
  for (const entry of testOtps(configText).filter((item) => item.table === 'auth.sms.test_otp')) {
    const national = /^91\d{10}$/.test(entry.number) ? entry.number.slice(2) : entry.number;
    const grouped = national.replace(GROUP, '$1 $2 $3');
    for (const form of [entry.number, national, grouped, `+91 ${grouped}`, `+91 ${national}`])
      secrets[form] = '<test-phone>';
    secrets[entry.code] = '<test-code>';
  }
  return secrets;
}
