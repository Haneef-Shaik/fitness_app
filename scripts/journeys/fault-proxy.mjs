import { createServer, request as httpRequest } from 'node:http';
import { NETWORK_PROFILES } from './config.mjs';

// The journeys' fault injector: an HTTP proxy between the app (through `adb reverse`) and the replay's API.
// Modes, switched from the host through a separate control port the device never sees:
//   pass           forward everything (with the network profile's delays)
//   offline        destroy every app connection before anything reaches the server (no network)
//   hold           never answer (and never forward) a request for a listed path: the screen waiting for it stays as it is
//   lose-response  forward an apply_operation_v1 call of a listed kind, let the server commit it, read the whole
//                  reply, then destroy the app's connection without answering (PRD AC14 "lose network response")
// Each app request is logged with its outcome and, for operations, the operation id and kind, so the runner can prove
// a fault really happened. Bodies are never logged: they hold tokens and member data.

const MODES = ['pass', 'offline', 'lose-response', 'hold'];
const OPERATION_PATH = '/rest/v1/rpc/apply_operation_v1';
const HOP_BY_HOP = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection'];
const MAX_BODY = 8 * 1024 * 1024;

/** Milliseconds to move `bytes` at `kbps` kilobits per second; 0 kbps means unshaped. */
export function transferDelayMs(bytes, kbps) {
  return kbps > 0 ? Math.round((bytes * 8) / kbps) : 0;
}

/** The operation an app request carries, or null. Only the id, kind and entity id are kept. */
export function describeOperation(path, body) {
  if (path.split('?')[0] !== OPERATION_PATH) return null;
  try {
    const operation = JSON.parse(body)?.p_operation;
    if (typeof operation?.id !== 'string' || typeof operation?.kind !== 'string') return null;
    return { id: operation.id, kind: operation.kind, entityId: operation.entityId ?? null };
  } catch {
    return null;
  }
}

const wait = (ms) => (ms > 0 ? new Promise((done) => setTimeout(done, ms)) : Promise.resolve());

function readBody(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        stream.destroy();
      } else chunks.push(chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

const withoutHopByHop = (headers) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => !HOP_BY_HOP.includes(name.toLowerCase())),
  );

/**
 * The upstream URL for an app request, or null. Only origin-form targets ("/path?query") are forwarded, so an
 * absolute ("http://host/...") or scheme-relative ("//host/...") target can never turn the proxy into an open
 * forward proxy to the host's loopback, its LAN or the internet.
 */
export function upstreamTarget(upstream, url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null;
  const origin = new URL(upstream).origin;
  const target = new URL(origin + url);
  return target.origin === origin ? target : null;
}

function forward(target, req, body) {
  return new Promise((resolve, reject) => {
    const out = httpRequest(
      target,
      {
        method: req.method,
        headers: {
          ...withoutHopByHop(req.headers),
          host: target.host,
          'content-length': body.length,
        },
      },
      (res) => readBody(res).then((data) => resolve({ res, data }), reject),
    );
    out.on('error', reject);
    out.end(body);
  });
}

function validMode(input) {
  if (!input || !MODES.includes(input.mode)) return null;
  if (input.mode === 'hold') {
    const paths = input.paths;
    if (!Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string'))
      return null;
    return { mode: input.mode, kinds: [], paths: [...paths] };
  }
  if (input.mode !== 'lose-response') return { mode: input.mode, kinds: [] };
  const kinds = input.kinds;
  if (!Array.isArray(kinds) || !kinds.length || !kinds.every((k) => typeof k === 'string'))
    return null;
  return { mode: input.mode, kinds: [...kinds] };
}

/**
 * The control API on its own loopback port: GET /stats, GET /log, POST /mode. A mode change must be a JSON request
 * with no Origin header, so a web page open on the host cannot switch faults with a simple cross-site POST.
 */
function controlServer({ stats, log, setMode }) {
  return createServer(async (req, res) => {
    const reply = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.method === 'GET' && req.url === '/stats') return reply(200, stats());
    if (req.method === 'GET' && req.url === '/log') return reply(200, log());
    if (req.method !== 'POST' || req.url !== '/mode') return reply(404, { error: 'not found' });
    if (req.headers.origin || !/^application\/json\b/.test(req.headers['content-type'] ?? ''))
      return reply(403, { error: 'mode changes take a JSON request from the host only' });
    let input = null;
    try {
      input = JSON.parse((await readBody(req)).toString('utf8'));
    } catch {
      input = null;
    }
    if (!setMode(input)) return reply(400, { error: `mode must be one of ${MODES.join(', ')}` });
    return reply(200, { mode: stats().mode });
  });
}

/** A proxy to `upstream` (http://127.0.0.1:<port>) with the given network profile. Call listen(port, controlPort). */
export function createFaultProxy({ upstream, profile = NETWORK_PROFILES.none }) {
  let state = { mode: 'pass', kinds: [] };
  let entries = [];
  const sockets = new Set();
  const record = (entry) => {
    entries = [...entries, { at: new Date().toISOString(), ...entry }];
  };

  const refuse = (req, base) => {
    record({ ...base, outcome: 'refused' });
    req.socket.destroy();
  };

  async function handle(req, res) {
    const body = await readBody(req);
    const path = req.url ?? '/';
    const base = { method: req.method, path: path.split('?')[0] };
    const target = upstreamTarget(upstream, path);
    if (!target) {
      record({ ...base, outcome: 'rejected' });
      res.writeHead(400).end();
      return;
    }
    const operation = describeOperation(path, body.toString('utf8'));
    const entry = { ...base, operation };
    if (state.mode === 'offline') return refuse(req, entry);
    if (state.mode === 'hold' && state.paths.includes(base.path)) {
      // Left open on purpose; close() and the next offline mode destroy it.
      record({ ...entry, outcome: 'held' });
      return;
    }
    await wait(profile.rttMs / 2 + transferDelayMs(body.length, profile.upKbps));
    // Read the mode again after the upload delay: a switch to offline meanwhile means nothing reaches the server.
    const current = state;
    if (current.mode === 'offline') return refuse(req, entry);
    const { res: reply, data } = await forward(target, req, body);
    if (current.mode === 'lose-response' && operation && current.kinds.includes(operation.kind)) {
      record({ ...entry, status: reply.statusCode, outcome: 'lost' });
      req.socket.destroy();
      return;
    }
    await wait(profile.rttMs / 2 + transferDelayMs(data.length, profile.downKbps));
    // "passed" means the app received the whole reply; a connection closed first is "dropped".
    res.on('close', () =>
      record({
        ...entry,
        status: reply.statusCode,
        outcome: res.writableFinished ? 'passed' : 'dropped',
      }),
    );
    res.writeHead(reply.statusCode ?? 502, {
      ...withoutHopByHop(reply.headers),
      'content-length': data.length,
    });
    res.end(data);
  }

  const app = createServer((req, res) => {
    handle(req, res).catch(() => {
      record({ method: req.method, path: (req.url ?? '/').split('?')[0], outcome: 'error' });
      if (!res.headersSent) res.writeHead(502).end();
      else req.socket.destroy();
    });
  });
  app.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  const stats = () => ({
    passed: entries.filter((e) => e.outcome === 'passed').length,
    lost: entries.filter((e) => e.outcome === 'lost').length,
    refused: entries.filter((e) => e.outcome === 'refused').length,
  });

  const control = controlServer({
    stats: () => ({ mode: state.mode, ...stats() }),
    log: () => entries,
    setMode: (input) => setMode(input),
  });

  function setMode(input) {
    const next = validMode(input);
    if (!next) return false;
    state = next;
    if (next.mode === 'offline') for (const socket of sockets) socket.destroy();
    return true;
  }

  const listenOn = (server, port) =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => resolve(server.address().port));
    });

  return {
    async listen(port, controlPort) {
      return { port: await listenOn(app, port), controlPort: await listenOn(control, controlPort) };
    },
    stats,
    log: () => entries,
    setMode(input) {
      if (!setMode(input)) throw new Error(`Unknown proxy mode ${JSON.stringify(input)}`);
    },
    close() {
      for (const socket of sockets) socket.destroy();
      return Promise.all([
        new Promise((done) => app.close(done)),
        new Promise((done) => control.close(done)),
      ]);
    },
  };
}
