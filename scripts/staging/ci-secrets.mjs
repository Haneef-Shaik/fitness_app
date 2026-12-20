import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnvText } from './env-file.mjs';

// PL-2: copies the STAGING values the deploy workflow reads into the repository's "staging" environment (secrets and public
// variables) with the GitHub CLI. Values travel on stdin only. Only the names in the two tables below are ever read from the
// owner's git-ignored files: production values and the deferred ones (Google, AI, SMTP) are not in them, so they cannot be
// copied. The workflow guard (scripts/ci/staging-workflow.mjs) allows exactly these names; a test keeps the two in step.
//   node scripts/staging/ci-secrets.mjs [--repo owner/name]
// The files are the main checkout's: .env.ops, supabase/functions/.env and apps/mobile/.env.staging.

/** Secret name to the file that holds it ("ops" or "functions") . */
export const SECRET_SOURCES = Object.freeze({
  SUPABASE_ACCESS_TOKEN: 'ops',
  SUPABASE_STAGING_PROJECT_REF: 'ops',
  SUPABASE_STAGING_DB_PASSWORD: 'ops',
  SENTRY_DSN_SERVER: 'functions',
});
/** Variable name to its file; the app's public build values. */
export const VARIABLE_SOURCES = Object.freeze({
  EXPO_PUBLIC_SUPABASE_URL: 'app',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'app',
  EXPO_PUBLIC_SENTRY_DSN: 'app',
});

export function setCiValues({
  repo,
  paths,
  read = (file) => readFileSync(file, 'utf8'),
  exec,
  write = (text) => process.stdout.write(text),
}) {
  const cache = {};
  const values = (source) => (cache[source] ??= parseEnvText(read(paths[source])));
  const jobs = [
    ...Object.entries(SECRET_SOURCES).map(([name, source]) => ({ kind: 'secret', name, source })),
    ...Object.entries(VARIABLE_SOURCES).map(([name, source]) => ({
      kind: 'variable',
      name,
      source,
    })),
  ].map((job) => ({ ...job, value: values(job.source)[job.name] }));
  const missing = jobs.filter((job) => !job.value).map((job) => job.name);
  if (missing.length) throw new Error(`no value for ${missing.join(', ')} in its source file`);
  for (const { kind, name, value } of jobs) {
    const result = exec('gh', [kind, 'set', name, '--env', 'staging', '--repo', repo], {
      input: value,
    });
    if (result.status !== 0) throw new Error(`could not set ${name} (gh exit ${result.status})`);
    write(`staging environment: ${kind} ${name} set\n`);
  }
}

const run = (command, args, { input } = {}) =>
  spawnSync(command, args, { input, encoding: 'utf8' });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const main = process.env.FITLOG_MAIN_CHECKOUT;
  const at = process.argv.indexOf('--repo');
  try {
    if (!main)
      throw new Error(
        'set FITLOG_MAIN_CHECKOUT to the checkout that holds the git-ignored env files',
      );
    setCiValues({
      repo:
        at >= 0
          ? process.argv[at + 1]
          : run(
              'gh',
              ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
              {},
            ).stdout.trim(),
      paths: {
        ops: join(main, '.env.ops'),
        functions: join(main, 'supabase/functions/.env'),
        app: join(main, 'apps/mobile/.env.staging'),
      },
      exec: run,
    });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
