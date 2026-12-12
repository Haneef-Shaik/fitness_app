import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, invokedDirectly } from './local-stack.mjs';

// MB-3.merge mutation checks for the client guards (the rebase helper, the stale-base test, the local shift and the store's
// re-check). Each one breaks a line of source in this working tree, runs the named test command, requires a failing test whose
// title contains `expect`, restores the file byte for byte and runs the same command green again. No database or network is used.
// usage: node scripts/backend/mutate-set-merge-client.mjs [text in the mutation name, to run only those]

const REBASE = 'packages/domain/src/rebase.ts';
const CORRECTION = 'apps/mobile/src/data/correction.ts';
const STORE = 'apps/mobile/src/data/member-store.ts';
const domain = {
  cwd: 'packages/domain',
  command: ['node', '--import', 'tsx', '--test', 'src/rebase.test.ts'],
};
const mobile = (file) => ({
  cwd: 'apps/mobile',
  command: ['pnpm', 'exec', 'jest', `src/data/__tests__/${file}`],
});

export const MUTATIONS = [
  {
    name: 'rebase: only direct dependents follow',
    file: REBASE,
    run: domain,
    expect: 'follows it',
    from: 'o.dependencies.some((d) => behind.has(d))',
    to: 'o.dependencies.includes(root.id)',
  },
  {
    name: 'rebase: every set behind is renumbered, not only the same set',
    file: REBASE,
    run: domain,
    expect: 'only the same set is renumbered',
    from: 'const sameSet = named !== null && setOf(o)?.id === named.id;',
    to: 'const sameSet = named !== null;',
  },
  {
    name: 'rebase: a restore is rebased',
    file: REBASE,
    run: domain,
    expect: 'a restore is Keep server only',
    from: "const SET_KINDS = new Set<Operation['kind']>(['set.edit', 'set.delete']);",
    to: "const SET_KINDS = new Set<Operation['kind']>(['set.edit', 'set.delete', 'set.restore']);",
  },
  {
    name: 'rebase: a dependent keeps waiting for the old id',
    file: REBASE,
    run: domain,
    expect: 'a stale finish is written again',
    from: 'dependencies: o.dependencies.map((d) => (d === target.id ? operationId : d)),',
    to: 'dependencies: o.dependencies,',
  },
  {
    name: 'rebase: a dependent keeps its old base',
    file: REBASE,
    run: domain,
    expect: 'a stale finish is written again',
    from: 'baseRevision: o.baseRevision + revisionShift,',
    to: 'baseRevision: o.baseRevision,',
  },
  {
    name: 'rebase: the set keeps its old revision',
    file: REBASE,
    run: domain,
    expect: 'a stale set edit takes the server',
    from: 'const setShift = named && held ? held.revision - named.revision : 0;',
    to: 'const setShift = 0;',
  },
  {
    name: 'rebase: a deleted server workout takes a correction',
    file: REBASE,
    run: domain,
    expect: 'finished, discarded or deleted',
    from: "if (server.deletedAt !== null) return 'workout-closed';",
    to: '',
  },
  {
    name: 'rebase: a set the server does not hold is rebased',
    file: REBASE,
    run: domain,
    expect: 'no longer holds',
    from: "if (!held) return 'set-missing';",
    to: '',
  },
  {
    name: 'correction: any conflict counts as a stale base',
    file: CORRECTION,
    run: mobile('set-merge.test.ts'),
    expect: 'Keep server only, and nothing is rewritten',
    from: "operation.status === 'conflict' && /Workout changed|Set changed/.test(operation.error ?? '')",
    to: 'true',
  },
  {
    name: 'correction: the local workout keeps its old revision',
    file: CORRECTION,
    run: mobile('set-merge.test.ts'),
    expect: 'survive a relaunch',
    from: 'revision: session.revision + revisionShift,',
    to: 'revision: session.revision,',
  },
  {
    name: 'store: the stale-base check is skipped',
    file: STORE,
    run: mobile('set-merge.test.ts'),
    expect: 'Keep server only, and nothing is rewritten',
    from: "if (!refusedForStaleBase(target)) throw new CorrectionRefusedError('not-stale');",
    to: '',
  },
  {
    name: 'store: the item is not re-checked after the server copy loaded',
    file: STORE,
    run: mobile('set-merge.test.ts'),
    expect: 'decided while the server copy was loading',
    from: "const target = reviewed();\n        if (!target || !isReview(target)) throw new Error('Nothing to review');",
    to: 'const target = first;',
  },
  {
    name: 'store: the rewritten queue is not saved',
    file: STORE,
    run: mobile('set-merge.test.ts'),
    expect: 'applyAsCorrection',
    from: 'result.operations,\n        );\n      });\n      await store.sync();',
    to: 'snapshot.operations,\n        );\n      });\n      await store.sync();',
  },
];

const failing = (run) =>
  `${run.stdout}\n${run.stderr}`.split('\n').filter((line) => /^\s*(●|not ok|✕)/.test(line));
const execute = ({ cwd, command: [bin, ...args] }) =>
  spawnSync(bin, args, {
    cwd: join(REPO_ROOT, cwd),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

export function runMutation(mutation, run = execute) {
  const path = join(REPO_ROOT, mutation.file);
  const original = readFileSync(path, 'utf8');
  if (!original.includes(mutation.from))
    return { mutation: mutation.name, problem: 'the text to break is not in the file' };
  let broken;
  try {
    writeFileSync(path, original.split(mutation.from).join(mutation.to));
    broken = run(mutation.run);
  } finally {
    writeFileSync(path, original);
  }
  const lines = failing(broken);
  const caught = broken.status !== 0 && lines.some((line) => line.includes(mutation.expect));
  const restored = readFileSync(path, 'utf8') === original;
  const after = restored ? run(mutation.run) : { status: 1 };
  return {
    mutation: mutation.name,
    expect: mutation.expect,
    caught,
    restoredExactly: restored,
    greenAfterRestore: after.status === 0,
    firstFailures: lines.slice(0, 2),
  };
}

if (invokedDirectly(import.meta.url)) {
  const only = process.argv[2];
  const rows = MUTATIONS.filter((m) => !only || m.name.includes(only)).map((m) => {
    const row = runMutation(m);
    process.stdout.write(`${JSON.stringify(row)}\n`);
    return row;
  });
  const bad = rows.filter(
    (r) => r.problem || !r.caught || !r.restoredExactly || !r.greenAfterRestore,
  );
  process.stdout.write(
    bad.length
      ? `\n${bad.length} of ${rows.length} mutations not caught or not restored: ${bad.map((r) => r.mutation).join('; ')}\n`
      : `\nall ${rows.length} mutations were caught by the named test, restored exactly, and the tests passed again\n`,
  );
  process.exitCode = bad.length ? 1 : 0;
}
