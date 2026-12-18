import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testOtps } from './auth-config.mjs';
import { localDatabase, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';

// G13.test: helpers for the sign-in suite (verify-signin.mjs) on top of identity-harness.mjs. The test numbers and the code
// are read from the project's own config.toml, never written here. Nothing here prints a code or a password.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A number as the API takes it (with the plus) and as the database stores it (without). */
export const plus = (number) => `+${number}`;

/** The project's test numbers and its fixed code, from its own config.toml. */
export function testNumbers(projectDir = REPO_ROOT) {
  const entries = testOtps(readFileSync(join(projectDir, 'supabase/config.toml'), 'utf8')).filter(
    (entry) => entry.table === 'auth.sms.test_otp',
  );
  if (entries.length < 6)
    throw new Error('supabase/config.toml lists too few test numbers for the sign-in suite');
  const codes = new Set(entries.map((entry) => entry.code));
  if (codes.size !== 1)
    throw new Error('the sign-in suite expects one fixed code for every test number');
  return { numbers: entries.map((entry) => entry.number), code: entries[0].code };
}

/** Hands out each test number once per suite run, so one scenario never meets another's account. */
export function numberPool(numbers) {
  const queue = [...numbers];
  return () => {
    const next = queue.shift();
    if (!next)
      throw new Error('the sign-in suite ran out of test numbers; add more to [auth.sms.test_otp]');
    return next;
  };
}

/** Everything the suite must never find in a log: codes and passwords it has used. */
export function secretRegistry() {
  const secrets = new Set();
  return {
    add: (value) => (value ? secrets.add(String(value)) : undefined),
    all: () => [...secrets],
  };
}

/** The six-digit code in a mail body (the template shows it between asterisks in text form). */
export function codeFromMail(text) {
  const match = /\*(\d{6})\*/.exec(text) ?? /<strong>(\d{6})<\/strong>/.exec(text);
  if (!match) throw new Error('No six-digit code in the message');
  return match[1];
}

/** Direct database access to the project under test, for backdating a code and reading a stored row. */
export function database({ projectDir = REPO_ROOT, expectedApiUrl, run = spawnRunner } = {}) {
  const db = localDatabase({ projectDir, ...(expectedApiUrl ? { expectedApiUrl } : {}), run });
  const query = (sql) => {
    const out = db.psql(['-t', '-A', '-c', sql]);
    if (out.status !== 0)
      throw new Error(
        `psql failed: ${
          String(out.stderr ?? '')
            .trim()
            .split('\n')[0]
        }`,
      );
    return out.stdout.trim();
  };
  return {
    container: db.container,
    query,
    /** Moves every code sent to the account back in time, so it is as old as `interval` ('3 hours'). */
    ageCodes(userId, interval) {
      if (!UUID.test(userId)) throw new Error('a user id is required');
      if (!/^\d+ (?:seconds?|minutes?|hours?)$/.test(interval))
        throw new Error('an interval like "3 hours" is required');
      query(
        `update auth.users set confirmation_sent_at = confirmation_sent_at - interval '${interval}', recovery_sent_at = recovery_sent_at - interval '${interval}' where id = '${userId}'; update auth.one_time_tokens set created_at = created_at - interval '${interval}' where user_id = '${userId}';`,
      );
    },
  };
}

/** Log text from a local container since a moment, or '' when Docker cannot say. Output is returned, never printed. */
export function containerLogs(container, since, run = spawnRunner) {
  const out = run('docker', ['logs', '--since', since, container], {});
  return out.status === 0 ? `${out.stdout}\n${out.stderr}` : '';
}

/** The names of the auth and gateway containers of the project whose database container is `dbContainer`. */
export const logContainers = (dbContainer) =>
  ['auth', 'kong', 'rest'].map((service) =>
    dbContainer.replace('supabase_db_', `supabase_${service}_`),
  );

export { projectId };

/** A digit string as it may be typed or shown: its digits with spaces or dashes between, not inside a longer run of digits. */
const spaced = (digits) => new RegExp(`(?<!\\d)${[...digits].join('[\\s-]?')}(?!\\d)`);

/**
 * What a screen's texts give away: 'a test number' or 'the test code' when any text holds a number (with or without the country
 * code, spaces or dashes) or the code. The evidence captures are images and are never scanned, so a capture is taken only when
 * this finds nothing in the screen's own text.
 */
export function screenLeaks(texts, { numbers, code }) {
  const forms = numbers.flatMap((number) => [number, number.slice(-10)]);
  const found = new Set();
  for (const text of texts) {
    if (forms.some((form) => spaced(form).test(text))) found.add('a test number');
    if (spaced(code).test(text)) found.add('the test code');
  }
  return [...found];
}
