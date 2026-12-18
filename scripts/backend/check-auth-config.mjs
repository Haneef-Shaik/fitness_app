import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  leakProblems,
  localConfigProblems,
  productionConfigProblems,
  productionSettingsProblems,
  testOtps,
} from './auth-config.mjs';
import { hostedAuthSettings } from './hosted-auth.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';

// G13.test (D24): the CI check that keeps the fixed test numbers and codes out of production. No stack, no network.
//   node scripts/backend/check-auth-config.mjs                         the repository as committed
//   node scripts/backend/check-auth-config.mjs --production <file>     a configuration file that would reach production (a path from the
//                                                                      current directory, or absolute)
// Result lines name files and rules, never a number or a code.

const SKIP = /\.(png|jpe?g|gif|webp|ico|ttf|otf|woff2?|mp4|apk|aab|zip|gz|pdf|jar|keystore|hbc)$/i;

export const repoFiles = {
  read: (path) => readFileSync(join(REPO_ROOT, path), 'utf8'),
  list: () =>
    execFileSync('git', ['ls-files', '-z'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\0')
      .filter(Boolean),
};

/** Every problem in the repository: the local config, the production settings, and any file that holds a test number or code. */
export function checkAuthConfig({ read, list }) {
  const config = read('supabase/config.toml');
  const problems = localConfigProblems(config).map((line) => `supabase/config.toml: ${line}`);
  const production = hostedAuthSettings('production', {});
  problems.push(
    ...productionSettingsProblems(production, config).map((line) => `production settings: ${line}`),
  );
  // Negative control: config.toml is local, so as a production configuration it must be refused. If it is not, the guard is dead.
  if (!productionConfigProblems(config).length)
    problems.push('the production guard did not refuse supabase/config.toml: it is not checking');
  const files = {};
  for (const path of list()) {
    if (SKIP.test(path)) continue;
    try {
      files[path] = read(path);
    } catch {
      // a listed file that no longer exists is not a leak
    }
  }
  problems.push(...leakProblems(files, config));
  return problems;
}

/** Returns the exit code. `io` may carry `read` and `list` for a test. */
export function main(argv, io = {}) {
  const out = io.stdout ?? process.stdout;
  const err = io.stderr ?? process.stderr;
  const files = { read: io.read ?? repoFiles.read, list: io.list ?? repoFiles.list };
  if (argv[0] === '--production') {
    if (!argv[1]) {
      err.write('usage: check-auth-config.mjs --production <config file>\n');
      return 2;
    }
    let text;
    try {
      text = io.read ? io.read(argv[1]) : readFileSync(resolve(argv[1]), 'utf8');
    } catch {
      err.write(`cannot read ${argv[1]}\n`);
      return 2;
    }
    const problems = productionConfigProblems(text);
    if (problems.length) {
      err.write(
        `${argv[1]} must not reach production:\n${problems.map((line) => `  ${line}`).join('\n')}\n`,
      );
      return 1;
    }
    out.write(`${argv[1]}: no test numbers, no test codes, no placeholder provider\n`);
    return 0;
  }
  const problems = checkAuthConfig(files);
  if (problems.length) {
    err.write(`auth config check failed:\n${problems.map((line) => `  ${line}`).join('\n')}\n`);
    return 1;
  }
  const count = testOtps(files.read('supabase/config.toml')).length;
  out.write(
    `auth config ok: ${count} test numbers, only in supabase/config.toml; none in the production settings\n`,
  );
  return 0;
}

if (invokedDirectly(import.meta.url)) process.exitCode = main(process.argv.slice(2));
