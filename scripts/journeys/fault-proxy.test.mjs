import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { NETWORK_PROFILES } from './config.mjs';
import { Agent, request } from 'node:http';
import {
  createFaultProxy,
  describeOperation,
  transferDelayMs,
  upstreamTarget,
} from './fault-proxy.mjs';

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
      if (req.url === '/big') return res.end('x'.repeat(32_000));
      res.writeHead(req.url === '/fail' ? 500 : 200, { 'content-type': 'application/json' });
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

/** The proxy records a delivered reply when the app's connection closes. */
const settle = () => new Promise((done) => setTimeout(done, 50));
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
    await settle();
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
    await settle();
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
    await settle();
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

/** A raw HTTP request with any request target, as a client on the device could send it. */
function rawGet(port, target) {
  return new Promise((resolve) => {
    const req = request({ host: '127.0.0.1', port, path: target, method: 'GET' }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', () => resolve('error'));
    req.end();
  });
}

test('an absolute or scheme-relative request target is refused, never forwarded elsewhere', async () => {
  let reached = 0;
  const other = createServer((req, res) => {
    reached += 1;
    res.end('other');
  });
  await new Promise((done) => other.listen(0, '127.0.0.1', done));
  const otherHost = `127.0.0.1:${other.address().port}`;
  try {
    await withProxy(async ({ base }) => {
      const port = Number(new URL(base).port);
      assert.equal(await rawGet(port, `http://${otherHost}/secret`), 400);
      assert.equal(await rawGet(port, `//${otherHost}/secret`), 400);
      assert.equal(reached, 0, 'nothing reached the other server');
    });
  } finally {
    other.close();
  }
  assert.equal(upstreamTarget('http://127.0.0.1:1', 'http://evil/x'), null);
  assert.equal(upstreamTarget('http://127.0.0.1:1', '//evil/x'), null);
  assert.equal(
    upstreamTarget('http://127.0.0.1:1', '/rest/v1/x?a=1').href,
    'http://127.0.0.1:1/rest/v1/x?a=1',
  );
});

test('a mode change needs a JSON request with no Origin header', async () => {
  await withProxy(async ({ control, proxy }) => {
    const body = JSON.stringify({ mode: 'offline' });
    const plain = await fetch(`${control}/mode`, {
      method: 'POST',
      body,
      headers: { 'content-type': 'text/plain' },
    });
    assert.equal(plain.status, 403);
    const crossSite = await fetch(`${control}/mode`, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json', origin: 'https://example.invalid' },
    });
    assert.equal(crossSite.status, 403);
    assert.equal((await (await fetch(`${control}/stats`)).json()).mode, 'pass');
    assert.equal(proxy.stats().refused, 0);
  });
});

test('setMode offline cuts an open keep-alive connection, and an unknown mode throws', async () => {
  await withProxy(async ({ base, proxy }) => {
    const port = Number(new URL(base).port);
    // A keep-alive agent leaves the connection idle and open after the reply; only the proxy can cut it.
    const agent = new Agent({ keepAlive: true });
    const closed = await new Promise((resolve) => {
      let socket;
      const req = request({ host: '127.0.0.1', port, path: '/auth/v1/user', agent }, (res) => {
        res.resume();
        res.on('end', () => {
          // The agent takes the socket back after the reply, so hold the one captured below.
          setImmediate(() => {
            assert.equal(socket.destroyed, false, 'the keep-alive socket should still be open');
            const timer = setTimeout(() => resolve(false), 1000);
            socket.on('close', () => {
              clearTimeout(timer);
              resolve(true);
            });
            proxy.setMode({ mode: 'offline' });
          });
        });
      });
      req.on('socket', (s) => {
        socket = s;
      });
      req.end();
    });
    agent.destroy();
    assert.equal(closed, true);
    assert.throws(() => proxy.setMode({ mode: 'chaos' }), /Unknown proxy mode/);
    assert.throws(() => proxy.setMode({ mode: 'lose-response', kinds: [] }), /Unknown proxy mode/);
  });
});

test('offline refuses at once, without waiting for the network delay', async () => {
  await withProxy(
    async ({ base, proxy }) => {
      proxy.setMode({ mode: 'offline' });
      const started = Date.now();
      await assert.rejects(fetch(`${base}/auth/v1/user`));
      assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
    },
    { profile: { downKbps: 0, upKbps: 0, rttMs: 3000 } },
  );
});

test('a switch to offline during the upload delay stops the request before the server', async () => {
  await withProxy(
    async ({ base, proxy }) => {
      const before = received.length;
      const pending = fetch(`${base}/auth/v1/user`).catch(() => 'failed');
      await new Promise((done) => setTimeout(done, 100));
      proxy.setMode({ mode: 'offline' });
      assert.equal(await pending, 'failed');
      await new Promise((done) => setTimeout(done, 400)); // past the 300 ms upload delay
      assert.equal(received.length, before, 'nothing reached the server');
      assert.equal(proxy.log().at(-1).outcome, 'refused');
    },
    { profile: { downKbps: 0, upKbps: 0, rttMs: 600 } },
  );
});

test('a large reply is delayed by its download time, not its upload time', async () => {
  await withProxy(
    async ({ base }) => {
      const started = Date.now();
      assert.equal((await (await fetch(`${base}/big`)).text()).length, 32_000);
      assert.ok(Date.now() - started >= 950, `took ${Date.now() - started} ms`);
    },
    { profile: { downKbps: 256, upKbps: 100_000, rttMs: 0 } },
  );
});

test('a lost reply keeps the server status, and an unreachable upstream is a 502 logged as error', async () => {
  await withProxy(async ({ base, control, proxy }) => {
    await post(`${control}/mode`, JSON.stringify({ mode: 'lose-response', kinds: ['set.commit'] }));
    assert.equal((await post(`${base}/fail`, commit('op-x'))).status, 500);
    await assert.rejects(post(`${base}/rest/v1/rpc/apply_operation_v1`, commit('op-y')));
    await settle();
    assert.deepEqual(
      proxy.log().map((e) => [e.outcome, e.status]),
      [
        ['passed', 500],
        ['lost', 200],
      ],
    );
  });
  const dead = createFaultProxy({ upstream: 'http://127.0.0.1:9' });
  const { port } = await dead.listen(0, 0);
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/auth/v1/user`)).status, 502);
    assert.equal(dead.log().at(-1).outcome, 'error');
  } finally {
    await dead.close();
  }
});

// G19.app: the card request can be left unanswered, so the screen stays on the copy kept on the phone for a reference picture.
test('hold leaves a listed path unanswered and unforwarded, and every other path passes', async () => {
  await withProxy(async ({ base, proxy }) => {
    received.length = 0;
    proxy.setMode({ mode: 'hold', paths: ['/rest/v1/rpc/my_gym_card_v1'] });
    const aborted = AbortSignal.timeout(300);
    await assert.rejects(
      fetch(`${base}/rest/v1/rpc/my_gym_card_v1`, { method: 'POST', body: '{}', signal: aborted }),
    );
    const other = await fetch(`${base}/rest/v1/profiles`);
    assert.equal(other.status, 200);
    await settle();
    assert.deepEqual(
      proxy.log().map((e) => [e.path, e.outcome]),
      [
        ['/rest/v1/rpc/my_gym_card_v1', 'held'],
        ['/rest/v1/profiles', 'passed'],
      ],
    );
    assert.equal(
      received.some((r) => r.url.includes('my_gym_card_v1')),
      false,
    );
  });
});

test('hold without a list of paths is refused', async () => {
  await withProxy(async ({ proxy }) => {
    assert.throws(() => proxy.setMode({ mode: 'hold' }), /Unknown proxy mode/);
    assert.throws(() => proxy.setMode({ mode: 'hold', paths: [] }), /Unknown proxy mode/);
  });
});
