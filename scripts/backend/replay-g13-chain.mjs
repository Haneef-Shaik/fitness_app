import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { REPO_ROOT } from './local-stack.mjs';

// G13.test: the steps of `pnpm backend:test`, bound to a disposable replay instead of the shared stack at 55321. The plan is read
// from package.json, so it cannot drift from the chain: every verify step gets `<project directory> <API URL>`, which makes the
// suite refuse any other target, and the three fixture checks are called with the same target. Two suites need the Storage API and
// the Edge runtime, which this replay does not start; they are named, skipped and counted, never silently dropped.

export const NEEDS_SERVICES = ['verify-photos.mjs', 'verify-inbox.mjs'];
const INLINE = {
  'verify-contracts.mjs': ['./verify-contracts.mjs', 'verifyContracts'],
  'verify-fixtures.mjs': ['./verify-fixtures.mjs', 'verifyFixtures'],
  'verify-body-fixtures.mjs': ['./verify-body-fixtures.mjs', 'verifyBodyFixtures'],
};
const base = (path) => path.split('/').at(-1);

/** The plan for a `backend:test` script text: [{ kind: 'run' | 'inline' | 'skip', name, argv?, ... }] in chain order. */
export function chainPlan(script, dir, apiUrl, { root = REPO_ROOT } = {}) {
  const target = { projectDir: dir, expectedApiUrl: apiUrl };
  return script
    .split('&&')
    .map((step) => step.trim())
    .map((step) => {
      const [program, ...argv] = step.split(/\s+/);
      if (program !== 'node')
        throw new Error(`"${step}" is not a node command; refusing to plan it`);
      if (argv[0] === '--test') {
        const dirPath = join(root, 'scripts/backend');
        const tests = readdirSync(dirPath)
          .filter((file) => file.endsWith('.test.mjs'))
          .sort()
          .map((file) => `scripts/backend/${file}`);
        return { kind: 'run', name: step, argv: ['--test', ...tests] };
      }
      const file = base(argv[0]);
      if (NEEDS_SERVICES.includes(file))
        return {
          kind: 'skip',
          name: file.replace('.mjs', ''),
          reason: 'needs the Storage API and the Edge runtime, which this replay does not start',
        };
      if (INLINE[file])
        return {
          kind: 'inline',
          name: file.replace('.mjs', ''),
          module: INLINE[file][0],
          fn: INLINE[file][1],
          target,
        };
      if (file === 'backend-ci.mjs')
        return { kind: 'run', name: `backend-ci ${argv[1]}`, argv: [...argv, dir, apiUrl] };
      if (file.startsWith('verify'))
        return { kind: 'run', name: file.replace('.mjs', ''), argv: [...argv, dir, apiUrl] };
      return { kind: 'run', name: file.replace('.mjs', ''), argv };
    });
}

/** The step's own output goes straight to ours, with no time limit: a suite can take minutes. */
const defaultExec = (argv) =>
  spawnSync(process.execPath, argv, { cwd: REPO_ROOT, stdio: 'inherit' }).status;
const defaultInline = async (step) =>
  (await import(step.module))[step.fn]({
    projectDir: resolve(step.target.projectDir),
    expectedApiUrl: step.target.expectedApiUrl,
  });

/** Runs every step, goes on after a failure, and returns { passed, failed, skipped }. `exec` and `inline` are injectable. */
export async function runChain(
  plan,
  { exec = defaultExec, inline = defaultInline, out = (line) => process.stdout.write(line) } = {},
) {
  const result = { passed: 0, failed: [], skipped: [] };
  for (const step of plan) {
    out(`\n== ${step.name} ==\n`);
    if (step.kind === 'skip') {
      result.skipped.push(step.name);
      out(`skipped: ${step.reason}\n`);
      continue;
    }
    let ok;
    if (step.kind === 'inline') {
      const checked = await inline(step);
      ok = !checked.problems.length;
      out(ok ? `${checked.line ?? 'ok'}\n` : `failed:\n- ${checked.problems.join('\n- ')}\n`);
    } else ok = exec(step.argv) === 0;
    if (ok) result.passed += 1;
    else result.failed.push(step.name);
  }
  return result;
}
