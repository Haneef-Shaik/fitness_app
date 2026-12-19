import { appendFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileRegister, runAccountJobs } from './account-worker.mjs';
import { invokedDirectly } from './local-stack.mjs';

// The account worker as a long-running process, for the crash test (QA-3.rest, AC32): it polls for account.* jobs, one at a time,
// and can be told to stop at a step (WORKER_HOLD_AT, for example "erase:objects" or "export:claimed") by writing the marker file
// and then waiting, so a test can `kill -9` it exactly there. It talks only to a loopback API with the service credential it is
// given in its environment; it never prints a key.
//   ACCOUNT_API_URL (http://127.0.0.1:<port>), ACCOUNT_SECRET_KEY, TOMBSTONE_DIR, WORKER_ID, WORKER_LOG (a file),
//   WORKER_HOLD_AT, WORKER_HOLD_MARKER, WORKER_LEASE_SECONDS (default 120), WORKER_POLL_MS (default 500)

const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
/** The shared local stack's ports (553xx) are never this worker's: it runs on a disposable replay only. */
const SHARED_STACK = /^http:\/\/127\.0\.0\.1:553\d\d$/;

export function serviceCall(apiUrl, secretKey) {
  if (!LOOPBACK.test(apiUrl)) throw new Error('The worker talks to a loopback API only');
  if (SHARED_STACK.test(apiUrl))
    throw new Error(
      'The worker never runs on the shared stack (553xx), only on a disposable replay',
    );
  return async (path, { method = 'GET', body } = {}) => {
    const response = await fetch(apiUrl + path, {
      method,
      redirect: 'manual',
      headers: {
        apikey: secretKey,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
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
    return { ok: response.ok, status: response.status, data };
  };
}

/** Waits for ever, with a timer so the process stays alive until it is killed. */
const parkUntilKilled = () => {
  setInterval(() => {}, 1 << 30);
  return new Promise(() => {});
};

/** A hold: the first time `step` is reached, the marker is written and the process parks (to be killed). */
export function holdAt(step, marker, park = parkUntilKilled) {
  let held = false;
  return async ({ job, step: reached }) => {
    if (!step || reached !== step || held) return;
    held = true;
    // Written whole and renamed into place, so a reader never sees a half-written marker.
    writeFileSync(
      `${marker}.tmp`,
      JSON.stringify({ step: reached, jobId: job.id, pid: process.pid }),
    );
    renameSync(`${marker}.tmp`, marker);
    await park();
  };
}

async function main(env = process.env) {
  const call = serviceCall(env.ACCOUNT_API_URL ?? '', env.ACCOUNT_SECRET_KEY ?? '');
  const register = fileRegister(env.TOMBSTONE_DIR);
  const log = (line) =>
    env.WORKER_LOG && appendFileSync(env.WORKER_LOG, `${new Date().toISOString()} ${line}\n`);
  const onStep = holdAt(env.WORKER_HOLD_AT, env.WORKER_HOLD_MARKER);
  log(`worker ${env.WORKER_ID} up (pid ${process.pid})`);
  for (;;) {
    const results = await runAccountJobs(call, {
      worker: env.WORKER_ID,
      register,
      limit: 1,
      leaseSeconds: Number(env.WORKER_LEASE_SECONDS ?? 120),
      onStep: async (event) => {
        log(`${event.step} ${event.job.id}`);
        await onStep(event);
      },
    });
    for (const r of results) log(`result ${JSON.stringify(r)}`);
    await new Promise((done) => setTimeout(done, Number(env.WORKER_POLL_MS ?? 500)));
  }
}

if (invokedDirectly(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`worker stopped: ${error.message}\n`);
    process.exitCode = 1;
  });
}
