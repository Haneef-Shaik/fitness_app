import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { github } from './github.mjs';

// Play release, step 3: nothing is published until the required checks have passed on this very commit, and staging holds every
// backend change since the last release, whichever commit brought it. The bundle is built first, so this adds little time.
//   GITHUB_TOKEN=… PLAN=<plan.mjs's output> node scripts/release/wait-for-checks.mjs

const REQUIRED = ['check', 'backend', 'ci-guard'];
const EVERY_MS = 30_000;
const LIMIT_MS = 45 * 60_000;

/** { done } once all have passed, { failed: reason } once one cannot, { waiting: names } otherwise. */
export function judgeChecks(runs) {
  const waiting = [];
  for (const name of REQUIRED) {
    const run = runs.find((item) => item.name === name && item.app?.slug === 'github-actions');
    if (!run || run.status !== 'completed') waiting.push(name);
    else if (run.conclusion === 'cancelled')
      return {
        failed: `${name} was cancelled, most likely by a newer push; that push publishes these changes too`,
      };
    else if (run.conclusion !== 'success') return { failed: `${name} ended as ${run.conclusion}` };
  }
  return waiting.length ? { waiting } : { done: true };
}

/** The same for staging: `runs` are its deploys, `holds(sha)` says whether that commit has the backend change. */
export function judgeStaging(runs, holds) {
  const deploys = runs.filter(({ head_sha: sha }) => holds(sha));
  if (deploys.some(({ conclusion }) => conclusion === 'success')) return { done: true };
  if (!deploys.length || deploys.some(({ status }) => status !== 'completed'))
    return { waiting: ['the staging deploy'] };
  return {
    failed: 'the staging deploy of this backend change did not succeed; run it again first',
  };
}

export const both = (a, b) => {
  if (a.failed || b.failed) return { failed: a.failed ?? b.failed };
  const waiting = [...(a.waiting ?? []), ...(b.waiting ?? [])];
  return waiting.length ? { waiting } : { done: true };
};

export async function waitForChecks({ judge, wait = sleep, now = Date.now, log = console.log }) {
  const end = now() + LIMIT_MS;
  for (;;) {
    const verdict = await judge();
    if (verdict.done) return;
    if (verdict.failed) throw new Error(`not publishing: ${verdict.failed}`);
    if (now() >= end)
      throw new Error(`not publishing: still waiting for ${verdict.waiting.join(', ')}`);
    log(`waiting for ${verdict.waiting.join(', ')}`);
    await wait(EVERY_MS);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { backend } = JSON.parse(process.env.PLAN);
    const holds = (sha) =>
      spawnSync('git', ['merge-base', '--is-ancestor', backend, sha]).status === 0;
    const checks = async () =>
      judgeChecks(
        (await github(`/commits/${process.env.GITHUB_SHA}/check-runs?per_page=100`)).check_runs,
      );
    const staging = async () =>
      judgeStaging(
        (await github('/actions/workflows/staging-deploy.yml/runs?branch=main&per_page=100'))
          .workflow_runs,
        holds,
      );
    await waitForChecks({
      judge: async () => (backend ? both(await checks(), await staging()) : checks()),
    });
    console.log('every check passed on this commit');
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
