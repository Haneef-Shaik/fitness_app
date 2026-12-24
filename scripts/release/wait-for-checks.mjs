import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { github } from './github.mjs';

// Play release, step 3: nothing is published until the required checks have passed on this very commit, and the staging
// backend it talks to is deployed when the commit changes that. The bundle is built meanwhile, so this adds little time.
//   GITHUB_TOKEN=… node scripts/release/wait-for-checks.mjs

const REQUIRED = ['check', 'backend', 'ci-guard'];
/** Runs only when a commit touches the backend, so it is waited for only when it is there. */
const WHEN_PRESENT = ['staging'];
const EVERY_MS = 30_000;
const LIMIT_MS = 45 * 60_000;

/** { done } once all have passed, { failed: reason } once one cannot, { waiting: names } otherwise. */
export function judgeChecks(runs) {
  const waiting = [];
  for (const name of [...REQUIRED, ...WHEN_PRESENT]) {
    const run = runs.find((item) => item.name === name && item.app?.slug === 'github-actions');
    if (!run) {
      if (REQUIRED.includes(name)) waiting.push(name);
    } else if (run.status !== 'completed') waiting.push(name);
    else if (run.conclusion === 'cancelled')
      return {
        failed: `${name} was cancelled, most likely by a newer push; that push publishes these changes too`,
      };
    else if (run.conclusion !== 'success') return { failed: `${name} ended as ${run.conclusion}` };
  }
  return waiting.length ? { waiting } : { done: true };
}

export async function waitForChecks({ read, wait = sleep, now = Date.now, log = console.log }) {
  const end = now() + LIMIT_MS;
  for (;;) {
    const verdict = judgeChecks(await read());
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
    await waitForChecks({
      read: async () =>
        (await github(`/commits/${process.env.GITHUB_SHA}/check-runs?per_page=100`)).check_runs,
    });
    console.log('every check passed on this commit');
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
