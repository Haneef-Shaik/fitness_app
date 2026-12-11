import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { NETWORK_PROFILES } from './config.mjs';
import { createFaultProxy, describeOperation, transferDelayMs } from './fault-proxy.mjs';

// The proxy against a fake upstream on ephemeral loopback ports. No Supabase, no device.
let upstream;
let upstreamUrl;
const received = [];

before(async () => {
  upstream = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, body, host: req.headers.host });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ echoed: req.url }));
    });
  });
  await new Promise((done) => upstream.listen(0, '127.0.0.1', done));
  upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
});
after(() => upstream.close());

async function withProxy(run, options = {}) {
  const proxy = createFaultProxy({ upstream: upstreamUrl, ...options });
  const { port, controlPort } = await proxy.listen(0, 0);
  try {
    await run({
      proxy,
      base: `http://127.0.0.1:${port}`,
      control: `http://127.0.0.1:${controlPort}`,
    });
  } finally {
    await proxy.close();
  }
}

const commit = (id, kind = 'set.commit') =>
  JSON.stringify({ p_operation: { id, kind, entityId: 'e', ownerId: 'o' } });
const post = (url, body) =>
  fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json' } });

test('pass forwards the request and the response unchanged', async () => {
  await withProxy(async ({ base, proxy }) => {
    const response = await post(`${base}/rest/v1/rpc/apply_operation_v1`, commit('op-1'));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { echoed: '/rest/v1/rpc/apply_operation_v1' });
    assert.equal(received.at(-1).body, commit('op-1'));
    assert.equal(received.at(-1).host, new URL(upstreamUrl).host);
    assert.deepEqual(proxy.stats(), { passed: 1, lost: 0, refused: 0 });
    assert.equal(proxy.log().at(-1).operation.kind, 'set.commit');
  });
});

test('lose-response lets the server commit a matching operation, then drops its reply', async () => {
  await withProxy(async ({ base, control, proxy }) => {
    const mode = await post(
      `${control}/mode`,
      JSON.stringify({ mode: 'lose-response', kinds: ['set.commit'] }),
    );
    assert.equal(mode.status, 200);
    const before = received.length;
    await assert.rejects(post(`${base}/rest/v1/rpc/apply_operation_v1`, commit('op-2')));
    assert.equal(received.length, before + 1, 'the server received the operation');
    assert.equal(received.at(-1).body, commit('op-2'));
    // Another kind, and a request that is no operation, still pass.
    assert.equal(
      (await post(`${base}/rest/v1/rpc/apply_operation_v1`, commit('op-3', 'session.create')))
        .status,
      200,
    );
    assert.equal((await fetch(`${base}/auth/v1/user`)).status, 200);
    assert.deepEqual(proxy.stats(), { passed: 2, lost: 1, refused: 0 });
    assert.deepEqual(
      proxy
        .log()
        .filter((entry) => entry.outcome === 'lost')
        .map((entry) => entry.operation.id),
      ['op-2'],
    );
  });
});

test('offline refuses every request before it reaches the server', async () => {
  await withProxy(async ({ base, control, proxy }) => {
    await post(`${control}/mode`, JSON.stringify({ mode: 'offline' }));
    const before = received.length;
    await assert.rejects(post(`${base}/rest/v1/rpc/apply_operation_v1`, commit('op-4')));
    await assert.rejects(fetch(`${base}/auth/v1/user`));
    assert.equal(received.length, before, 'nothing reached the server');
    assert.deepEqual(proxy.stats(), { passed: 0, lost: 0, refused: 2 });
    await post(`${control}/mode`, JSON.stringify({ mode: 'pass' }));
    assert.equal((await fetch(`${base}/auth/v1/user`)).status, 200);
  });
});

test('the control port reports stats and refuses an unknown mode or kind', async () => {
  await withProxy(async ({ control }) => {
    assert.equal((await post(`${control}/mode`, JSON.stringify({ mode: 'chaos' }))).status, 400);
    assert.equal(
      (await post(`${control}/mode`, JSON.stringify({ mode: 'lose-response', kinds: [] }))).status,
      400,
    );
    assert.equal((await post(`${control}/mode`, 'not json')).status, 400);
    const stats = await (await fetch(`${control}/stats`)).json();
    assert.deepEqual(stats, { mode: 'pass', passed: 0, lost: 0, refused: 0 });
    assert.equal((await fetch(`${control}/nothing`)).status, 404);
  });
});

test('the app port never exposes the control API', async () => {
  await withProxy(async ({ base }) => {
    const before = received.length;
    await post(`${base}/mode`, JSON.stringify({ mode: 'offline' }));
    assert.equal(received.length, before + 1, 'forwarded to the server like any other path');
    assert.equal((await fetch(`${base}/auth/v1/user`)).status, 200);
  });
});

test('the reference profile delays a request by half the round trip plus its transfer time', async () => {
  assert.equal(transferDelayMs(0, 256), 0);
  assert.equal(transferDelayMs(32_000, 256), 1000); // 256 kbit/s moves 32 kB in one second
  assert.equal(transferDelayMs(128_000, 1024), 1000);
  assert.equal(transferDelayMs(1_000_000, 0), 0); // 0 means unshaped
  const profile = { downKbps: 0, upKbps: 0, rttMs: 200 };
  await withProxy(
    async ({ base }) => {
      const started = Date.now();
      await fetch(`${base}/auth/v1/user`);
      assert.ok(Date.now() - started >= 190, `took ${Date.now() - started} ms`);
    },
    { profile },
  );
  assert.deepEqual(NETWORK_PROFILES.reference, { downKbps: 1024, upKbps: 256, rttMs: 300 });
});

test('an operation is read from an apply_operation_v1 body only', () => {
  assert.deepEqual(describeOperation('/rest/v1/rpc/apply_operation_v1', commit('op-9')), {
    id: 'op-9',
    kind: 'set.commit',
    entityId: 'e',
  });
  assert.equal(describeOperation('/rest/v1/rpc/other', commit('op-9')), null);
  assert.equal(describeOperation('/rest/v1/rpc/apply_operation_v1', 'garbage'), null);
});
