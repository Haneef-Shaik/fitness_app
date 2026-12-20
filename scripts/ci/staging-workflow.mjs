import { isDeepStrictEqual } from 'node:util';
import {
  block,
  bodyLines,
  characterProblems,
  entry,
  get,
  keyProblems,
  linesOf,
  meaningful,
  readStep,
  show,
  stepItems,
} from './workflow-text.mjs';

// PL-2 box 1 (lane S1). The staging deploy workflow is the second optional, non-required workflow the guard admits. A required
// check is matched by its job name, so it may never stand in for or block one: it runs only on a push to main that touches the
// backend, or on demand (never on a pull request), its job id is never `check`, `backend` or `ci-guard` and takes no display
// name, its permissions are read-only, every action is one reviewed commit.
// What it adds, because it holds secrets:
//   - the only secrets it may read are the four staging ones below, only as a step's own `env:` value written exactly as
//     `${{ secrets.NAME }}` under the same NAME, and only in a step whose whole `run` is one reviewed command from
//     scripts/staging, so no install step, no inline script and no other action can see one;
//   - the public build values come from `vars.`, from a short list;
//   - it runs in the `staging` environment and no line of it may name the production project, a production key or a
//     production environment, so a copy of it cannot be pointed at production without a reviewed change to this file.
// It reads text and never runs it. What the reviewed scripts do is trusted to review, as for the required workflows.

export const STAGING_PATH = '.github/workflows/staging-deploy.yml';
export const STAGING_JOB = 'staging';
export const STAGING_MAX_MINUTES = 45;
const TOP_KEYS = ['name', 'on', 'permissions', 'concurrency', 'jobs'];
const JOB_KEYS = ['runs-on', 'timeout-minutes', 'if', 'environment', 'env', 'steps'];
const JOB_IF = "github.ref == 'refs/heads/main'";
const STEP_KEYS = ['name', 'id', 'uses', 'with', 'run', 'shell', 'if', 'env'];
const PERMISSIONS = ['  contents: read'];
const CONCURRENCY = ['  group: staging-deploy', '  cancel-in-progress: false'];
const PUSH = [
  '    branches: [main]',
  '    paths:',
  "      - 'supabase/**'",
  "      - 'scripts/staging/**'",
  "      - '.github/workflows/staging-deploy.yml'",
];
const JOB_ENV = ["      CI: '1'", "      EXPO_NO_TELEMETRY: '1'"];
const PINNED = /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/;
export const STAGING_ACTIONS = Object.freeze([
  'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
  'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
  'pnpm/action-setup@0977fd99725f1db4007ccb2928dbb4e90d06cc86',
  'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
]);
export const STAGING_SECRETS = Object.freeze([
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
  'SENTRY_DSN_SERVER',
]);
export const STAGING_VARS = Object.freeze([
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_SENTRY_DSN',
]);
/** The only commands a step that reads a secret may run. */
export const SECRET_COMMANDS = Object.freeze([
  'node scripts/staging/deploy.mjs --record staging-deploy.json',
  'node scripts/staging/auth-settings.mjs',
  'node scripts/staging/scan-staging-bundle.mjs apps/mobile/dist/staging-bundle',
]);
const FORBIDDEN = [
  [/continue-on-error/, 'continue-on-error lets a failing step or job pass'],
  [/\bGITHUB_ENV\b/, 'a step could rewrite the environment that later steps trust'],
  [/github\.token|\bGITHUB_TOKEN\b/, 'this job needs no token beyond the checkout'],
  [
    /pull_request|workflow_run/,
    'these events run on code the change controls, with access to the staging secrets',
  ],
  [/\|\|\s*(?:true|:)|\bset\s+\+e\b/, 'it would ignore a failing command'],
  [/self-hosted/, 'a self-hosted runner keeps state between runs'],
  [/production/i, 'this workflow deploys staging only and may not name production'],
  [
    /\bsecrets\s*(?:\.|\[)\s*(?!(?:SUPABASE_ACCESS_TOKEN|SUPABASE_STAGING_PROJECT_REF|SUPABASE_STAGING_DB_PASSWORD|SENTRY_DSN_SERVER)\b)/,
    'a secret that is not one of the four staging ones',
  ],
  [
    /toJSON\s*\(\s*(?:secrets|vars|github)\b|\bsecrets\s*\}\}/,
    'it would hand every secret to a step',
  ],
];

function forbiddenProblems(lines) {
  const problems = [];
  lines.forEach((line, i) => {
    if (!meaningful(line)) return;
    for (const [pattern, reason] of FORBIDDEN) {
      if (pattern.test(line))
        problems.push(`${STAGING_PATH}:${i + 1} has ${show(line.trim())}: ${reason}`);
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

/** `on:` is a push to main with the reviewed paths, and a manual dispatch, never another event. */
function triggerProblems(top) {
  const on = get(top, 'on');
  if (!on) return [];
  const where = `${STAGING_PATH} on`;
  if (on.parsed.value !== '')
    return [`${where} must be a block mapping, not ${show(on.parsed.value)}`];
  const events = block(on.body, 2);
  const problems = keyProblems(where, events, ['push', 'workflow_dispatch']);
  const push = get(events, 'push');
  if (push && (push.parsed.value !== '' || !isDeepStrictEqual(bodyLines(push), PUSH))) {
    problems.push(`${where}.push must be exactly ${show(PUSH)} (found ${show(bodyLines(push))})`);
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
    Number(minutes) > STAGING_MAX_MINUTES
  ) {
    problems.push(
      `${where}.timeout-minutes is ${show(minutes)}; it must be a whole number from 1 to ${STAGING_MAX_MINUTES}`,
    );
  }
  if (value('if') !== JOB_IF) {
    problems.push(`${where}.if is ${show(value('if'))}; it must be exactly ${show(JOB_IF)}`);
  }
  if (value('environment') !== 'staging') {
    problems.push(
      `${where}.environment is ${show(value('environment'))}; it must be exactly staging`,
    );
  }
  return problems;
}

/** A step's `env:` block taken out of its fields, so readStep sees the rest; returns the pairs and what is left. */
function splitEnv(fields) {
  const env = [];
  const rest = [];
  let inside = false;
  for (const field of fields) {
    if (field.depth === 8) inside = field.content === 'env:';
    if (inside && field.depth > 8) env.push(field);
    else if (!(inside && field.depth === 8)) rest.push(field);
  }
  const has = fields.some((field) => field.depth === 8 && field.content === 'env:');
  return { has, env, rest };
}

function envProblems(at, env, secretsUsed) {
  const problems = [];
  const names = new Set();
  for (const { depth, content } of env) {
    const parsed = entry(content);
    if (depth !== 10 || !parsed) {
      problems.push(
        `${at} has ${show(content)} in env where a "NAME: value" line at the step's env indentation was expected`,
      );
      continue;
    }
    if (names.has(parsed.key)) problems.push(`${at} sets env.${parsed.key} twice`);
    names.add(parsed.key);
    const secret = /^\$\{\{ secrets\.([A-Z_]+) \}\}$/.exec(parsed.value);
    const variable = /^\$\{\{ vars\.([A-Z_]+) \}\}$/.exec(parsed.value);
    if (secret) {
      secretsUsed.push(secret[1]);
      if (!STAGING_SECRETS.includes(secret[1]))
        problems.push(
          `${at} env.${parsed.key} reads secret ${secret[1]}, not one of the staging secrets`,
        );
      if (secret[1] !== parsed.key)
        problems.push(`${at} env.${parsed.key} must be the secret of the same name`);
    } else if (variable) {
      if (!STAGING_VARS.includes(variable[1]))
        problems.push(
          `${at} env.${parsed.key} reads variable ${variable[1]}, not a reviewed public value`,
        );
      if (variable[1] !== parsed.key)
        problems.push(`${at} env.${parsed.key} must be the variable of the same name`);
    } else if (parsed.value.includes('${{')) {
      problems.push(
        `${at} env.${parsed.key} holds an expression other than one secret or variable of the same name`,
      );
    }
  }
  return problems;
}

function stepProblems(lines) {
  const where = `${STAGING_PATH} jobs.${STAGING_JOB}`;
  const { steps, problems } = stepItems(lines, `${where}.steps`);
  if (steps.length === 0)
    problems.push(`${where}.steps holds no step; a job that does nothing proves nothing`);
  steps.forEach((fields, i) => {
    const at = `${where} step ${i + 1}`;
    const { env, rest } = splitEnv(fields);
    const secretsUsed = [];
    problems.push(...envProblems(at, env, secretsUsed));
    const { step, problems: found } = readStep(rest, at, { blockRun: false });
    problems.push(...found);
    for (const key of Object.keys(step).filter((key) => !STEP_KEYS.includes(key))) {
      problems.push(`${at} sets ${key}; only ${STEP_KEYS.join(', ')} are allowed`);
    }
    if (step.shell !== undefined && step.shell !== 'bash')
      problems.push(`${at} sets shell to ${show(step.shell)}; only bash is allowed`);
    const run = step.run;
    if (typeof run === 'string' && run.includes('${{')) {
      problems.push(
        `${at} puts an expression in run, where GitHub would paste it into the script before it runs`,
      );
    }
    if (secretsUsed.length && !SECRET_COMMANDS.includes(run)) {
      problems.push(
        `${at} reads a secret but runs ${show(run)}; a step with a secret may run only ${SECRET_COMMANDS.join(' or ')}`,
      );
    }
    if (secretsUsed.length && typeof step.uses === 'string')
      problems.push(`${at} gives a secret to an action; only reviewed scripts may read one`);
    for (const [key, value] of Object.entries(step.with ?? {})) {
      const text = typeof value === 'string' ? value : '';
      if (text.includes('${{'))
        problems.push(
          `${at} puts an expression in with.${key}, which an action may run as a script or pass to a shell`,
        );
    }
    if (
      step.with?.['persist-credentials'] !== 'false' &&
      /^actions\/checkout@/.test(step.uses ?? '')
    ) {
      problems.push(`${at} must set persist-credentials: false on checkout`);
    }
    if (typeof step.uses !== 'string') return;
    if (!PINNED.test(step.uses))
      problems.push(`${at} uses ${show(step.uses)}, which is not pinned to a full commit SHA`);
    else if (!STAGING_ACTIONS.includes(step.uses))
      problems.push(`${at} uses ${show(step.uses)}, not a reviewed action`);
  });
  return problems;
}

function jobProblems(top) {
  const jobs = get(top, 'jobs');
  if (!jobs) return [];
  if (jobs.parsed.value) return [`${STAGING_PATH} jobs must be a block mapping`];
  const named = block(jobs.body, 2);
  const problems = keyProblems(`${STAGING_PATH} jobs`, named, [STAGING_JOB]);
  const found = get(named, STAGING_JOB);
  if (!found) return problems;
  const where = `${STAGING_PATH} jobs.${STAGING_JOB}`;
  if (found.parsed.value) return [...problems, `${where} must be a block mapping`];
  const keys = block(found.body, 4);
  problems.push(...keyProblems(where, keys, JOB_KEYS), ...runnerProblems(where, keys));
  const env = get(keys, 'env');
  if (env && !isDeepStrictEqual(bodyLines(env), JOB_ENV)) {
    problems.push(
      `${where}.env must be exactly ${show(JOB_ENV)}: fixed text, no secret at job level (found ${show(bodyLines(env))})`,
    );
  }
  const steps = get(keys, 'steps');
  if (steps) problems.push(...stepProblems(steps.body));
  return problems;
}

/** Every way staging-deploy.yml differs from what was reviewed; nothing when it is absent, since it is optional. */
export function stagingWorkflowProblems(text) {
  if (text === null) return [];
  const lines = linesOf(text);
  const top = block(lines, 0);
  const problems = [
    ...characterProblems(STAGING_PATH, text),
    ...forbiddenProblems(lines),
    ...keyProblems(`${STAGING_PATH} top level`, top, TOP_KEYS),
    ...triggerProblems(top),
    ...exactProblems(
      top,
      'permissions',
      PERMISSIONS,
      `${STAGING_PATH} permissions must be only contents: read`,
    ),
    ...exactProblems(
      top,
      'concurrency',
      CONCURRENCY,
      `${STAGING_PATH} concurrency must be exactly ${show(CONCURRENCY)}`,
    ),
    ...jobProblems(top),
  ];
  if (!get(top, 'name')?.parsed.value) problems.push(`${STAGING_PATH} has no workflow name`);
  return problems;
}
