import { localDatabase, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';

// Helpers for the sign-in suite (verify-signin.mjs) on top of identity-harness.mjs. Nothing here prints a code or a password.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Everything the suite must never find in a log: codes and passwords it has used. */
export function secretRegistry() {
  const secrets = new Set();
  return {
    add: (value) => (value ? secrets.add(String(value)) : undefined),
    all: () => [...secrets],
  };
}

/** The sign-in code in a mail body, six to eight digits (PRD 5.1); the text form shows it between asterisks. */
export function codeFromMail(text) {
  const match = /\*(\d{6,8})\*/.exec(text) ?? /<strong>(\d{6,8})<\/strong>/.exec(text);
  if (!match) throw new Error('No sign-in code in the message');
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

/**
 * The number of digits the running Auth puts in a mailed code, from its own environment. A stack
 * that was started before the config changed still sends the earlier length, so the suite asks the
 * server; supabase/config.toml is held to eight by check-auth-config.
 */
export function mailedCodeLength(dbContainer, run = spawnRunner) {
  const auth = dbContainer.replace('supabase_db_', 'supabase_auth_');
  const out = run('docker', ['exec', auth, 'printenv', 'GOTRUE_MAILER_OTP_LENGTH'], {});
  const length = out.status === 0 ? Number(out.stdout.trim()) : NaN;
  if (!(length >= 6 && length <= 8))
    throw new Error('Auth reports no code length the app accepts (6 to 8 digits)');
  return length;
}

export { projectId };
