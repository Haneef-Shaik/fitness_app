import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectId, REPO_ROOT } from './local-stack.mjs';

// G13.test: the steps of `pnpm backend:test`, bound to a disposable replay instead of the shared stack at 55321. The plan is read
// from package.json, so it cannot drift from the chain: every verify step gets `<project directory> <API URL>`, which makes the
// suite refuse any other target, and the three fixture checks are called with the same target. Some suites need the Storage API or
// the Edge runtime, which this replay does not start; they are named, skipped and counted, never silently dropped.

export const NEEDS_SERVICES = [
  'verify-photos.mjs',
  'verify-inbox.mjs',
  'verify-account-worker.mjs',
  'verify-erasure-register.mjs',
  'verify-denials.mjs',
];
const INLINE = {
  'verify-contracts.mjs': ['./verify-contracts.mjs', 'verifyContracts'],
  'verify-fixtures.mjs': ['./verify-fixtures.mjs', 'verifyFixtures'],
  'verify-body-fixtures.mjs': ['./verify-body-fixtures.mjs', 'verifyBodyFixtures'],
};
const TARGET_READERS = /process\.argv|gymTarget|localDatabase|resolveTarget/;
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
const REPLAY_ID = 'fitlog_g13_replay';
const base = (path) => path.split('/').at(-1);

/** Throws unless `dir` is the G13 replay project: its project id, and none of the shared stack's 553xx ports. */
export function refuseUnlessReplay(dir) {
  const path = join(resolve(dir), 'supabase', 'config.toml');
  const config = existsSync(path) ? readFileSync(path, 'utf8') : '';
  let id = '';
  try {
    id = projectId(config);
  } catch {
    // no readable project id: not the replay
  }
  if (id !== REPLAY_ID || SHARED_PORT.test(config))
    throw new Error(`${dir} is not the G13 replay project; refusing to run the chain on it`);
}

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
      if (file.startsWith('verify')) {
        // A suite that names the shared stack, or reads no target, would ignore the arguments and hit 55321: never bound.
        const path = join(root, argv[0]);
        const source = existsSync(path) ? readFileSync(path, 'utf8') : '';
        if (source.includes('55321') || !TARGET_READERS.test(source))
          return {
            kind: 'skip',
            name: file.replace('.mjs', ''),
            reason:
              "its target is fixed to the shared stack at 55321 (it ignores arguments), so it runs only there, in the integrator's full run",
          };
      }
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
      try {
        const checked = await inline(step);
        ok = !checked.problems.length;
        out(ok ? `${checked.line ?? 'ok'}\n` : `failed:\n- ${checked.problems.join('\n- ')}\n`);
      } catch (error) {
        ok = false;
        out(`failed: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    } else ok = exec(step.argv) === 0;
    if (ok) result.passed += 1;
    else result.failed.push(step.name);
  }
  return result;
}
