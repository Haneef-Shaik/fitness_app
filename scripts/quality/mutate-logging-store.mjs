// Mutation check for the member store, the owner binding and the gym outbox guard (MB-3 boxes 1 to 3).
// Breaks one guard at a time, runs the three data test files and requires a named test to fail; restores every file
// byte for byte. Usage: node scripts/quality/mutate-logging-store.mjs [--files <text>]
// (--files runs only the mutants whose file path contains the text, for example member-store).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const data = 'apps/mobile/src/data/';
const store = `${data}member-store.ts`;
// The pure parts of the store moved out in AP-2.relink's behaviour-neutral split; their mutants follow them.
const storeMerge = `${data}member-store-merge.ts`;
const storeSupport = `${data}member-store-support.ts`;
const guard = `${data}owner-guard.ts`;
const gym = `${data}gym-outbox.ts`;
const profileResolution = `${data}profile-resolution.ts`;
const session = `${data}member-session.ts`;
const rows = `${data}cache-rows.ts`;
const native = `${data}cache.native.ts`;
const tests = [
  'outbox-faults',
  'outbox-hardening',
  'owner-guard',
  'gym-outbox',
  'profile-resolution',
  'member-session',
  'cache-native',
].map((n) => `src/data/__tests__/${n}.test.ts`);

export const mutants = [
  [
    store,
    'a double tap makes a second set',
    'if (isDoubleTap(lastCommit?.sessionId === sessionId ? lastCommit : null, input, at)) return;',
    '',
  ],
  [
    store,
    'a retried mutation id makes a second set',
    'if (snapshot.operations.some((o) => o.id === mutationId)) return;',
    '',
  ],
  [
    store,
    'a closed store still starts a sync and sends (both closed checks removed)',
    ['if (closed) return Promise.resolve();', 'if (closed) return outcome;'],
    ['', ''],
  ],
  [store, 'a closing store keeps sending its in-flight queue', 'if (closed) return outcome;', ''],
  [
    store,
    'a conflict is recorded as pending and retried forever',
    "status: kind === 'retry' ? 'pending' : kind,",
    "status: 'pending',",
  ],
  [
    store,
    'a rejection is recorded as a conflict',
    "status: kind === 'retry' ? 'pending' : kind,",
    "status: kind === 'retry' ? 'pending' : 'conflict',",
  ],
  [
    store,
    'a failed send does not count an attempt',
    'attempts: o.attempts + 1,',
    'attempts: o.attempts,',
  ],
  [
    store,
    'no backoff between tries',
    'if ((retryAt.get(operation.id) ?? 0) > clock()) continue;',
    '',
  ],
  [
    store,
    'an operation is sent before the one it depends on is synced',
    'if (snapshot.operations.some((o) => operation.dependencies.includes(o.id) && isUnsynced(o)))\n        continue;',
    '',
  ],
  [store, 'an expired session marks the operation failed', "return 'paused';", 'continue;'],
  [
    storeMerge,
    'the server copy overwrites unsynced local work',
    '...local.sessions.filter((s) => unsynced.has(s.id)),',
    '',
  ],
  [
    storeSupport,
    'a conflict is not shown on the session',
    "? ('conflict' as const)",
    "? ('pending' as const)",
  ],
  [
    storeMerge,
    'keep server leaves the operations queued behind the conflict',
    'o.dependencies.some((d) => dropped.has(d))',
    'false',
  ],
  [
    store,
    'a superset rests after every exercise',
    'restSecondsForCommit(\n          supersetInstances(current, input.instanceId, restSeconds),\n          liveSetCounts(sets),\n          input.instanceId,\n        )',
    'restSeconds',
  ],
  [
    guard,
    'work is sent under whichever account is signed in',
    '      await assertOwner();\n      try {',
    '      try {',
  ],
  [
    guard,
    'an operation that names another owner is sent',
    "if (operation.ownerId !== ownerId)\n        // Not retried and not a sign-in problem: it goes to review with the other refused commands.\n        throw Object.assign(new Error('Account cache mismatch'), { code: '42501' });",
    '',
  ],
  [
    guard,
    'a refusal after an account switch is recorded against the operation',
    "if ((error as { code?: string }).code === '42501') await assertOwner();",
    '',
  ],
  [
    guard,
    'another account’s data is loaded after the read',
    '      const data = await deps.load();\n      await assertOwner();\n',
    '      const data = await deps.load();\n',
  ],
  [
    guard,
    'another account’s data is loaded before the read',
    '    async load() {\n      await assertOwner();\n',
    '    async load() {\n',
  ],
  [
    gym,
    'a gym operation is sent under another account',
    'await store.assertSignedIn();\n        const result',
    'const result',
  ],
  [
    gym,
    'a gym refusal after an account switch is recorded',
    "if (error.code === '42501') {\n          try {\n            await store.assertSignedIn();\n          } catch {\n            return;\n          }\n        }",
    '',
  ],
  [
    profileResolution,
    'a profile saved for another account opens the workspace',
    'saved && saved.id === userId ? saved : undefined',
    'saved',
  ],
  [
    profileResolution,
    'a backend failure with a saved profile is not survived',
    'return usable;',
    'throw error;',
  ],
  [
    store,
    'a member asking for a sync is held back by the backoff',
    'if (!options.respectBackoff) retryAt.clear();',
    '',
  ],
  [
    store,
    'the timer ignores the backoff and hammers a server that is down',
    'if (!options.respectBackoff) retryAt.clear();',
    'retryAt.clear();',
  ],
  [
    storeMerge,
    'discarding leaves the workout at its inflated revision',
    '...gone.filter((o) => o.entityId === s.id).map((o) => o.baseRevision),',
    '',
  ],
  [store, 'a deleted set leaves the double-tap memory', 'lastCommit = null;', ''],
  [
    store,
    'a slow write widens the double-tap window (timed from the tap, not the acknowledgement)',
    'committedAtMs: clock() };',
    'committedAtMs: at };',
  ],
  [store, 'closing twice closes the cache twice', 'closing ??= (async', 'closing = (async'],
  [
    store,
    'opening waits for the first sync, so a hung network holds the workspace',
    'if (awaitSync) await first;',
    'await first;',
  ],
  [
    session,
    'another account’s profile is written into this cache',
    "if (profile.id !== userId) throw new Error('Account changed');",
    '',
  ],
  [
    session,
    'the workspace store is not bound to its account',
    'createMemberStore(profile, cache, transport, deps.uuid)',
    'createMemberStore(profile, cache, { load: deps.load, send: deps.send }, deps.uuid)',
  ],
  [
    session,
    'an account that changed while opening still gets its workspace',
    'if (!isActive()) return await closed(cache);',
    '',
  ],
  [
    profileResolution,
    'a saved profile waits for the network to give up',
    'usable ? await within(load(), timeoutMs) : await load()',
    'await load()',
  ],
  [
    guard,
    'an operation for another owner is retried forever instead of reviewed',
    "{ code: '42501' }",
    '{}',
  ],
  [
    rows,
    'a commit rewrites every row',
    'if (!old || old.seq !== row.seq || old.value !== row.value) upserts.push(row);',
    'upserts.push(row);',
  ],
  [
    rows,
    'a deleted entity keeps its row',
    'if (!seen.has(key)) deletes.push',
    'if (false) deletes.push',
  ],
  [rows, 'lists read back in any order', '.sort((a, b) => a.seq - b.seq)', ''],
  [
    rows,
    'an empty member reads back as missing',
    'const rows: Row[] = [MARKER];',
    'const rows: Row[] = [];',
  ],
  [
    rows,
    'two versions of one exercise share a row',
    "if (typeof entity.version === 'number') return `${entity.id}:${entity.version}`;",
    '',
  ],
  [
    rows,
    'a food favourite and a recipe favourite share a row',
    "if (kind === 'favourites') return `${entity.kind ?? ''}:${entity.id}`;",
    '',
  ],
  [
    rows,
    'two entities on one row are folded without a word',
    'if (taken.has(keyOf({ kind, id })))',
    'if (false)',
  ],
  [rows, 'a cache from before recipes crashes the open', '(data[kind] ?? [])', '(data[kind])'],
  [native, 'an old value overwrites newer rows', 'existing?.n ? [] : ', ''],
  [
    store,
    'a workout moves to the end of the list on every command',
    'snapshot.data.sessions.some((s) => s.id === parsed.id)',
    'false',
  ],
  [
    store,
    'an edited set leaves the double-tap window open',
    '// Changing a set ends the tap before it, as removing one does.\n        lastCommit = null;',
    '',
  ],
  [
    store,
    'a failure to record a failed send shows as offline',
    "notify({ error: (writeError as Error).message || 'Could not save' });",
    'notify({ offline: true });',
  ],
  [
    store,
    'a failure to save the server copy shows as offline',
    "offline: false,\n          authPaused: false,\n          error: (error as Error).message || 'Could not save',",
    "offline: true,\n          authPaused: false,\n          error: (error as Error).message || 'Could not save',",
  ],
  [
    native,
    'a failed commit is not rolled back',
    "await db.execAsync('ROLLBACK').catch(() => undefined);",
    '',
  ],
  [
    native,
    'the old single value is kept after it is split into rows',
    "await db.runAsync('DELETE FROM member_cache');",
    '',
  ],
  [
    native,
    'two writes run at the same time',
    'const run = queue.then(task, task);',
    'const run = task();',
  ],
  [
    store,
    'an operation the server accepted is sent again because its record failed',
    'if (!accepted.has(operation.id)) await transport.send(operation);',
    'await transport.send(operation);',
  ],
  [
    store,
    'a storage failure after a send is shown as offline',
    "return 'storage';",
    'throw error;',
  ],
  [
    store,
    'the reload runs over a cache that just failed',
    "outcome === 'paused' || outcome === 'storage' || closed",
    "outcome === 'paused' || closed",
  ],
  [
    store,
    'a storage failure is not shown to the member',
    "notify({ error: (error as Error).message || 'Could not save' });",
    '',
  ],
  [
    store,
    'a queue is let through when the transport cannot say who is signed in',
    'Promise.reject(new AccountChangedError())',
    'Promise.resolve()',
  ],
];

const TIMEOUT_MS = 90_000;
/** Runs the three data suites; a mutant that hangs the suite is killed with its whole process group and counts as caught. */
function run() {
  return new Promise((resolve) => {
    const child = spawn(
      'pnpm',
      ['--filter', '@fitlog/mobile', 'exec', 'jest', '--no-watchman', '--verbose', ...tests],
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
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      const failed = text
        .split('\n')
        .filter((line) => /^\s+✕/.test(line))
        .map((line) => line.trim());
      if (signal === 'SIGKILL') failed.push('(timed out: the mutant hangs the suite)');
      resolve({ status: status ?? 1, failed });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv[2] === '--files' ? (process.argv[3] ?? '') : '';
  const chosen = mutants.filter(([file]) => file.includes(only));
  const files = [...new Set(chosen.map(([file]) => file))];
  const originals = new Map(files.map((file) => [file, readFileSync(`${root}${file}`, 'utf8')]));
  let survived = 0;
  try {
    for (const [file, name, from, to] of chosen) {
      const original = originals.get(file);
      const pairs = Array.isArray(from) ? from.map((f, i) => [f, to[i]]) : [[from, to]];
      let mutated = original;
      for (const [f, t] of pairs) {
        if (!mutated.includes(f)) throw new Error(`mutation target not found: ${name}`);
        mutated = mutated.replace(f, t);
      }
      writeFileSync(`${root}${file}`, mutated);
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
  console.log(`${chosen.length - survived} of ${chosen.length} mutants killed`);
  process.exit(survived === 0 && after.status === 0 && same ? 0 : 1);
}
