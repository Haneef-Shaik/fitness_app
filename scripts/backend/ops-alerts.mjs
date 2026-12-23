import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gymTarget } from './gym-harness.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';

// PL-9 (PRD 23.2): evaluates the checked-in alert rules (docs/operations/alert-rules.json) against the signals, and posts what
// fires to the route's sink. The signals come from public.ops_signals_v1 (source `database`), from the Edge Functions' own
// log lines (`function_logs`) and, once a monitoring service is wired (OW-19), from the hosted API logs (`platform_logs`).
// A signal that is absent is `no_data` and is reported, never read as healthy. Usage:
//   node scripts/backend/ops-alerts.mjs --page <url> --ticket <url> [--signals <file.json>] [--logs <file>] [--local]
// `--local` reads the signals from the local stack. Exit 0: nothing fires. 1: something fires. 2: it could not be checked or
// an alert could not be delivered.

export const RULES_PATH = join(REPO_ROOT, 'docs/operations/alert-rules.json');
export const loadRules = (path = RULES_PATH) => JSON.parse(readFileSync(path, 'utf8'));

const FIELDS = ['id', 'signal', 'source', 'window', 'route', 'runbook', 'summary'];

/** What is wrong with a rules file; empty when nothing is. */
export function ruleProblems({ routes = {}, rules = [] }) {
  return rules.flatMap((rule, index) => [
    ...FIELDS.filter((field) => !rule[field]).map((field) => `${rule.id}: no ${field}`),
    ...(Number.isFinite(rule.above) ? [] : [`${rule.id}: no numeric threshold`]),
    ...(routes[rule.route] ? [] : [`${rule.id}: unknown route ${rule.route}`]),
    ...(rules.findIndex((other) => other.id === rule.id) === index
      ? []
      : [`${rule.id}: listed twice`]),
  ]);
}

function stateOf(rule, value) {
  if (value === null) return rule.onNull === 'fire' ? 'firing' : 'ok';
  if (!Number.isFinite(value)) return 'no_data';
  return value > rule.above ? 'firing' : 'ok';
}

/** Each rule with the value it read and its state: `firing`, `ok` or `no_data`. */
export const evaluate = ({ rules }, signals) =>
  rules.map((rule) => ({
    ...rule,
    value: signals[rule.signal],
    state: stateOf(rule, signals[rule.signal]),
  }));

/** Functions whose time is a model call or a file, which the 300 ms budget leaves out (PRD 23.1). */
const NOT_TIMED = new Set(['worker-v1', 'ai-check-v1', 'personal-image-url-v1']);
const request = (line) => {
  try {
    const parsed = JSON.parse(line);
    return parsed?.event === 'request' ? parsed : null;
  } catch {
    return null;
  }
};

const minutes = (window) => Number(/^(\d+)m$/.exec(window)?.[1]);

/**
 * The error rate and p95 of the `request` log lines, each over its rule's window ending at `now`. A signal is left out (so
 * `no_data`) when there is no request line in its window. It is null when there are too few for a ratio to mean anything,
 * unless `minFailures` of them already failed.
 */
export function signalsFromLogs(
  lines,
  { minRequests = 20, minFailures = 3, now = Date.now(), rules = loadRules().rules } = {},
) {
  const requests = lines.map(request).filter(Boolean);
  const within = (signal) => {
    const from = now - minutes(rules.find((rule) => rule.signal === signal).window) * 60_000;
    return requests.filter((entry) => Date.parse(entry.time) > from);
  };
  const answered = within('api.error_rate');
  const failed = answered.filter((entry) => entry.status >= 500).length;
  const timed = within('api.p95_ms');
  const times = timed
    .filter((entry) => !NOT_TIMED.has(entry.fn) && Number.isFinite(entry.durationMs))
    .map((entry) => entry.durationMs)
    .sort((a, b) => a - b);
  const enough = answered.length >= minRequests || failed >= minFailures;
  return {
    ...(answered.length && {
      'api.error_rate': enough ? Math.round((failed / answered.length) * 10_000) / 10_000 : null,
    }),
    ...(timed.length && {
      'api.p95_ms': times.length < minRequests ? null : times[Math.ceil(times.length * 0.95) - 1],
    }),
  };
}

const SINK_TIMEOUT_MS = 10_000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
function checkedSink(sinks, route) {
  if (!sinks[route]) throw new Error(`no sink for route ${route}`);
  const url = new URL(sinks[route]);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname)))
    throw new Error(`the sink of route ${route} must be https (or http on this machine)`);
  return url;
}

/**
 * Posts every firing rule to its route's sink and every `no_data` one to `ticket`. All are tried; any that could not be
 * delivered makes it throw. Returns what was sent.
 */
export async function notify(results, { sinks, fetchImpl = fetch, at = new Date() }) {
  const sent = [];
  const failed = [];
  for (const result of results.filter((r) => r.state !== 'ok')) {
    const route = result.state === 'firing' ? result.route : 'ticket';
    const { id, state, value = null, above, summary, runbook } = result;
    const alert = { id, state, route, value, above, summary, runbook, at: at.toISOString() };
    try {
      const response = await fetchImpl(checkedSink(sinks, route), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(alert),
        // One sink that never answers must not hold up the rest.
        signal: AbortSignal.timeout(SINK_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      sent.push(alert);
    } catch (error) {
      failed.push(`${id}: ${error.message}`);
    }
  }
  if (failed.length) throw new Error(`alerts not delivered: ${failed.join('; ')}`);
  return sent;
}

/** `public.ops_signals_v1` on a checked loopback stack. The service key is read from `supabase status` and never printed. */
export async function localSignals(argv = []) {
  const target = await gymTarget(argv);
  const response = await fetch(`${target.API_URL}/rest/v1/rpc/ops_signals_v1`, {
    method: 'POST',
    headers: {
      apikey: target.SECRET_KEY,
      authorization: `Bearer ${target.SECRET_KEY}`,
      'content-type': 'application/json',
    },
    body: '{}',
  });
  if (!response.ok) throw new Error(`ops_signals_v1 answered HTTP ${response.status}`);
  return response.json();
}

async function main(argv) {
  const option = (name) => {
    const at = argv.indexOf(name);
    return at < 0 ? undefined : argv[at + 1];
  };
  const signals = {
    ...(argv.includes('--local') ? await localSignals() : {}),
    ...(option('--signals') ? JSON.parse(readFileSync(option('--signals'), 'utf8')) : {}),
    ...(option('--logs')
      ? signalsFromLogs(readFileSync(option('--logs'), 'utf8').split('\n'))
      : {}),
  };
  const rules = loadRules();
  const problems = ruleProblems(rules);
  if (problems.length) throw new Error(problems.join('; '));
  const results = evaluate(rules, signals);
  for (const { state, id, value, above } of results)
    process.stdout.write(`${state.padEnd(7)} ${id} value=${value ?? '-'} threshold=${above}\n`);
  await notify(results, { sinks: { page: option('--page'), ticket: option('--ticket') } });
  return results.some((r) => r.state === 'firing') ? 1 : 0;
}

if (invokedDirectly(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    return 2;
  });
}
