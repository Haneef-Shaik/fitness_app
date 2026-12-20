import { fileURLToPath } from 'node:url';
import { assertStagingTarget, apiGet } from './deploy.mjs';
import { readNamed } from './env-file.mjs';

// PL-2 box 3: proves error monitoring end to end on staging.
//   node scripts/staging/monitoring-check.mjs server --env-file <.env.ops>    calls the deployed monitoring-check-v1 once
//   node scripts/staging/monitoring-check.mjs find <app|server> --env-file <.env.ops>    asks Sentry for the recent test events
// The server check uses the staging project's own service-role token, fetched into memory and never printed. Sentry is asked
// with SENTRY_AUTH_TOKEN, and only event ids and times are printed.

const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];
const TITLES = {
  app: { project: 'fitlog-app', title: 'monitoring check (app)' },
  server: { project: 'fitlog-server', title: 'monitoring check (server)' },
};

/** Calls the deployed check function once. Returns { eventId }. */
export async function invokeServerCheck({ env, api, fetchImpl = fetch }) {
  const call = api ?? apiGet(env.SUPABASE_ACCESS_TOKEN);
  const ref = await assertStagingTarget({ env, api: call });
  const response = await call(`/v1/projects/${ref}/api-keys?reveal=true`);
  if (!response.ok)
    throw new Error(`reading the staging keys failed with status ${response.status}`);
  const key = (await response.json()).find((entry) => entry.name === 'service_role')?.api_key;
  if (!key)
    throw new Error(
      'the staging project has no legacy service-role token for the function gateway',
    );
  const result = await fetchImpl(`https://${ref}.supabase.co/functions/v1/monitoring-check-v1`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: '{}',
  });
  if (!result.ok) throw new Error(`monitoring-check-v1 answered with status ${result.status}`);
  const body = await result.json();
  if (!body.eventId) throw new Error('monitoring-check-v1 sent no event');
  return { eventId: body.eventId, delivered: body.delivered === true };
}

/** The recent events of a Sentry project whose title contains `title`, polling up to `attempts` times. */
export async function findEvents({
  org,
  project,
  title,
  token,
  fetchImpl = fetch,
  attempts = 12,
  waitMs = 5000,
}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await fetchImpl(
      `https://sentry.io/api/0/projects/${org}/${project}/events/?statsPeriod=24h`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.status === 403) {
      throw new Error(
        'Sentry answered with status 403: SENTRY_AUTH_TOKEN has no event-read scope (OW-3 made it an org:ci token for source maps), so events cannot be read back through the API; the event id is the handle for the Sentry page',
      );
    }
    if (!response.ok) throw new Error(`Sentry answered with status ${response.status}`);
    const events = (await response.json())
      .filter((event) => String(event.title ?? event.message ?? '').includes(title))
      .map((event) => ({ eventId: event.eventID, createdAt: event.dateCreated }));
    if (events.length) return events;
    if (attempt + 1 < attempts && waitMs)
      await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  return [];
}

async function main(argv) {
  const at = argv.indexOf('--env-file');
  const file = at >= 0 ? argv[at + 1] : undefined;
  const env = file ? { ...process.env, ...readNamed(file, NAMES) } : process.env;
  const [command, which] = argv;
  if (command === 'server') {
    const { eventId, delivered } = await invokeServerCheck({ env });
    process.stdout.write(`server test event sent: ${eventId} (delivered: ${delivered})\n`);
    return 0;
  }
  if (command === 'find' && TITLES[which]) {
    const { SENTRY_AUTH_TOKEN, SENTRY_ORG } = readNamed(file, ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG']);
    const events = await findEvents({
      org: SENTRY_ORG,
      project: TITLES[which].project,
      title: TITLES[which].title,
      token: SENTRY_AUTH_TOKEN,
    });
    for (const event of events)
      process.stdout.write(
        `${which} test event received: ${event.eventId} at ${event.createdAt}\n`,
      );
    if (!events.length) process.stderr.write(`no ${which} test event found in the last 24 hours\n`);
    return events.length ? 0 : 1;
  }
  process.stderr.write(
    'usage: monitoring-check.mjs server|find app|find server --env-file <.env.ops>\n',
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    },
  );
}
