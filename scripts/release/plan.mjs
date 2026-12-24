import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { github } from './github.mjs';

// Play release, step 1: is there anything to publish? It compares this commit with the last commit a release run finished for,
// not with the previous push. A run that failed, was dropped from the queue or was overtaken by a newer push therefore loses
// nothing: its changes are still ahead of that base, and the next run publishes them.
//   GITHUB_TOKEN=… node scripts/release/plan.mjs    writes the step outputs build=yes|no and plan=<JSON>
// The plan is made before any package is installed, and the later steps and the publish job take it from the step's output.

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
/** What starts .github/workflows/staging-deploy.yml: its `paths`, held equal by release.test.mjs. */
export const STAGING_PATHS = [
  'supabase',
  'scripts/staging',
  '.github/workflows/staging-deploy.yml',
];
const MAX_NOTES = 480;
const FIRST_RELEASE_COMMITS = 50;

/** Play refuses a version code it has seen: this one rises with every run and with every retry of a run. */
export function versionCode(env) {
  const run = Number(env.GITHUB_RUN_NUMBER);
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (
    !Number.isInteger(run) ||
    run < 1 ||
    !Number.isInteger(attempt) ||
    attempt < 1 ||
    attempt > 99
  )
    throw new Error(
      'GITHUB_RUN_NUMBER and GITHUB_RUN_ATTEMPT must be whole numbers from 1 (attempt to 99)',
    );
  return run * 100 + attempt;
}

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
  const within = (older, newer) => git('merge-base', '--is-ancestor', older, newer).status === 0;
  const known = Boolean(base) && within(base, 'HEAD');
  // An old run started again after a newer one finished: its commit is already out, and publishing it would go backwards.
  if (base && !known && within('HEAD', base)) return { build: false, refs: [], notes: '' };
  const range = known ? [`${base}..HEAD`] : ['-n', String(FIRST_RELEASE_COMMITS), 'HEAD'];
  const changed = !known || out('diff', '--name-only', base, 'HEAD', '--', ...APP_PATHS) !== '';
  const refs = reportRefs(out('log', '--format=%B', ...range));
  return {
    // A fix in the backend alone still makes a release, so its tester hears of it and the Sheet closes the report.
    build: manual || changed || refs.length > 0,
    refs,
    // The newest backend change in this release: staging must hold it before testers get the app that expects it.
    backend: out(
      'log',
      '-1',
      '--format=%H',
      ...(known ? range : ['HEAD']),
      '--',
      ...STAGING_PATHS,
    ).trim(),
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
  // JSON.stringify leaves no line break, so nothing in a commit message can add an output of its own.
  const line = JSON.stringify({ ...plan, code: versionCode(process.env) });
  appendFileSync(process.env.GITHUB_OUTPUT, `build=${plan.build ? 'yes' : 'no'}\nplan=${line}\n`);
  console.log(
    plan.build
      ? `publishing, fixes: ${plan.refs.join(', ') || 'none named'}`
      : 'nothing to publish',
  );
}
