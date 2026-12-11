import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LOCAL_API_URL, REPO_ROOT, spawnRunner } from './local-stack.mjs';

// Shared plumbing for MB-1's identity suites (verify-auth-email, verify-onboarding, verify-identity-providers). The target
// is refused as local-stack.mjs refuses one: a loopback API URL that `supabase status` for the project reports exactly.
// Status output holds keys and is never printed. Every account a suite creates is synthetic (example.invalid) and removed.

const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
const WITHHELD = 'its output is withheld because it holds keys';
const OWNER_TABLES = [
  'consent_events',
  'mutation_outcomes',
  'workout_revisions',
  'performed_sets',
  'workout_sessions',
  'progress_photos',
  'assets',
  'body_entry_revisions',
  'body_entries',
  'goal_revisions',
  'goals',
  'meal_items',
  'nutrition_targets',
  'schedule_occurrences',
  'programme_schedules',
  'programmes',
  'foods',
  'exercises',
];

export async function resolveTarget({
  projectDir = REPO_ROOT,
  expectedApiUrl = LOCAL_API_URL,
  run = spawnRunner,
} = {}) {
  if (!LOOPBACK.test(expectedApiUrl))
    throw new Error(
      `The expected API URL ${expectedApiUrl} is not a loopback http://127.0.0.1:<port> URL; refusing`,
    );
  const out = await run(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', projectDir],
    { cwd: REPO_ROOT },
  );
  if (out.status !== 0)
    throw new Error(
      `supabase status ${out.status === null ? `did not run (${out.error})` : `failed (exit ${out.status})`}; ${WITHHELD}`,
    );
  let status;
  try {
    status = JSON.parse(out.stdout);
  } catch {
    throw new Error(`supabase status -o json did not print JSON; ${WITHHELD}`);
  }
  if (status?.API_URL !== expectedApiUrl)
    throw new Error(
      `Refusing to run against ${typeof status?.API_URL === 'string' ? status.API_URL : '(no API_URL)'}: expected ${expectedApiUrl}, the isolated local stack`,
    );
  const mailUrl = status.MAILPIT_URL ?? status.INBUCKET_URL;
  if (typeof mailUrl !== 'string' || !LOOPBACK.test(mailUrl))
    throw new Error('supabase status did not report a loopback local mailbox URL');
  if (![status.PUBLISHABLE_KEY, status.SECRET_KEY].every((key) => typeof key === 'string' && key))
    throw new Error(`supabase status did not print both API keys; ${WITHHELD}`);
  return {
    apiUrl: status.API_URL,
    mailUrl,
    publishableKey: status.PUBLISHABLE_KEY,
    secretKey: status.SECRET_KEY,
  };
}

export function brief({ status, data }) {
  if (Array.isArray(data)) return `HTTP ${status}, ${data.length} row(s)`;
  return `HTTP ${status} ${JSON.stringify({ code: data?.error_code ?? data?.code ?? null, message: data?.message ?? data?.msg ?? null })}`;
}

/** A client for one target plus a registry of the accounts it created, so cleanup removes exactly those. */
export function harness(target, { fetch: send = globalThis.fetch, runId = randomUUID() } = {}) {
  const users = new Set();
  async function call(path, { method = 'GET', body, token, admin = false, headers = {} } = {}) {
    const response = await send(target.apiUrl + path, {
      method,
      redirect: 'manual',
      headers: {
        apikey: admin ? target.secretKey : target.publishableKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return {
      ok: response.ok,
      status: response.status,
      data,
      location: response.headers.get('location'),
    };
  }
  const rpc = (name, body, token) => call(`/rest/v1/rpc/${name}`, { method: 'POST', body, token });
  let serial = 0;
  const email = (label) => `fitlog-mb1-${label}-${runId}-${++serial}@example.invalid`;
  const password = () => `${randomUUID()}aA1!`;
  const track = (id) => {
    if (typeof id === 'string') users.add(id);
    return id;
  };
  async function confirmedAccount(label) {
    const address = email(label);
    const secret = password();
    const created = await call('/auth/v1/admin/users', {
      method: 'POST',
      admin: true,
      body: { email: address, password: secret, email_confirm: true },
    });
    assert.equal(created.ok, true, `Creating the ${label} fixture failed: ${brief(created)}`);
    track(created.data.id);
    return { id: created.data.id, email: address, password: secret };
  }
  async function signIn(address, secret) {
    return call('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: address, password: secret },
    });
  }
  async function token(account) {
    const login = await signIn(account.email, account.password);
    assert.equal(login.ok, true, `Fixture sign-in failed: ${brief(login)}`);
    return login.data.access_token;
  }
  async function userIdByEmail(address) {
    for (let page = 1; page <= 50; page++) {
      const list = await call(`/auth/v1/admin/users?page=${page}&per_page=200`, { admin: true });
      const found = list.data?.users?.find((user) => user.email === address);
      if (found) return found.id;
      if (!list.data?.users?.length) return null;
    }
    return null;
  }
  /** Deletes this run's own rows and accounts, children first. Returns the names of anything it could not remove. */
  async function cleanup() {
    const problems = [];
    if (!users.size) return problems;
    const filter = encodeURIComponent(`in.(${[...users].join(',')})`);
    for (const table of OWNER_TABLES) {
      // consent_events are append-only and leave only with their account, so the account delete below removes them.
      if (table === 'consent_events') continue;
      const out = await call(`/rest/v1/${table}?owner_id=${filter}`, {
        method: 'DELETE',
        admin: true,
      }).catch((error) => ({ ok: false, status: 0, data: { message: error.message } }));
      if (!out.ok) problems.push(`${table} (${brief(out)})`);
    }
    for (const user of users) {
      const out = await call(`/auth/v1/admin/users/${user}`, {
        method: 'DELETE',
        admin: true,
      }).catch((error) => ({ ok: false, status: 0, data: { message: error.message } }));
      if (!out.ok) problems.push(`account ${user} (${brief(out)})`);
    }
    return problems;
  }
  return {
    call,
    rpc,
    email,
    password,
    track,
    confirmedAccount,
    signIn,
    token,
    userIdByEmail,
    cleanup,
    runId,
  };
}

/** The auth link (`/auth/v1/verify?...`) in a message body, with HTML entities decoded. */
export function verifyLink(text, type) {
  const links = [
    ...String(text).matchAll(/https?:\/\/[^\s"'<>()]+\/auth\/v1\/verify\?[^\s"'<>()]+/g),
  ].map((match) => match[0].replace(/&amp;/g, '&'));
  const link = links.find((candidate) => new URL(candidate).searchParams.get('type') === type);
  if (!link) throw new Error(`No ${type} link in the message`);
  return link;
}

/** Waits for the newest message to `address` in the local mailbox (Mailpit) whose id is not in `seen`. */
export async function nextMail(
  mailUrl,
  address,
  { seen = new Set(), send = globalThis.fetch, timeoutMs = 15_000 } = {},
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const search = await send(
      `${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`,
    );
    const list = search.ok ? await search.json() : { messages: [] };
    const fresh = (list.messages ?? []).find((message) => !seen.has(message.ID));
    if (fresh) {
      const message = await (await send(`${mailUrl}/api/v1/message/${fresh.ID}`)).json();
      seen.add(fresh.ID);
      return {
        id: fresh.ID,
        subject: message.Subject,
        text: `${message.Text ?? ''}\n${message.HTML ?? ''}`,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No new message for ${address} within ${timeoutMs} ms`);
}

/** Runs named checks, prints TAP-like lines, and returns the failures. */
export function checker(io) {
  const results = [];
  return {
    async check(name, run) {
      try {
        await run();
        results.push({ name, ok: true });
        io.stdout.write(`ok - ${name}\n`);
      } catch (error) {
        results.push({ name, ok: false });
        io.stdout.write(`not ok - ${name}\n  ${String(error?.message ?? error).split('\n')[0]}\n`);
      }
    },
    results,
    failures: () => results.filter((result) => !result.ok).map((result) => result.name),
  };
}

/** Standard main(): resolve the target, run the suite, always clean up, and fail when cleanup fails. */
export async function runSuite(
  name,
  suite,
  { io = process, fetch: send = globalThis.fetch, ...options } = {},
) {
  let target;
  try {
    target = await resolveTarget(options);
  } catch (error) {
    io.stderr.write(`${name} refused: ${error.message}\n`);
    return 1;
  }
  const h = harness(target, { fetch: send });
  const c = checker(io);
  let code = 1;
  try {
    await suite({ target, h, check: c.check, io, send, options });
    const failures = c.failures();
    io.stdout.write(
      failures.length
        ? `\n${failures.length} of ${c.results.length} ${name} checks failed: ${failures.join('; ')}\n`
        : `\n${name} passed, ${c.results.length} checks on ${target.apiUrl}\n`,
    );
    code = failures.length || !c.results.length ? 1 : 0;
  } catch (error) {
    io.stderr.write(`${name} setup failed: ${String(error?.message ?? error).split('\n')[0]}\n`);
  } finally {
    const problems = await h.cleanup();
    if (problems.length) {
      io.stderr.write(`Fixture cleanup needs attention: ${problems.join('; ')}\n`);
      code = 1;
    }
  }
  return code;
}
