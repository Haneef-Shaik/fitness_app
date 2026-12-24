import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  inventory,
  INVENTORY_PATH,
  allRpcNames,
  orderedRpcCases,
  publicRpcNames,
} from './denial-inventory.mjs';
import { EXPOSED_SCHEMAS, surfaceProblems } from './denial-surface.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// QA-12. The live half of the guard is verify-denials.mjs; these hold without a stack.

test('the committed inventory is the one the cases generate', () => {
  assert.equal(readFileSync(join(REPO_ROOT, INVENTORY_PATH), 'utf8'), inventory());
});

test('each function has one case, and a refusal has a caller it belongs to', () => {
  const names = allRpcNames();
  assert.deepEqual(
    names.filter((name, i) => names.indexOf(name) !== i),
    [],
  );
  const open = new Set(publicRpcNames());
  for (const c of orderedRpcCases()) {
    if (open.has(c.rpc)) continue;
    assert.ok(c.as, `${c.rpc} has no positive control`);
    assert.ok(c.deny?.length, `${c.rpc} denies nobody`);
    assert.ok(!c.deny.includes(c.as), `${c.rpc} denies the caller it belongs to`);
  }
});

const table = (extra) => ({
  name: 'rows',
  kind: 'r',
  rls: true,
  anon: '',
  authenticated: 'S',
  inserts: [],
  updates: [],
  ...extra,
});
const surface = (change = {}) => ({
  functions: [{ name: 'mine_v1', schema: 'public', anon: false, authenticated: true }],
  relations: [table()],
  around: {
    storagePolicies: [],
    publicBuckets: [],
    published: [],
    unpinnedDefiners: [],
    ownerViews: [],
    ...change.around,
  },
  ...(change.functions ? { functions: change.functions } : {}),
  ...(change.relations ? { relations: change.relations } : {}),
});
const cases = {
  rpcs: new Set(['mine_v1']),
  tables: { rows: { privileges: 'S' } },
  publicRpcs: new Set(),
};
const fn = (extra) => ({ schema: 'public', anon: false, authenticated: true, ...extra });

test('a catalog the cases cover has no problem', () => {
  assert.deepEqual(surfaceProblems(surface(), cases), []);
});

test('anything a client can newly reach is a problem', () => {
  const found = {
    'a new function': [
      { functions: [fn({ name: 'mine_v1' }), fn({ name: 'new_v1' })] },
      /function new_v1 is exposed but has no denial case/,
    ],
    'a new table': [
      { relations: [table(), table({ name: 'fresh' })] },
      /table fresh is exposed but has no denial case/,
    ],
    'a function open without a session': [
      { functions: [fn({ name: 'mine_v1', anon: true })] },
      /may be run without a session/,
    ],
    'an overload': [
      { functions: [fn({ name: 'mine_v1' }), fn({ name: 'mine_v1' })] },
      /is overloaded/,
    ],
    'a removed function': [{ functions: [] }, /case mine_v1 names no exposed function/],
    'a removed table': [{ relations: [] }, /case rows names no exposed table/],
    'row level security off': [{ relations: [table({ rls: false })] }, /row level security/],
    'a view': [{ relations: [table({ kind: 'v' })] }, /row level security/],
    'a new write grant': [
      { relations: [table({ authenticated: 'SU' })] },
      /grants authenticated SU/,
    ],
    'a wider column grant': [
      { relations: [table({ updates: ['secret'] })] },
      /write other U columns: secret/,
    ],
    'an anonymous grant': [{ relations: [table({ anon: 'S' })] }, /grants anon S/],
    'a storage policy': [{ around: { storagePolicies: ['p'] } }, /storage policy p/],
    'a public bucket': [{ around: { publicBuckets: ['b'] } }, /bucket b is public/],
    'a realtime table': [{ around: { published: ['public.rows'] } }, /published to realtime/],
    'an unpinned definer': [{ around: { unpinnedDefiners: ['f()'] } }, /no pinned search_path/],
    'an owner view': [{ around: { ownerViews: ['public.v'] } }, /runs as its owner/],
  };
  for (const [what, [change, message]] of Object.entries(found))
    assert.match(surfaceProblems(surface(change), cases).join('\n'), message, what);
});

test('the catalog is read for exactly the schemas the API serves', () => {
  const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
  const served = /\[api\][\s\S]*?^schemas = (\[[^\]]*\])$/m.exec(config)?.[1];
  assert.deepEqual(JSON.parse(served), EXPOSED_SCHEMAS);
});
