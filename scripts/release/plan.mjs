import { spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { github } from './github.mjs';

// Play release, step 1: is there anything to publish? It compares this commit with the last commit a release run finished for,
// not with the previous push. A run that failed, was dropped from the queue or was overtaken by a newer push therefore loses
// nothing: its changes are still ahead of that base, and the next run publishes them.
//   GITHUB_TOKEN=… node scripts/release/plan.mjs    writes release-plan.json and the step output build=yes|no

export const PLAN_FILE = 'release-plan.json';
const WORKFLOW = 'play-release.yml';
/** What ends up in the bundle. */
const APP_PATHS = [
  'apps/mobile',
  'packages',
  'content',
  'patches',
  'pnpm-lock.yaml',
  'scripts/staging/build-aab.mjs',
  'scripts/staging/build-apk.mjs',
];
const MAX_NOTES = 480;
const FIRST_RELEASE_COMMITS = 50;

/** The bugs these commits say they fix, from their `Fixes-report: BUG-0001` lines. */
export const reportRefs = (messages) => [
  ...new Set([...messages.matchAll(/^\s*Fixes-report:\s*(BUG-\d{4,})\s*$/gim)].map((m) => m[1])),
];

/** What testers read in Google Play: the subjects of the features and fixes, newest first. */
export function releaseNotes(subjects) {
  const lines = subjects
    .map((subject) => /^(?:feat|fix|perf)(?:\([^)]*\))?!?: (.+)$/.exec(subject)?.[1])
    .filter(Boolean)
    .map((line) => `• ${line[0].toUpperCase()}${line.slice(1)}`);
  const kept = [];
  for (const line of lines) {
    if ([...kept, line].join('\n').length > MAX_NOTES) break;
    kept.push(line);
  }
  return kept.join('\n') || 'Fixes and improvements.';
}

/** `git(...args)` returns { status, stdout }. */
export function makePlan({ base, manual, git }) {
  const out = (...args) => {
    const run = git(...args);
    if (run.status !== 0) throw new Error(`git ${args[0]} failed`);
    return run.stdout;
  };
  const known = base && git('merge-base', '--is-ancestor', base, 'HEAD').status === 0;
  const range = known ? [`${base}..HEAD`] : ['-n', String(FIRST_RELEASE_COMMITS), 'HEAD'];
  const changed = !known || out('diff', '--name-only', base, 'HEAD', '--', ...APP_PATHS) !== '';
  const refs = reportRefs(out('log', '--format=%B', ...range));
  return {
    // A fix in the backend alone still makes a release, so its tester hears of it and the Sheet closes the report.
    build: manual || changed || refs.length > 0,
    refs,
    notes: releaseNotes(out('log', '--format=%s', ...range, '--', ...APP_PATHS).split('\n')),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { workflow_runs: runs } = await github(
    `/actions/workflows/${WORKFLOW}/runs?branch=main&status=success&per_page=1`,
  );
  const plan = makePlan({
    base: runs[0]?.head_sha,
    manual: process.env.GITHUB_EVENT_NAME === 'workflow_dispatch',
    git: (...args) => spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  });
  writeFileSync(PLAN_FILE, `${JSON.stringify(plan, null, 2)}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `build=${plan.build ? 'yes' : 'no'}\n`);
  console.log(
    plan.build
      ? `publishing, fixes: ${plan.refs.join(', ') || 'none named'}`
      : 'nothing to publish',
  );
}
