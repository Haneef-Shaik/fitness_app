import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { emailCodeProblems, localConfigProblems, phoneSignInProblems } from './auth-config.mjs';
import { hostedAuthSettings } from './hosted-auth.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';

// The CI check that keeps sign-in by mobile number off (OD23-PH), in supabase/config.toml and in the hosted production
// settings, and the length and life of the email code (QA-12). No stack, no network.
//   node scripts/backend/check-auth-config.mjs

export const repoFiles = { read: (path) => readFileSync(join(REPO_ROOT, path), 'utf8') };

/** Every problem in the repository's local config and production settings. */
export function checkAuthConfig({ read }) {
  const config = read('supabase/config.toml');
  return [
    ...[...localConfigProblems(config), ...emailCodeProblems(config)].map(
      (line) => `supabase/config.toml: ${line}`,
    ),
    ...phoneSignInProblems(hostedAuthSettings('production')).map(
      (line) => `production settings: ${line}`,
    ),
  ];
}

/** Returns the exit code. `io` may carry `read` for a test. */
export function main(argv, io = {}) {
  const out = io.stdout ?? process.stdout;
  const err = io.stderr ?? process.stderr;
  const problems = checkAuthConfig({ read: io.read ?? repoFiles.read });
  if (problems.length) {
    err.write(`auth config check failed:\n${problems.map((line) => `  ${line}`).join('\n')}\n`);
    return 1;
  }
  out.write('auth config ok: phone sign-in is off in supabase/config.toml and in production\n');
  return 0;
}

if (invokedDirectly(import.meta.url)) process.exitCode = main(process.argv.slice(2));
