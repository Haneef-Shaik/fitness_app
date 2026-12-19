// Mutation check for packages/domain/src/relink.ts (AP-2.relink). Breaks one rule at a time, runs relink.test.ts and ac38.test.ts
// (the shared fixture) and requires a named test to fail; restores the file byte for byte.
// Usage: node scripts/quality/mutate-relink-domain.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = `${root}packages/domain/src/relink.ts`;
const original = readFileSync(source, 'utf8');

export const mutants = [
  [
    'a day before the planned day is accepted',
    'if (date < target.date || date > addDays(target.date, LATE_WINDOW_DAYS))',
    'if (date > addDays(target.date, LATE_WINDOW_DAYS))',
  ],
  [
    'the window is eight days',
    'addDays(target.date, LATE_WINDOW_DAYS)) return',
    'addDays(target.date, LATE_WINDOW_DAYS + 1)) return',
  ],
  [
    "the window is read in UTC, not the day's own zone",
    'const date = localDateAt(startedAt, target.timezone);',
    'const date = startedAt.slice(0, 10);',
  ],
  ['a cancelled day is accepted', "if (target.status === 'cancelled') return 'cancelled';", ''],
  ['the same day is not recognised', "if (target.sessionId === sessionId) return 'same';", ''],
  [
    'an occupied day is accepted',
    "return target.sessionId === null ? null : 'occupied';",
    'return null;',
  ],
  [
    'the old day goes back to Pending even when past',
    'status: statusAfterRelease(o, today),',
    "status: 'pending' as const,",
  ],
  [
    'the old day keeps its revision',
    'sessionId: null, revision: o.revision + 1 }',
    'sessionId: null, revision: o.revision }',
  ],
  [
    'the new day is not completed',
    "return { ...o, status: 'completed' as const, sessionId, revision: o.revision + 1 };",
    'return { ...o, sessionId, revision: o.revision + 1 };',
  ],
  [
    'the new day keeps its revision',
    "status: 'completed' as const, sessionId, revision: o.revision + 1 }",
    "status: 'completed' as const, sessionId, revision: o.revision }",
  ],
  [
    'a same-week move is not recognised',
    'from !== null && from.week.from === to.week.from',
    'false',
  ],
  [
    'the preview shows the same adherence before and after',
    'before: adherence(occurrences, today, week),',
    'before: adherence(after, today, week),',
  ],
  [
    'a week ends on Saturday',
    'return { from, to: addDays(from, 6) };',
    'return { from, to: addDays(from, 5) };',
  ],
  [
    'the occupied message is not recognised',
    "[/already has a workout/i, 'occupied']",
    "[/zzz-never/i, 'occupied']",
  ],
  [
    'the outside-window message is not recognised',
    "[/outside that planned day/i, 'outside-window']",
    "[/zzz-never/i, 'outside-window']",
  ],
  ['a third week is accepted in the outcome', '.max(2)', '.max(3)'],
  [
    'an extra payload key is accepted',
    'export const relinkPayloadSchema = z.strictObject({',
    'export const relinkPayloadSchema = z.object({',
  ],
];

function run() {
  const out = spawnSync(
    'node',
    ['--import', 'tsx', '--test', 'src/relink.test.ts', 'src/ac38.test.ts'],
    { cwd: `${root}packages/domain`, encoding: 'utf8' },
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
      writeFileSync(source, original);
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
  const same = readFileSync(source, 'utf8') === original;
  console.log(
    `restored: ${same ? 'byte for byte' : 'DIFFERS'}; suite ${after.status === 0 ? 'green' : 'RED'}`,
  );
  console.log(`${mutants.length - survived} of ${mutants.length} mutants killed`);
  process.exit(survived === 0 && after.status === 0 && same ? 0 : 1);
}
