import { createServer } from 'node:http';
import { startFakeIssuer } from './fake-oidc-issuer.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { FAKE_CLIENT_ID, FAKE_ISSUER_PORT, FAKE_ISSUER_URL, MINT_PORT } from './replay-auth.mjs';

// The journey driver's side of SC-5's local Google and Apple sign-in. The app (a build made with
// EXPO_PUBLIC_AUTH_FAKE_OIDC_URL, never a normal build) stands in for the native sheet by asking this endpoint for an ID
// token carrying its hashed nonce. The token is signed by the fake OIDC issuer (fake-oidc-issuer.mjs) that the SC-5 replay's
// GoTrue trusts through its generic OIDC slot. Nothing real is involved: the subjects and emails are synthetic.
//
// The driver says who the next "provider account" is, then taps the button:
//   POST /next    {"sub": "...", "email": "...", "emailVerified": true, "name": "..."}   -> 204
//   POST /cancel                                                                         -> 204 (the next sheet is cancelled)
//   GET  /mint?provider=google|apple&nonce=<hashed nonce>  (the app)  -> 200 {"idToken": "..."} | 204 cancelled | 409 none queued
// One queued answer is used once. It listens on 127.0.0.1 only; the emulator reaches it as http://10.0.2.2:<port>.

const MAX_BODY = 4096;
const PROVIDERS = new Set(['google', 'apple']);
const NONCE = /^[0-9a-f]{16,128}$/;

function readJson(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        request.destroy();
      } else chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('body is not JSON'));
      }
    });
    request.on('error', reject);
  });
}

/** A queued answer from a request body, or an error text. The subject and email must be plain strings. */
export function parseAccount(body) {
  if (typeof body !== 'object' || body === null) return { error: 'expected an object' };
  const { sub, email, emailVerified = true, name } = body;
  if (typeof sub !== 'string' || !/^[\w.-]{1,128}$/.test(sub))
    return { error: 'sub must be a short plain string' };
  if (typeof email !== 'string' || !/^[^\s@]{1,64}@[^\s@]{1,128}$/.test(email))
    return { error: 'email must look like an address' };
  if (typeof emailVerified !== 'boolean') return { error: 'emailVerified must be a boolean' };
  if (name !== undefined && (typeof name !== 'string' || name.length > 80))
    return { error: 'name must be a short string' };
  return { account: { sub, email, emailVerified, ...(name === undefined ? {} : { name }) } };
}

/** The request handler. `issuer.idToken` signs the token; the queue holds at most one answer. */
export function createMintHandler(issuer) {
  let queued = null; // { account } | { cancel: true } | null
  const reply = (response, status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  return async function handle(request, response) {
    const url = new URL(request.url ?? '/', 'http://local');
    try {
      if (request.method === 'POST' && url.pathname === '/next') {
        const parsed = parseAccount(await readJson(request));
        if (parsed.error) return reply(response, 400, { error: parsed.error });
        queued = { account: parsed.account };
        return reply(response, 204);
      }
      if (request.method === 'POST' && url.pathname === '/cancel') {
        queued = { cancel: true };
        return reply(response, 204);
      }
      if (request.method === 'GET' && url.pathname === '/mint') {
        const provider = url.searchParams.get('provider') ?? '';
        const nonce = url.searchParams.get('nonce') ?? '';
        if (!PROVIDERS.has(provider)) return reply(response, 400, { error: 'unknown provider' });
        if (!NONCE.test(nonce)) return reply(response, 400, { error: 'nonce must be hex' });
        const next = queued;
        queued = null;
        if (!next) return reply(response, 409, { error: 'no provider account queued' });
        if (next.cancel) return reply(response, 204);
        return reply(response, 200, { idToken: issuer.idToken({ ...next.account, nonce }) });
      }
      return reply(response, 404, { error: 'not_found' });
    } catch (failure) {
      return reply(response, 400, {
        error: failure instanceof Error ? failure.message : 'bad request',
      });
    }
  };
}

/** Starts the mint endpoint on 127.0.0.1:`port` (0 picks a free one). Resolves to { port, close }. */
export async function startMintServer({ issuer, port = MINT_PORT }) {
  const server = createServer(createMintHandler(issuer));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (invokedDirectly(import.meta.url)) {
  const issuer = await startFakeIssuer({
    port: FAKE_ISSUER_PORT,
    issuer: FAKE_ISSUER_URL,
    audience: FAKE_CLIENT_ID,
  });
  const mint = await startMintServer({ issuer });
  process.stdout.write(
    `fake issuer on 127.0.0.1:${FAKE_ISSUER_PORT} (GoTrue: ${FAKE_ISSUER_URL}); mint endpoint on 127.0.0.1:${mint.port} (emulator: http://10.0.2.2:${mint.port})\n`,
  );
  const stop = async () => {
    await mint.close();
    await issuer.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
