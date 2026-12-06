// Mutation check for packages/domain/src/logging.ts (MB-3). Breaks one guard at a time, runs logging.test.ts and
// requires a named test to fail; restores the file byte for byte. Usage: node scripts/quality/mutate-logging-domain.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = `${root}packages/domain/src/logging.ts`;
const original = readFileSync(source, 'utf8');

export const mutants = [
  [
    'superset suggests an exercise that has done its planned sets',
    'if (count >= candidate.planned) continue;',
    '',
  ],
  [
    'superset rests after every exercise of a round',
    'return behind ? 0 : instance.restSeconds;',
    'return instance.restSeconds;',
  ],
  [
    'a spent rest is extended from its old deadline',
    'Number.isFinite(current) ? Math.max(nowMs, current) : nowMs',
    'Number.isFinite(current) ? current : nowMs',
  ],
  [
    'minus 15 can leave a deadline in the past',
    'return next <= nowMs ? null : new Date(next).toISOString();',
    'return new Date(next).toISOString();',
  ],
  [
    'skip keeps the rest',
    'if (seconds === null) return null;',
    'if (seconds === null) return deadline;',
  ],
  [
    'remaining time rounds down',
    'Math.ceil((end - nowMs) / 1000)',
    'Math.floor((end - nowMs) / 1000)',
  ],
  [
    'a fractional rest is accepted',
    '!Number.isInteger(restSeconds) || restSeconds < 0',
    'restSeconds < 0',
  ],
  [
    'the double-tap window is open-ended on the far side',
    'if (gap < 0 || gap >= DOUBLE_TAP_WINDOW_MS) return false;',
    'if (gap < 0 || gap > DOUBLE_TAP_WINDOW_MS) return false;',
  ],
  [
    'a clock that went backwards counts as a double tap',
    'if (gap < 0 || gap >= DOUBLE_TAP_WINDOW_MS) return false;',
    'if (gap >= DOUBLE_TAP_WINDOW_MS) return false;',
  ],
  ['a different note does not break a double tap', "  'notes',\n] as const", ']  as const'],
  [
    'a changed replay is not sent to conflict review',
    "if (message.includes(OPERATION_REUSED_MESSAGE)) return 'conflict';",
    '',
  ],
  [
    'a pending dependency becomes a conflict',
    "if (/dependency pending/i.test(message)) return 'retry';",
    '',
  ],
  [
    'a stale base is not a conflict',
    "if (code === '40001' || code === '23505') return 'conflict';",
    '',
  ],
  [
    'an expired token is discarded as rejected',
    "if (status === 401 || code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303')\n    return 'auth';",
    '',
  ],
  [
    'an inactive account is retried forever',
    "if (code === '42501' || code === 'P0001' || code?.startsWith('22') || code?.startsWith('23'))\n    return 'rejected';",
    '',
  ],
  ['a constraint violation is retried forever', "|| code?.startsWith('23'))", ')'],
  ['an error raised by the function is retried forever', "code === 'P0001' || ", ''],
  ['a missing JWT is rejected instead of pausing sync', "|| code === 'PGRST302'", ''],
  ['a JWT claim error is rejected instead of pausing sync', "|| code === 'PGRST303')", ')'],
  [
    'work is sent under whichever account is signed in',
    "if (code === 'ACCOUNT_CHANGED') return 'auth';",
    '',
  ],
  [
    'an unexpected client error is retried forever',
    "  if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429)\n    return 'rejected';",
    '',
  ],
  ['a rate limit becomes permanent', 'status !== 408 && status !== 429', 'status !== 408'],
  [
    'retry backoff has no cap',
    'Math.min(RETRY_CAP_SECONDS, RETRY_START_SECONDS * 2 ** Math.min(attempts, 20))',
    'RETRY_START_SECONDS * 2 ** Math.min(attempts, 20)',
  ],
  ['retry backoff has no jitter', '0.5 + 0.5 * random', '1'],
];

function run() {
  const out = spawnSync(
    'node',
    ['--import', 'tsx', '--test', `${root}packages/domain/src/logging.test.ts`],
    { cwd: root, encoding: 'utf8' },
  );
  const failed = out.stdout.split('\n').filter((line) => line.startsWith('not ok'));
  return { status: out.status, failed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let survived = 0;
  try {
    for (const [name, from, to] of mutants) {
      if (!original.includes(from)) throw new Error(`mutation target not found: ${name}`);
      writeFileSync(source, original.replace(from, to));
      const { status, failed } = run();
      if (status === 0 || failed.length === 0) {
        survived += 1;
        console.log(`SURVIVED  ${name}`);
      } else
        console.log(`killed    ${name}\n            -> ${failed[0]} (${failed.length} failing)`);
    }
  } finally {
    writeFileSync(source, original);
  }
  const after = run();
  console.log(
    `restored: ${readFileSync(source, 'utf8') === original ? 'byte for byte' : 'DIFFERS'}; suite ${after.status === 0 ? 'green' : 'RED'}`,
  );
  console.log(`${mutants.length - survived} of ${mutants.length} mutants killed`);
  process.exit(survived === 0 && after.status === 0 ? 0 : 1);
}
