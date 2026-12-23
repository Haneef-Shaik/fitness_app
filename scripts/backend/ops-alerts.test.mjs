import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { evaluate, loadRules, notify, ruleProblems, signalsFromLogs } from './ops-alerts.mjs';
import { startSink } from './ops-sink.mjs';

// PL-9 box 1 (PRD 23.2): the checked-in alert rules, how they are evaluated, and that one is delivered to a test sink.
// And box 3: the runbook answers every alert and every incident the card names.

const rules = loadRules();
const RUNBOOK = readFileSync(join(REPO_ROOT, 'docs/operations/RUNBOOK.md'), 'utf8');
const MIGRATION = readFileSync(
  join(REPO_ROOT, 'supabase/migrations/20270109090000_pl9_flags_signals.sql'),
  'utf8',
);
const rule = (id) => rules.rules.find((r) => r.id === id);
const stateOf = (signals, id) => evaluate(rules, signals).find((r) => r.id === id).state;
const anchor = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .trim()
    .replace(/ /g, '-');
const ANCHORS = new Set([...RUNBOOK.matchAll(/^#{2,3} (.+)$/gm)].map((m) => anchor(m[1])));

/** The signals the card and PRD 23.2 name, and the rule or rules that watch each. */
const REQUIRED = {
  errors: ['api-error-rate'],
  latency: ['api-latency-p95'],
  'outbox age': ['outbox-age', 'push-queue-age'],
  'queued and rejected writes': ['writes-rejected'],
  'job failures': ['job-failures', 'job-queue-age'],
  'AI duration and cost': [
    'ai-spend-day',
    'ai-spend-month',
    'ai-duration',
    'ai-stuck',
    'ai-failures',
  ],
  'webhook lag': ['webhook-lag'],
  'message reconciliation and cost': ['message-held', 'message-queue-age', 'message-cost'],
  'receipt numbering': ['receipt-gaps'],
  'deletion and export deadlines': ['deadline-missed', 'deadline-near', 'lifecycle-alerts'],
  'backup success': ['backup-stale'],
};

test('every signal the card names has a rule, and every rule is one of them', () => {
  const named = Object.values(REQUIRED).flat();
  for (const id of named) assert.ok(rule(id), `no rule ${id}`);
  assert.deepEqual(rules.rules.map((r) => r.id).sort(), [...named].sort());
});

test('every rule has a threshold, a route that exists and a runbook section that exists', () => {
  assert.deepEqual(ruleProblems(rules), []);
  for (const r of rules.rules) {
    assert.ok(Number.isFinite(r.above), r.id);
    assert.ok(rules.routes[r.route], `${r.id}: route ${r.route}`);
    assert.ok(ANCHORS.has(r.runbook), `${r.id}: no runbook section #${r.runbook}`);
  }
});

test('a rule with a missing threshold, an unknown route or a repeated id is a problem', () => {
  const bad = {
    routes: rules.routes,
    rules: [
      { ...rule('receipt-gaps'), above: undefined },
      { ...rule('receipt-gaps'), route: 'nobody' },
    ],
  };
  const problems = ruleProblems(bad).join('; ');
  assert.match(problems, /threshold/);
  assert.match(problems, /route/);
  assert.match(problems, /twice/);
});

test('every database signal a rule reads is one private.ops_signals answers', () => {
  for (const r of rules.rules.filter((x) => x.source === 'database'))
    assert.ok(MIGRATION.includes(`'${r.signal}',`), `${r.id}: ${r.signal} is not in the signals`);
});

test('a rule fires only above its threshold; nothing to measure is quiet; a missing signal is said', () => {
  assert.equal(stateOf({ 'ai.failed_1h': 2 }, 'ai-failures'), 'ok');
  assert.equal(stateOf({ 'ai.failed_1h': 3 }, 'ai-failures'), 'firing');
  assert.equal(stateOf({ 'receipts.series_with_gaps': 0 }, 'receipt-gaps'), 'ok');
  assert.equal(stateOf({ 'receipts.series_with_gaps': 1 }, 'receipt-gaps'), 'firing');
  assert.equal(stateOf({ 'jobs.oldest_due_seconds': null }, 'job-queue-age'), 'ok');
  assert.equal(stateOf({}, 'job-queue-age'), 'no_data');
  assert.equal(stateOf({ 'jobs.oldest_due_seconds': 'soon' }, 'job-queue-age'), 'no_data');
});

test('a backup that never reported is an alert, not silence', () => {
  assert.equal(stateOf({ 'backup.age_seconds': null }, 'backup-stale'), 'firing');
  assert.equal(stateOf({ 'backup.age_seconds': 3600 }, 'backup-stale'), 'ok');
  assert.equal(stateOf({ 'backup.age_seconds': 100_000 }, 'backup-stale'), 'firing');
});

const line = (status, durationMs, fn = 'push-dispatch-v1', event = 'request') =>
  JSON.stringify({ time: '2026-12-23T10:00:00.000Z', fn, event, status, durationMs });

test('the error rate and the p95 come from the request log lines', () => {
  const lines = [
    ...Array.from({ length: 18 }, () => line(200, 40)),
    line(503, 900),
    line(500, 1200),
    line(200, 90_000, 'worker-v1'),
    line(200, 5, 'worker-v1', 'ai.job'),
    'booted',
  ];
  const signals = signalsFromLogs(lines);
  // 2 of the 21 requests failed; the worker's time is AI time, which the latency budget leaves out.
  assert.equal(signals['api.error_rate'], 0.0952);
  assert.equal(signals['api.p95_ms'], 900);
  assert.equal(stateOf(signals, 'api-error-rate'), 'firing');
  assert.equal(stateOf(signals, 'api-latency-p95'), 'firing');
});

test('too few requests measure nothing', () => {
  const signals = signalsFromLogs([line(500, 10)]);
  assert.deepEqual(signals, { 'api.error_rate': null, 'api.p95_ms': null });
});

test('a firing rule and a missing signal reach the sink of their route; a quiet rule sends nothing', async () => {
  const sink = await startSink();
  try {
    const results = evaluate(rules, { 'ai.failed_1h': 5, 'receipts.series_with_gaps': 0 });
    const sent = await notify(
      results.filter((r) => ['ai-failures', 'receipt-gaps', 'job-queue-age'].includes(r.id)),
      { sinks: { page: `${sink.url}/page`, ticket: `${sink.url}/ticket` }, at: new Date(0) },
    );
    assert.equal(sent.length, 2);
    const page = sink.received.find((r) => r.path === '/page');
    assert.deepEqual(sink.received.map((r) => [r.path, r.body.id, r.body.state]).sort(), [
      ['/page', 'ai-failures', 'firing'],
      ['/ticket', 'job-queue-age', 'no_data'],
    ]);
    assert.deepEqual(
      [page.body.value, page.body.above, page.body.runbook],
      [5, 2, rule('ai-failures').runbook],
    );
  } finally {
    await sink.close();
  }
});

test('an alert is never posted to a plain HTTP address outside this machine, and a failed delivery is loud', async () => {
  const results = evaluate(rules, { 'ai.failed_1h': 5 }).filter((r) => r.id === 'ai-failures');
  await assert.rejects(notify(results, { sinks: { page: 'http://alerts.example.com' } }), /https/);
  await assert.rejects(notify(results, { sinks: {} }), /no sink/);
  await assert.rejects(
    notify(results, {
      sinks: { page: 'http://127.0.0.1:9/x' },
      fetchImpl: async () => new Response('', { status: 500 }),
    }),
    /HTTP 500/,
  );
});

test('the runbook covers each incident the card names', () => {
  for (const heading of [
    'provider-outage',
    'tenant-leak',
    'billing-mismatch',
    'failed-deletion',
    'backup-restore',
    'incident-or-breach',
    'feature-flags',
  ])
    assert.ok(ANCHORS.has(heading), `no section #${heading}`);
});
