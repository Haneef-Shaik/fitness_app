import { isDeepStrictEqual } from 'node:util';
import {
  block,
  bodyLines,
  characterProblems,
  get,
  keyProblems,
  linesOf,
  meaningful,
  readStep,
  show,
  stepItems,
} from './workflow-text.mjs';

// QA-11 box 2 (PL-1 lane S1). The journeys workflow is the one optional, non-required workflow the guard admits.
// A required check is matched by its job name, so what this file may never do is stand in for one, or block one:
// it runs only on a manual dispatch and one nightly schedule (never on a push or a pull request, where a failing
// emulator run could hold up a merge), its job id is never `check`, `backend` or `ci-guard` and takes no display
// name, its permissions are read-only, and every action is one reviewed commit. It reads text and never runs it.
// What the job's own steps do is trusted to review, as it is for the required workflows.

export const JOURNEYS_PATH = '.github/workflows/journeys.yml';
export const JOURNEYS_JOB = 'journeys';
export const JOURNEYS_MAX_MINUTES = 120;
const TOP_KEYS = ['name', 'on', 'permissions', 'concurrency', 'jobs'];
const JOB_KEYS = ['runs-on', 'timeout-minutes', 'env', 'steps'];
const STEP_KEYS = ['name', 'id', 'uses', 'with', 'run', 'shell', 'if'];
const PERMISSIONS = ['  contents: read'];
const CONCURRENCY = ['  group: journeys-${{ github.ref }}', '  cancel-in-progress: false'];
/** The one nightly time, 20:30 UTC (02:00 India time): any other cron, such as every minute, needs a reviewed change. */
export const JOURNEYS_CRON = '30 20 * * *';
const CRON = new RegExp(`^ {4}- cron: '${JOURNEYS_CRON.replaceAll('*', '\\*')}'(?:\\s+#.*)?$`);
const PINNED = /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/;
/** Every action the workflow may use, whole, at the full commit reviewed. A new one needs a reviewed change here. */
export const JOURNEYS_ACTIONS = Object.freeze([
  'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
  'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
  'pnpm/action-setup@0977fd99725f1db4007ccb2928dbb4e90d06cc86',
  'actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880',
  'reactivecircus/android-emulator-runner@a421e43855164a8197daf9d8d40fe71c6996bb0d',
  'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
]);
/** Text no meaningful line may hold, whatever key it sits under. GITHUB_PATH and GITHUB_OUTPUT are allowed. */
const FORBIDDEN = [
  [/continue-on-error/, 'continue-on-error lets a failing step or job pass'],
  [/\bGITHUB_ENV\b/, 'a step could rewrite the environment that later steps trust'],
  [/\bsecrets\b/, 'this job needs no secret, and nothing it runs may reach one'],
  [
    /github\.token|\bGITHUB_TOKEN\b/,
    'this job needs no token beyond the checkout, and nothing it runs may use one',
  ],
  [
    /pull_request_target|workflow_run/,
    'these events run with write access on code the change controls',
  ],
  [/\|\|\s*(?:true|:)|\bset\s+\+e\b/, 'it would ignore a failing command'],
  [/self-hosted/, 'a self-hosted runner keeps state between runs'],
];

function forbiddenProblems(lines) {
  const problems = [];
  lines.forEach((line, i) => {
    if (!meaningful(line)) return;
    for (const [pattern, reason] of FORBIDDEN) {
      if (pattern.test(line)) {
        problems.push(`${JOURNEYS_PATH}:${i + 1} has ${show(line.trim())}: ${reason}`);
      }
    }
  });
  return problems;
}

function exactProblems(top, key, expected, message) {
  const found = get(top, key);
  if (found && found.parsed.value === '' && isDeepStrictEqual(bodyLines(found), expected))
    return [];
  return [`${message} (found ${show(found ? bodyLines(found) : null)})`];
}

/** `on:` is exactly a manual dispatch and one nightly cron, never any other event. */
function triggerProblems(top) {
  const on = get(top, 'on');
  if (!on) return [];
  const where = `${JOURNEYS_PATH} on`;
  if (on.parsed.value !== '')
    return [`${where} must be a block mapping, not ${show(on.parsed.value)}`];
  const events = block(on.body, 2);
  const problems = keyProblems(where, events, ['schedule', 'workflow_dispatch']);
  const schedule = get(events, 'schedule');
  const lines = schedule ? bodyLines(schedule) : [];
  if (schedule && (schedule.parsed.value !== '' || lines.length !== 1 || !CRON.test(lines[0]))) {
    problems.push(`${where}.schedule must be exactly one cron entry (found ${show(lines)})`);
  }
  const dispatch = get(events, 'workflow_dispatch');
  if (dispatch && (dispatch.parsed.value !== '' || bodyLines(dispatch).length)) {
    problems.push(`${where}.workflow_dispatch must take no inputs and no value`);
  }
  return problems;
}

function runnerProblems(where, keys) {
  const problems = [];
  const value = (key) => get(keys, key)?.parsed.value;
  if (value('runs-on') !== 'ubuntu-latest') {
    problems.push(
      `${where}.runs-on is ${show(value('runs-on'))}, not ubuntu-latest, a fresh GitHub-hosted runner`,
    );
  }
  const minutes = value('timeout-minutes');
  if (
    !/^\d+$/.test(minutes ?? '') ||
    Number(minutes) < 1 ||
    Number(minutes) > JOURNEYS_MAX_MINUTES
  ) {
    problems.push(
      `${where}.timeout-minutes is ${show(minutes)}; it must be a whole number from 1 to ${JOURNEYS_MAX_MINUTES}`,
    );
  }
  return problems;
}

function stepProblems(lines) {
  const where = `${JOURNEYS_PATH} jobs.${JOURNEYS_JOB}`;
  const { steps, problems } = stepItems(lines, `${where}.steps`);
  if (steps.length === 0)
    problems.push(`${where}.steps holds no step; a job that does nothing proves nothing`);
  steps.forEach((fields, i) => {
    const at = `${where} step ${i + 1}`;
    const { step, problems: found } = readStep(fields, at, { blockRun: true });
    problems.push(...found);
    for (const key of Object.keys(step).filter((key) => !STEP_KEYS.includes(key))) {
      problems.push(`${at} sets ${key}; only ${STEP_KEYS.join(', ')} are allowed`);
    }
    if (step.shell !== undefined && step.shell !== 'bash') {
      problems.push(`${at} sets shell to ${show(step.shell)}; only bash is allowed`);
    }
    const script = typeof step.run === 'string' ? [step.run] : (step.run?.lines ?? []);
    if (script.some((line) => line.includes('${{'))) {
      problems.push(
        `${at} puts an expression in run, where GitHub would paste it into the script before it runs`,
      );
    }
    for (const [key, value] of Object.entries(step.with ?? {})) {
      const text = typeof value === 'string' ? value : (value?.lines ?? []).join('\n');
      const artifactName = key === 'name' && /^actions\/upload-artifact@/.test(step.uses ?? '');
      if (text.includes('${{') && !artifactName) {
        problems.push(
          `${at} puts an expression in with.${key}, which an action may run as a script or pass to a shell`,
        );
      }
    }
    if (
      step.with?.['persist-credentials'] !== 'false' &&
      /^actions\/checkout@/.test(step.uses ?? '')
    ) {
      problems.push(`${at} must set persist-credentials: false on checkout`);
    }
    if (typeof step.uses !== 'string') return;
    if (!PINNED.test(step.uses)) {
      problems.push(`${at} uses ${show(step.uses)}, which is not pinned to a full commit SHA`);
    } else if (!JOURNEYS_ACTIONS.includes(step.uses)) {
      problems.push(`${at} uses ${show(step.uses)}, not a reviewed action`);
    }
  });
  return problems;
}

function jobProblems(top) {
  const jobs = get(top, 'jobs');
  if (!jobs) return [];
  if (jobs.parsed.value) return [`${JOURNEYS_PATH} jobs must be a block mapping`];
  const named = block(jobs.body, 2);
  const problems = keyProblems(`${JOURNEYS_PATH} jobs`, named, [JOURNEYS_JOB]);
  const found = get(named, JOURNEYS_JOB);
  if (!found) return problems;
  const where = `${JOURNEYS_PATH} jobs.${JOURNEYS_JOB}`;
  if (found.parsed.value) return [...problems, `${where} must be a block mapping`];
  const keys = block(found.body, 4);
  problems.push(...keyProblems(where, keys, JOB_KEYS), ...runnerProblems(where, keys));
  const env = get(keys, 'env');
  if (env && bodyLines(env).some((line) => line.includes('${{'))) {
    problems.push(`${where}.env holds an expression; its values are fixed text`);
  }
  const steps = get(keys, 'steps');
  if (steps) problems.push(...stepProblems(steps.body));
  return problems;
}

/** Every way journeys.yml differs from what was reviewed; nothing when it is absent, since it is optional. */
export function journeysWorkflowProblems(text) {
  if (text === null) return [];
  const lines = linesOf(text);
  const top = block(lines, 0);
  const problems = [
    ...characterProblems(JOURNEYS_PATH, text),
    ...forbiddenProblems(lines),
    ...keyProblems(`${JOURNEYS_PATH} top level`, top, TOP_KEYS),
    ...triggerProblems(top),
    ...exactProblems(
      top,
      'permissions',
      PERMISSIONS,
      `${JOURNEYS_PATH} permissions must be only contents: read`,
    ),
    ...exactProblems(
      top,
      'concurrency',
      CONCURRENCY,
      `${JOURNEYS_PATH} concurrency must be exactly ${show(CONCURRENCY)}`,
    ),
    ...jobProblems(top),
  ];
  if (!get(top, 'name')?.parsed.value) problems.push(`${JOURNEYS_PATH} has no workflow name`);
  return problems;
}
