import { createServer } from 'node:http';
import { invokedDirectly } from './local-stack.mjs';

// The local test sink for alerts (PL-9): an HTTP server on 127.0.0.1 that keeps what is posted to it. It stands in for the
// monitoring service until OW-19 wires a real one. Run it directly to watch alerts by hand:
//   node scripts/backend/ops-sink.mjs [port]

const MAX_BODY = 64 * 1024;

export async function startSink({ port = 0, onAlert = () => undefined } = {}) {
  const received = [];
  const server = createServer((request, response) => {
    let text = '';
    request.on('data', (chunk) => {
      text += chunk;
      if (text.length > MAX_BODY) request.destroy();
    });
    request.on('end', () => {
      try {
        const alert = { path: request.url, body: JSON.parse(text), at: new Date().toISOString() };
        received.push(alert);
        onAlert(alert);
        response.writeHead(204).end();
      } catch {
        response.writeHead(400).end();
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    received,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

if (invokedDirectly(import.meta.url)) {
  const sink = await startSink({
    port: Number(process.argv[2] ?? 0),
    onAlert: (alert) => process.stdout.write(`${JSON.stringify(alert)}\n`),
  });
  process.stdout.write(`listening on ${sink.url}/page and ${sink.url}/ticket\n`);
}
