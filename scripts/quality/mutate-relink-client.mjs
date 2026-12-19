// Mutation check for the relink client (AP-2.relink box 4): the store's local move, the sheet's choices and preview, the status panel
// and the session page's wiring. Breaks one guard at a time, runs the relink store and screen suites, and requires a failing test;
// restores every file byte for byte. Usage: node scripts/quality/mutate-relink-client.mjs
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = 'apps/mobile/src/';
const local = `${app}data/member-store-relink.ts`;
const store = `${app}data/member-store.ts`;
const model = `${app}features/training/history/relink-model.ts`;
const sheet = `${app}features/training/history/RelinkSheet.tsx`;
const status = `${app}features/training/history/RelinkStatus.tsx`;
const detail = `${app}features/training/history/SessionDetailScreen.tsx`;
const tests = [
  'src/features/training/__tests__/relink-model.test.ts',
  'src/data/__tests__/member-store-relink.test.ts',
  'src/features/training/__tests__/relink-screens.test.tsx',
];

export const mutants = [
  [
    local,
    'a day outside the window is accepted on the phone',
    'if (problem) throw new RelinkRefusedError(problem);',
    '',
  ],
  [
    local,
    'a workout that is not finished may move',
    "if (current.status !== 'completed' || current.deletedAt)\n    throw new RelinkRefusedError('not-completed');",
    '',
  ],
  [
    local,
    'the old day is not released',
    'occurrences: applyRelink(data.occurrences, sessionId, occurrenceId, today),',
    'occurrences: data.occurrences,',
  ],
  [
    local,
    'the day revision sent is not the one seen',
    'payload: { occurrenceId, occurrenceRevision: target.revision },',
    'payload: { occurrenceId, occurrenceRevision: target.revision + 1 },',
  ],
  [
    local,
    'the workout revision sent is not the one seen',
    'baseRevision: current.revision,',
    'baseRevision: current.revision + 1,',
  ],
  [
    local,
    'the workout keeps its old programme',
    'programmeId: target.programmeId,',
    'programmeId: current.programmeId,',
  ],
  [
    local,
    'the moved workout is shown as already synced',
    "syncState: 'pending',",
    "syncState: 'synced',",
  ],
  [
    store,
    'the move is not queued for the server',
    "op('session.relink', id, baseRevision, payload)",
    "op('session.relink', id, baseRevision + 1, payload)",
  ],
  [
    model,
    'days that are not eligible are offered',
    "if (problem === null) free.push(o);\n    else if (problem === 'occupied') heldCount += 1;",
    'free.push(o);',
  ],
  [model, 'the held days are not counted', "else if (problem === 'occupied') heldCount += 1;", ''],
  [
    model,
    'the days are listed oldest first',
    'a.date < b.date ? 1 : a.date > b.date ? -1 : 0',
    'a.date < b.date ? -1 : a.date > b.date ? 1 : 0',
  ],
  [model, 'a finished move still counts as open', "o.status !== 'synced'", 'true'],
  [
    model,
    'the same week is listed twice',
    '(seen.has(w.week.from) ? false : Boolean(seen.add(w.week.from)))',
    'true',
  ],
  [
    model,
    'a past day is said to go back to Planned',
    'const goesPending = current.date >= today;',
    'const goesPending = true;',
  ],
  [
    model,
    'a late completion is not said to be late',
    "const late = completedLate({ ...choice.occurrence, status: 'completed' }, workout.localDate);",
    'const late = false;',
  ],
  [
    model,
    'the rejected reason is not read from the server message',
    'export const reasonOf = (operation: Operation) => relinkReasonOf(operation.error);',
    "export const reasonOf = (operation: Operation) => relinkReasonOf(operation.error && 'x');",
  ],
  [sheet, 'the offline note is never shown', '{offline ? (', '{false ? ('],
  [sheet, 'Move workout works with no day chosen', 'disabled={!choice || busy}', 'disabled={busy}'],
  [sheet, 'the move is not sent after confirming', 'void store.sync();', ''],
  [sheet, 'a refusal on the phone is not shown', 'setRefused(error.reason);', ''],
  [
    sheet,
    'the empty state is not shown when no day fits',
    '{choices.length === 0 ? (',
    '{false ? (',
  ],
  [
    status,
    'a conflict shows the pending panel and no choices',
    "if (operation.status === 'conflict' || operation.status === 'rejected') {",
    "if (operation.status === 'rejected') {",
  ],
  [
    status,
    'a conflict is worded as an error',
    "kind={conflict ? 'warning' : 'error'}",
    "kind={'error'}",
  ],
  [
    status,
    'the offline pending note is never shown',
    '{offline && <Ink on="tonal">{t(\'relinkPendingOffline\')}</Ink>}',
    '',
  ],
  [detail, 'the move button stays while a move is open', '{!relink && (', '{true && ('],
  [
    detail,
    'choosing another day keeps the conflicted move queued',
    'await store.discardLocal(relink.id);',
    '',
  ],
  [
    detail,
    'keeping the workout where it was leaves the move queued',
    'void run(() => store.discardLocal(relink.id));',
    '',
  ],
];

const TIMEOUT_MS = 180_000;
function run() {
  return new Promise((resolve) => {
    const child = spawn(
      'pnpm',
      [
        '--filter',
        '@fitlog/mobile',
        'exec',
        'jest',
        '--no-watchman',
        '--verbose',
        '--coverage=false',
        ...tests,
      ],
      { cwd: root, detached: true },
    );
    let text = '';
    child.stdout.on('data', (chunk) => (text += chunk));
    child.stderr.on('data', (chunk) => (text += chunk));
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
    }, TIMEOUT_MS);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const failed = text
        .split('\n')
        .filter((line) => /^\s+✕/.test(line))
        .map((line) => line.trim());
      if (signal === 'SIGKILL') failed.push('(timed out: the mutant hangs the suite)');
      resolve({ status: code ?? 1, failed });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = [...new Set(mutants.map(([file]) => file))];
  const originals = new Map(files.map((file) => [file, readFileSync(`${root}${file}`, 'utf8')]));
  const baseline = await run();
  console.log(`baseline: suites ${baseline.status === 0 ? 'green' : 'RED'}`);
  let survived = 0;
  try {
    for (const [file, name, from, to] of mutants) {
      const original = originals.get(file);
      if (!original.includes(from)) throw new Error(`mutation target not found: ${name}`);
      writeFileSync(`${root}${file}`, original.replace(from, to));
      const { status, failed } = await run();
      writeFileSync(`${root}${file}`, original);
      if (status === 0 || failed.length === 0) {
        survived += 1;
        console.log(`SURVIVED  ${name}`);
      } else
        console.log(`killed    ${name}\n            -> ${failed[0]} (${failed.length} failing)`);
    }
  } finally {
    for (const [file, original] of originals) writeFileSync(`${root}${file}`, original);
  }
  const after = await run();
  const same = [...originals].every(
    ([file, original]) => readFileSync(`${root}${file}`, 'utf8') === original,
  );
  console.log(
    `restored: ${same ? 'byte for byte' : 'DIFFERS'}; suites ${after.status === 0 ? 'green' : 'RED'}`,
  );
  console.log(`${mutants.length - survived} of ${mutants.length} mutants killed`);
  process.exit(baseline.status === 0 && survived === 0 && after.status === 0 && same ? 0 : 1);
}
