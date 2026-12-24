import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brief, runSuite } from './identity-harness.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import { purgeGyms } from './gym-fixtures.mjs';
import { withFoodCleanup } from './food-harness.mjs';
import { buildWorld } from './denial-world.mjs';
import { prepare } from './denial-prepare.mjs';
import { readSurface, surfaceProblems } from './denial-surface.mjs';
import { tables } from './denial-cases-tables.mjs';
import { allRpcNames, orderedRpcCases, publicRpcNames } from './denial-inventory.mjs';
import { functionCases } from './denial-cases-functions.mjs';

// QA-12: every table and function a client can reach has a cross-user denial test, and the list is the live catalog's, not
// a hand-kept one: a new grant with no case fails here (denial-surface.mjs). Each refusal has a positive control, the same
// call by the account it belongs to, so it is the guard that refuses and not a bad argument; and the member's and the gym's
// rows are compared before and after the denied calls. docs/evidence/QA-12/denial-inventory.md is generated from the cases.

const GRAPHQL = 'graphql_public.graphql';

/** Rows of every table that name the member or the gym, hashed per table. */
function watcher(sql, needles) {
  // gym_link_events is the append-only log of link attempts, refused ones included.
  const names = sql(
    `select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and (n.nspname in ('public', 'private')
        or (n.nspname = 'auth' and c.relname in ('users', 'sessions', 'identities'))
        or (n.nspname = 'storage' and c.relname = 'objects'))
        and c.oid <> 'private.gym_link_events'::regclass order by 1`,
  ).split('\n');
  const pattern = needles.join('|');
  const query = names
    .map(
      (name) =>
        `select '${name}' || '=' || md5(coalesce(string_agg(x::text, ',' order by x::text), '')) from ${name} x where x::text ~ '${pattern}'`,
    )
    .join(' union all ');
  return () => sql(query).split('\n').sort();
}
const changedTables = (before, after) =>
  after.filter((line) => !before.includes(line)).map((line) => line.split('=')[0]);

/** What a denied answer may never hold: the member's and the gym's names and ids, unless the caller sent that value. */
function leaks(w, response, sent) {
  const text = JSON.stringify(response.data ?? null);
  const asked = JSON.stringify(sent ?? null);
  const secrets = [
    w.marker,
    w.gymMarker,
    w.users.M.id,
    w.users.M.email,
    ...Object.values(w.ids).filter(
      (v) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v) && v !== w.ids.otherGym,
    ),
  ];
  return secrets.filter((secret) => text.includes(secret) && !asked.includes(secret));
}

async function rpcCase({ h, w, snapshot }, c) {
  await c.prepare?.(w);
  const owner = w.users[c.as];
  const args = c.args(w, owner);
  const needle = c.shows?.(w);
  if (c.shows) assert.ok(needle, `${c.rpc}: the fixture has nothing to show`);
  const before = snapshot();
  const denied = [];
  for (const who of c.deny) {
    const user = w.users[who];
    for (const body of c.attack ? c.attack(w, user) : [c.args(w, user)]) {
      const out = await h.rpc(c.rpc, body, user.token);
      const what = `${c.rpc} by ${who}: ${brief(out)} ${out.data?.message ?? ''}`;
      assert.ok(out.status < 500 || out.data?.code === '40001', what);
      assert.doesNotMatch(String(out.data?.code ?? ''), /^PGRST/, what);
      assert.deepEqual(leaks(w, out, body), [], `${what} answered with another account's data`);
      if (c.refuses) {
        assert.equal(out.ok, false, `${what} was not refused`);
        assert.ok([c.refuses].flat().includes(out.data?.code), `${what} is not ${c.refuses}`);
      }
      if (c.answers) assert.ok(c.answers(out), `${what} ${JSON.stringify(out.data)}`);
      if (needle) assert.ok(!JSON.stringify(out.data).includes(needle), `${what} holds ${needle}`);
      denied.push(out);
    }
  }
  const anonymous = await h.rpc(c.rpc, args);
  assert.equal(anonymous.data?.code, '42501', `${c.rpc} without a session: ${brief(anonymous)}`);
  assert.deepEqual(changedTables(before, snapshot()), [], `${c.rpc}: a denied call changed rows`);
  const mine = await h.rpc(c.rpc, args, owner.token);
  const control = `${c.rpc} by ${c.as}, the positive control: ${brief(mine)} ${mine.data?.message ?? ''}`;
  if (c.ownerRefused) assert.equal(mine.data?.code, c.ownerRefused, control);
  else assert.equal(mine.ok, true, control);
  // The positive control must not get the answer a denied caller gets.
  if (c.answers) assert.equal(c.answers(mine), false, `${control} ${JSON.stringify(mine.data)}`);
  if (needle) assert.ok(JSON.stringify(mine.data).includes(needle), `${control} lacks ${needle}`);
  if (c.differs)
    assert.ok(
      denied.every((out) => out.ok),
      `${c.rpc}: a denied caller was not answered`,
    );
  if (c.differs)
    assert.notDeepEqual(mine.data, denied[0].data, `${c.rpc}: both accounts get the same answer`);
  if (c.changes)
    assert.notDeepEqual(changedTables(before, snapshot()), [], `${control} changed nothing`);
  c.proof?.(mine.data, w);
}

async function publicCase({ h, w }, c) {
  const out = await h.rpc(c.rpc, c.args(w));
  assert.equal(out.ok, true, brief(out));
  assert.deepEqual(out.data, c.answers);
  assert.deepEqual(leaks(w, out, c.args(w)), []);
}

async function graphqlCase({ h, w }) {
  const query = {
    query: '{ __schema { types { name } } profilesCollection { edges { node { id } } } }',
  };
  for (const token of [undefined, w.users.X.token]) {
    const out = await h.call('/graphql/v1', { method: 'POST', body: query, token });
    assert.deepEqual(leaks(w, out), []);
    assert.equal(out.data?.data ?? null, null, `graphql answered with data: ${brief(out)}`);
  }
}

async function tableCase({ h, w, sql, snapshot }, name, spec) {
  const path = `/rest/v1/${name}`;
  if (!spec.anon) {
    const anonymous = await h.call(`${path}?limit=1`);
    assert.equal(anonymous.data?.code, '42501', `${name} without a session: ${brief(anonymous)}`);
  }
  if (spec.reference) {
    // An UPDATE privilege is refused by the inventory check; PostgREST answers an empty PATCH without touching the table.
    // A DELETE needs a filter before PostgREST asks the database for permission.
    for (const [method, to, body] of [
      ['POST', path, {}],
      ['DELETE', `${path}?${spec.key}=not.is.null`],
    ]) {
      const out = await h.call(to, { method, body, token: w.users.X.token });
      assert.equal(out.data?.code, '42501', `${method} ${name}: ${brief(out)}`);
    }
    return;
  }
  const id = spec.of === 'M' ? w.users.M.id : w.ids.gym;
  const filter = `${spec.by}=eq.${id}`;
  const held = () => sql(`select count(*) from public.${name} where ${spec.by} = '${id}'`);
  assert.notEqual(held(), '0', `${name} holds no row of ${spec.of}: the case would prove nothing`);
  const mine = await h.call(`${path}?${filter}&limit=1`, { token: w.users[spec.seenBy].token });
  assert.equal(mine.data?.length, 1, `${name} by ${spec.seenBy}: ${brief(mine)}`);
  const before = snapshot();
  for (const who of spec.deny) {
    const token = w.users[who].token;
    const read = await h.call(`${path}?${filter}&limit=5`, { token });
    assert.deepEqual(read.data, [], `${who} reads ${name}: ${brief(read)}`);
    for (const [method, to, body] of [
      ['POST', path, { [spec.by]: id }],
      ['PATCH', `${path}?${filter}`, { [spec.by]: id }],
      ['DELETE', `${path}?${filter}`],
    ]) {
      const out = await h.call(to, { method, body, token });
      const touched = out.ok && !(Array.isArray(out.data) && out.data.length === 0);
      assert.equal(touched, false, `${who} ${method} ${name}: ${brief(out)}`);
      assert.ok(out.status < 500, `${who} ${method} ${name}: ${brief(out)}`);
    }
    if (spec.row) {
      // return=minimal: with a representation the read policy would refuse what an open insert policy let in.
      const headers = { Prefer: 'return=minimal' };
      const out = await h.call(path, { method: 'POST', body: spec.row(id), token, headers });
      assert.equal(out.data?.code, '42501', `${who} inserts into ${name}: ${brief(out)}`);
    }
    if (spec.patch) {
      const out = await h.call(`${path}?${filter}`, { method: 'PATCH', body: spec.patch, token });
      assert.deepEqual(out.data, [], `${who} changes ${name}: ${brief(out)}`);
    }
  }
  assert.deepEqual(changedTables(before, snapshot()), [], `${name}: a denied call changed rows`);
  // The controls: the same row or change is accepted from the account it names.
  const own = w.users.X;
  if (spec.row) {
    const headers = { Prefer: 'return=minimal' };
    const out = await h.call(path, {
      method: 'POST',
      body: spec.row(own.id),
      token: own.token,
      headers,
    });
    assert.equal(out.status, 201, `${name} by its own account: ${brief(out)}`);
  }
  if (spec.patch) {
    const out = await h.call(`${path}?${spec.by}=eq.${own.id}`, {
      method: 'PATCH',
      body: spec.patch,
      token: own.token,
    });
    assert.equal(out.data?.length, 1, `${name} by its own account: ${brief(out)}`);
  }
}

/** Storage has no client policy, so every object route is closed to every account, the object's owner included. */
async function storageCase({ h, w, send, target }) {
  const object = `personal-images/${w.ids.photoPath}`;
  for (const token of [w.users.X.token, w.users.M.token, undefined]) {
    for (const path of [`object/authenticated/${object}`, `object/public/${object}`]) {
      const out = await h.call(`/storage/v1/${path}`, { token });
      assert.equal(out.ok, false, `read ${path}: ${out.status}`);
    }
    const mine = `${w.users.M.id}/copy`;
    for (const [path, body] of [
      [`object/sign/${object}`, { expiresIn: 60 }],
      [`object/upload/sign/personal-images/${mine}`, {}],
      [
        'object/copy',
        { bucketId: 'personal-images', sourceKey: w.ids.photoPath, destinationKey: mine },
      ],
      [
        'object/move',
        { bucketId: 'personal-images', sourceKey: w.ids.photoPath, destinationKey: mine },
      ],
    ]) {
      const out = await h.call(`/storage/v1/${path}`, { method: 'POST', token, body });
      assert.equal(out.ok, false, `${path}: ${out.status}`);
    }
    const listed = await h.call('/storage/v1/object/list/personal-images', {
      method: 'POST',
      token,
      body: { prefix: `${w.users.M.id}/`, limit: 5 },
    });
    assert.deepEqual(listed.ok ? listed.data : [], [], 'listing another folder');
    const put = await send(`${target.apiUrl}/storage/v1/object/personal-images/${w.users.M.id}/x`, {
      method: 'POST',
      headers: {
        apikey: target.publishableKey,
        'Content-Type': 'image/jpeg',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    });
    assert.equal(put.ok, false, `upload into another folder: ${put.status}`);
    const removed = await h.call('/storage/v1/object/personal-images', {
      method: 'DELETE',
      token,
      body: { prefixes: [w.ids.photoPath] },
    });
    assert.deepEqual(removed.ok ? removed.data : [], [], 'removing another object');
  }
}

const edgeFunctions = () =>
  readdirSync(join(REPO_ROOT, 'supabase/functions'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== '_shared')
    .map((entry) => entry.name)
    .sort();

/** An unsigned token that claims the service role: the gateway must not let it through. */
const FORGED = `x.${Buffer.from('{"role":"service_role"}').toString('base64url')}.y`;

async function functionCase({ h, w, snapshot }, name, spec) {
  const path = `/functions/v1/${name}${spec.path ?? ''}`;
  const body = spec.body?.(w) ?? {};
  const callers = [
    ['outsider', { token: w.users.X.token }],
    ['anonymous', {}],
    ['forged', { token: FORGED }],
  ];
  const before = snapshot();
  for (const [who, extra] of callers) {
    const expected = spec[who];
    if (!expected) continue;
    const out = await h.call(path, { method: 'POST', body, ...extra });
    assert.equal(out.status, expected.status, `${name} by ${who}: ${brief(out)}`);
    if (expected.code)
      assert.equal(out.data?.code, expected.code, `${name} by ${who}: ${brief(out)}`);
    assert.deepEqual(
      leaks(w, out, body),
      [],
      `${name} by ${who} answered with another account's data`,
    );
  }
  assert.deepEqual(changedTables(before, snapshot()), [], `${name}: a denied call changed rows`);
  // The controls: the same row or change is accepted from the account it names.
  const own = w.users.X;
  if (spec.row) {
    const headers = { Prefer: 'return=minimal' };
    const out = await h.call(path, {
      method: 'POST',
      body: spec.row(own.id),
      token: own.token,
      headers,
    });
    assert.equal(out.status, 201, `${name} by its own account: ${brief(out)}`);
  }
  if (spec.patch) {
    const out = await h.call(`${path}?${spec.by}=eq.${own.id}`, {
      method: 'PATCH',
      body: spec.patch,
      token: own.token,
    });
    assert.equal(out.data?.length, 1, `${name} by its own account: ${brief(out)}`);
  }
  if (!spec.owner) return;
  const mine = await h.call(path, { method: 'POST', body, token: w.users.M.token });
  assert.equal(mine.status, spec.owner.status, `${name} by its owner: ${brief(mine)}`);
}

export async function suite(context) {
  const { h, check, options, target, send } = context;
  const gyms = [];
  const ids = [];
  withFoodCleanup(h, ids, [], []);
  const cleanup = h.cleanup;
  h.cleanup = async () => [...(await purgeGyms(h, gyms, options)), ...(await cleanup())];

  const w = await buildWorld({ h, options, gyms });
  ids.push(...Object.values(w.users).map((u) => u.id));
  const env = { h, w, sql: w.sql, send, target };

  await check('inventory: every exposed table and function has a denial case', async () => {
    const problems = surfaceProblems(readSurface(w.sql), {
      rpcs: new Set(allRpcNames()),
      tables,
      publicRpcs: new Set(publicRpcNames()),
    });
    assert.deepEqual(problems, []);
  });
  await prepare({ ...context, w, ids });
  // Analytics rows name a member by subject id, not by account id.
  const subject = w.sql(
    `select subject_id from private.analytics_subjects where user_id='${w.users.M.id}'`,
  );
  env.snapshot = watcher(w.sql, [w.users.M.id, w.ids.gym, ...(subject ? [subject] : [])]);

  for (const [name, spec] of Object.entries(tables))
    await check(`denial: table ${name}`, () => tableCase(env, name, spec));
  await check('inventory: every Edge Function has a denial case', () =>
    assert.deepEqual(Object.keys(functionCases).sort(), edgeFunctions()),
  );
  for (const [name, spec] of Object.entries(functionCases))
    await check(`denial: function ${name}`, () => functionCase(env, name, spec));
  await check('denial: storage objects', () => storageCase(env));
  for (const c of orderedRpcCases()) {
    if (c.rpc === GRAPHQL) await check(`denial: ${c.rpc}`, () => graphqlCase(env));
    else if (!c.deny) await check(`denial: ${c.rpc}`, () => publicCase(env, c));
    else await check(`denial: ${c.rpc}`, () => rpcCase(env, c));
  }
}

export const main = (options) => runSuite('denials', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
