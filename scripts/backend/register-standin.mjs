import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

// A local stand-in for the tombstone store (003 3.3): the S3 calls of a bucket with a retention lock, as the worker's
// write-only credential sees them. It holds the rules the real store must hold: an object is written once, its retention
// only grows, and that credential can neither read, list nor delete. `entries()` is the restore runbook's own read.

const COMPLIANCE = 'COMPLIANCE';

export async function registerStandIn({ port: listenOn = 0 } = {}) {
  const objects = new Map();
  const requests = [];
  const failures = [];
  const refusing = new Set();

  // S3 refuses a locked write that does not name its checksum algorithm (or send Content-MD5).
  const checked = (headers, body) =>
    headers['x-amz-sdk-checksum-algorithm'] === 'SHA256' &&
    headers['x-amz-checksum-sha256'] === createHash('sha256').update(body).digest('base64');

  const put = (name, headers, body) => {
    if (!checked(headers, body)) return 400;
    if (objects.has(name)) return headers['if-none-match'] === '*' ? 412 : 403;
    const until = Date.parse(headers['x-amz-object-lock-retain-until-date'] ?? '');
    if (headers['x-amz-object-lock-mode'] !== COMPLIANCE || Number.isNaN(until)) return 400;
    objects.set(name, { body, until });
    return 200;
  };
  const extend = (name, headers, body) => {
    if (!checked(headers, body)) return 400;
    const held = objects.get(name);
    if (!held) return 404;
    const until = Date.parse(/<RetainUntilDate>([^<]+)</.exec(body)?.[1] ?? '');
    if (!body.includes(`<Mode>${COMPLIANCE}</Mode>`) || Number.isNaN(until)) return 400;
    if (until < held.until) return 403;
    objects.set(name, { ...held, until });
    return 200;
  };

  const server = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url, 'http://stand-in');
      const name = url.pathname.split('/').pop();
      const body = Buffer.concat(chunks).toString('utf8');
      requests.push({
        method: request.method,
        path: url.pathname + url.search,
        headers: request.headers,
      });
      const planned = failures.shift() ?? (refusing.has(name) ? 500 : undefined);
      let status = 403;
      if (planned) status = planned;
      else if (request.method === 'PUT')
        status = (url.searchParams.has('retention') ? extend : put)(name, request.headers, body);
      response.writeHead(status);
      response.end(status === 403 ? '<Error><Code>AccessDenied</Code></Error>' : '');
    });
  });
  await new Promise((resolve) => server.listen(listenOn, '0.0.0.0', resolve));
  const { port } = server.address();

  return {
    port,
    url: `http://127.0.0.1:${port}/register`,
    requests,
    /** The next requests answer these statuses and change nothing. */
    failNext: (...statuses) => failures.push(...statuses),
    /** This object's requests answer 500 until `recover`. */
    refuse: (name) => refusing.add(name),
    recover: () => refusing.clear(),
    entries: () => [...objects.values()].map((object) => JSON.parse(object.body)),
    object: (name) => objects.get(name),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
