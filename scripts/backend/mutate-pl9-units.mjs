import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from './local-stack.mjs';

// Mutation checks for PL-9's database-free guards: each breaks one guard in a throwaway copy of the sources and requires the
// unit tests to fail. The working tree is only read. Usage: node scripts/backend/mutate-pl9-units.mjs

const LOG = 'supabase/functions/_shared/log.ts';
const OPS = 'scripts/backend/ops-alerts.mjs';
const MON = 'supabase/functions/_shared/monitoring.ts';
const REPLAY = 'scripts/backend/replay-pl9.mjs';
const RULES = 'docs/operations/alert-rules.json';
const WORKER = 'supabase/functions/worker-v1/index.ts';
const TESTS = ['function-logs', 'ops-alerts', 'server-monitoring', 'replay-pl9'].map(
  (name) => `scripts/backend/${name}.test.mjs`,
);
const COPIED_DIRS = [
  'scripts/backend',
  'supabase/functions',
  'supabase/migrations',
  'docs/operations',
];
const COPIED_FILES = ['package.json', 'supabase/config.toml', 'supabase/seed.sql'];

/** [what breaks, file, text to find, text to put] */
const MUTANTS = [
  [
    'unknown fields reach the line',
    LOG,
    'time: new Date(now()).toISOString(),',
    '...fields, time: new Date(now()).toISOString(),',
  ],
  [
    'request ID not checked',
    LOG,
    'requestId: id(fields.requestId),',
    'requestId: fields.requestId,',
  ],
  [
    'operation ID not checked',
    LOG,
    'operationId: id(fields.operationId),',
    'operationId: fields.operationId,',
  ],
  [
    'any caller request ID accepted',
    LOG,
    "id(request.headers.get('x-request-id')) ??",
    "request.headers.get('x-request-id') ??",
  ],
  [
    'code not checked',
    LOG,
    "typeof code === 'string' && CODE.test(code) ? code : undefined",
    'code',
  ],
  [
    'outcome not checked',
    LOG,
    'outcome: outcome && OUTCOMES.has(outcome) ? outcome : undefined,',
    'outcome,',
  ],
  [
    'response does not name the request',
    LOG,
    "response.headers.set('x-request-id', requestId);",
    '',
  ],
  [
    'uncaught error text returned',
    LOG,
    "message: 'Something went wrong; try again'",
    'message: String(error)',
  ],
  ['refusal code not logged', LOG, 'code = await refusalCode(response);', ''],
  ['worker job lines lose their wiring', WORKER, 'store, report, log }', 'store, report }'],
  [
    'threshold is inclusive',
    OPS,
    "return value > rule.above ? 'firing' : 'ok';",
    "return value >= rule.above ? 'firing' : 'ok';",
  ],
  [
    'a missing backup reads as fine',
    OPS,
    "return rule.onNull === 'fire' ? 'firing' : 'ok';",
    "return 'ok';",
  ],
  [
    'an absent signal reads as fine',
    OPS,
    "if (!Number.isFinite(value)) return 'no_data';",
    "if (!Number.isFinite(value)) return 'ok';",
  ],
  [
    'no_data is not sent',
    OPS,
    "results.filter((r) => r.state !== 'ok')",
    "results.filter((r) => r.state === 'firing')",
  ],
  [
    'any sink address accepted',
    OPS,
    "if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname)))",
    'if (false)',
  ],
  ['an undelivered alert is swallowed', OPS, 'if (failed.length) throw', 'if (false) throw'],
  ['model calls counted in the API p95', OPS, '!NOT_TIMED.has(entry.fn) && ', ''],
  [
    'a ratio from too few requests',
    OPS,
    'answered.length >= minRequests ||',
    'answered.length >= 0 ||',
  ],
  ['many failures among few requests ignored', OPS, '|| failed >= minFailures', ''],
  ['no request lines read as healthy', OPS, '...(answered.length && {', '...(true && {'],
  ['the window is ignored', OPS, 'Date.parse(entry.time) > from', 'true'],
  ['a rule without a threshold passes', OPS, 'Number.isFinite(rule.above) ? [] :', 'true ? [] :'],
  [
    'a duplicate rule passes',
    OPS,
    'rules.findIndex((other) => other.id === rule.id) === index',
    'true',
  ],
  ['phone numbers kept', MON, "'[phone]'", "'$&'"],
  ['push tokens kept', MON, '[/Expo(?:nent)?PushToken', '[/NoSuchToken'],
  [
    'flags switched on the shared stack',
    REPLAY,
    "apiUrl !== LOCAL_API_URL || env.GITHUB_ACTIONS === 'true';",
    'true;',
  ],
  ['a stray console call in a function', WORKER, 'Deno.serve(', "console?.log('x');\nDeno.serve("],
  ['a signal loses its rule', RULES, '"receipts.series_with_gaps"', '"receipts.other"'],
];

const copy = mkdtempSync(join(tmpdir(), 'fitlog-pl9-mutants-'));
try {
  for (const path of [...COPIED_DIRS, ...COPIED_FILES])
    cpSync(join(REPO_ROOT, path), join(copy, path), { recursive: true });
  const run = () =>
    spawnSync(process.execPath, ['--test', ...TESTS], { cwd: copy, encoding: 'utf8' });
  const base = run();
  if (base.status !== 0) throw new Error(`the copy fails unmutated:\n${base.stdout}`);
  let caught = 0;
  for (const [why, file, find, put] of MUTANTS) {
    const path = join(copy, file);
    const source = readFileSync(path, 'utf8');
    if (!source.includes(find)) {
      process.stdout.write(`NOT APPLIED  ${why}\n`);
      continue;
    }
    writeFileSync(
      path,
      source.replace(find, () => put),
    );
    const result = run();
    writeFileSync(path, source);
    const failing = /^\s*not ok \d+ - (.*)$/m.exec(result.stdout)?.[1] ?? '';
    if (result.status !== 0) caught += 1;
    process.stdout.write(`${result.status !== 0 ? 'caught  ' : 'SURVIVED'}  ${why}  ${failing}\n`);
  }
  process.stdout.write(`\n${caught}/${MUTANTS.length} caught\n`);
  process.exitCode = caught === MUTANTS.length ? 0 : 1;
} finally {
  rmSync(copy, { recursive: true, force: true });
}
