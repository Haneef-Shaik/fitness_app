import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startFakeIssuer } from './fake-oidc-issuer.mjs';
import { parseAccount, startMintServer } from './fake-oidc-mint.mjs';

// The journey driver's mint endpoint, on ephemeral loopback ports. No Docker, no Supabase, no real provider.
const NONCE = 'a'.repeat(64);

async function withMint(run) {
  const issuer = await startFakeIssuer({
    port: 0,
    issuer: 'http://host.docker.internal:56930',
    audience: 'fitlog-local-test',
  });
  const mint = await startMintServer({ issuer, port: 0 });
  const base = `http://127.0.0.1:${mint.port}`;
  try {
    await run(base);
  } finally {
    await mint.close();
    await issuer.close();
  }
}
const post = (base, path, body) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const decode = (token) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));

test('a queued account is minted once, with the hashed nonce, and then nothing is queued', async () => {
  await withMint(async (base) => {
    assert.equal((await fetch(`${base}/mint?provider=google&nonce=${NONCE}`)).status, 409);
    assert.equal(
      (await post(base, '/next', { sub: 'g-1', email: 'a@example.invalid', name: 'Arjun' })).status,
      204,
    );
    const response = await fetch(`${base}/mint?provider=google&nonce=${NONCE}`);
    assert.equal(response.status, 200);
    const claims = decode((await response.json()).idToken);
    assert.equal(claims.sub, 'g-1');
    assert.equal(claims.email, 'a@example.invalid');
    assert.equal(claims.email_verified, true);
    assert.equal(claims.nonce, NONCE);
    assert.equal(claims.aud, 'fitlog-local-test');
    assert.equal((await fetch(`${base}/mint?provider=apple&nonce=${NONCE}`)).status, 409);
  });
});

test('an unverified provider email is minted as unverified, so the server can refuse it', async () => {
  await withMint(async (base) => {
    await post(base, '/next', { sub: 'g-2', email: 'b@example.invalid', emailVerified: false });
    const claims = decode(
      (await (await fetch(`${base}/mint?provider=apple&nonce=${NONCE}`)).json()).idToken,
    );
    assert.equal(claims.email_verified, false);
  });
});

test('a cancelled sheet answers 204 once', async () => {
  await withMint(async (base) => {
    await post(base, '/cancel');
    assert.equal((await fetch(`${base}/mint?provider=google&nonce=${NONCE}`)).status, 204);
    assert.equal((await fetch(`${base}/mint?provider=google&nonce=${NONCE}`)).status, 409);
  });
});

test('bad input is refused and nothing is queued by it', async () => {
  await withMint(async (base) => {
    assert.equal((await fetch(`${base}/mint?provider=github&nonce=${NONCE}`)).status, 400);
    assert.equal((await fetch(`${base}/mint?provider=google&nonce=not-hex`)).status, 400);
    assert.equal(
      (await post(base, '/next', { sub: 'x y', email: 'a@example.invalid' })).status,
      400,
    );
    assert.equal((await post(base, '/next', { sub: 'ok', email: 'nope' })).status, 400);
    // An oversized body is cut off: the connection is closed (a fetch error) or the answer is 400, and never queued.
    const oversized = await fetch(`${base}/next`, {
      method: 'POST',
      body: 'x'.repeat(10_000),
    }).then(
      (response) => response.status,
      () => 'closed',
    );
    assert.ok(oversized === 400 || oversized === 'closed', String(oversized));
    assert.equal((await fetch(`${base}/mint?provider=google&nonce=${NONCE}`)).status, 409);
    assert.equal((await fetch(`${base}/elsewhere`)).status, 404);
    assert.equal((await fetch(`${base}/mint`, { method: 'POST' })).status, 404);
  });
});

test('parseAccount accepts plain subjects and rejects markup, spaces and wrong types', () => {
  assert.deepEqual(parseAccount({ sub: 'a-1', email: 'x@y.z' }).account, {
    sub: 'a-1',
    email: 'x@y.z',
    emailVerified: true,
  });
  for (const bad of [
    null,
    'text',
    { sub: '<s>', email: 'x@y.z' },
    { sub: 'a', email: 'x@y.z', emailVerified: 'yes' },
    { sub: 'a', email: 'x@y.z', name: 5 },
  ])
    assert.ok(parseAccount(bad).error, JSON.stringify(bad));
});
