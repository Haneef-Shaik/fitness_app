// QA-3.rest, AC30 and AC32 on the phone: the account worker as a real process beside the journey. A journey starts it (held at a step,
// so it can be killed there), kills it with SIGKILL, starts it again and waits for the job. Everything here runs on the journey replay
// only: the worker is the CLI of scripts/backend (loopback only, never the shared stack) and the database reads go through psql in
// the replay's own container.
//
// Actions (`args.action`):
//   start     { name, hold?, lease? }   spawn a worker; `hold` is the step at which it parks (export:built, erase:objects)
//   kill      { name, kind }            wait for its hold on the member's job, then kill -9 it
//   finish    { name, kind, attempts }  start an unheld worker `name` and wait until the member's job has succeeded; check it ran once
//   count     { sets }                  the member's sets on the server (a set logged while the worker was down arrived once)
//   backdate  {}                        the erasure's upload-URL wait is moved, not waited for (as verify-erasure does)
//   gone      {}                        nothing of the member is left in the profile, the work tables or the tombstone register but one tombstone
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { database, exec, rows, scalar } from '../../backend/account-harness.mjs';
import { REPO_ROOT } from '../../backend/local-stack.mjs';
import { JOURNEY_API_URL, JOURNEY_PROJECT_ID } from '../config.mjs';

const CLI = join(REPO_ROOT, 'scripts/backend/account-worker-cli.mjs');
const KINDS = Object.freeze({ export: 'account.export', erasure: 'account.erase' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOLDS = /^(export|erase):[a-z-]+$/;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(what, read, ms = 90_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(500);
  }
}

/** The worker's working directory, its tombstone register and its children, made once per journey and removed with it. */
function workspace(state) {
  if (state.worker) return state.worker;
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-qa3rest-wk-'));
  const tombstones = join(dir, 'register');
  mkdirSync(tombstones);
  const worker = { dir, tombstones, children: new Map(), n: 0 };
  state.worker = worker;
  const killAll = () => {
    for (const w of worker.children.values()) if (alive(w)) w.child.kill('SIGKILL');
  };
  // A runner that is interrupted must not leave a worker that holds the replay's key and keeps claiming jobs.
  const removeDir = () => rmSync(dir, { recursive: true, force: true });
  const onExit = () => {
    killAll();
    removeDir();
  };
  process.once('exit', onExit);
  state.cleanups.push(() => {
    killAll();
    process.removeListener('exit', onExit);
    removeDir();
  });
  return worker;
}

const alive = (w) => w.child.exitCode === null && w.child.signalCode === null;

/** kill -9 and wait for the exit; a finished worker must not stay behind and take the next job of the journey. */
async function stopWorker(w) {
  if (alive(w)) w.child.kill('SIGKILL');
  return w.exited;
}

function startWorker(ws, keys, { name, hold, lease = 15 }) {
  if (ws.children.has(name)) throw new Error(`worker ${name} is already started`);
  if (hold && !HOLDS.test(hold)) throw new Error(`not a worker step: ${hold}`);
  const id = `qa3rest-journey-${name}-${(ws.n += 1)}`;
  const marker = join(ws.dir, `${id}.marker`);
  const env = {
    PATH: process.env.PATH,
    ACCOUNT_API_URL: JOURNEY_API_URL,
    ACCOUNT_SECRET_KEY: keys.secretKey,
    TOMBSTONE_DIR: ws.tombstones,
    WORKER_ID: id,
    WORKER_LOG: join(ws.dir, 'worker.log'),
    WORKER_POLL_MS: '300',
    WORKER_LEASE_SECONDS: String(lease),
    ...(hold ? { WORKER_HOLD_AT: hold, WORKER_HOLD_MARKER: marker } : {}),
  };
  const child = spawn(process.execPath, [CLI], { env, stdio: 'ignore' });
  const exited = new Promise((done) =>
    child.once('exit', (code, signal) => done({ code, signal })),
  );
  const worker = { id, child, marker, exited, hold: hold ?? null };
  ws.children.set(name, worker);
  return worker;
}

const jobOf = (db, accountId, kind) =>
  rows(
    db,
    `select id, status, attempts, lease_owner, last_error_code from private.jobs where user_id = '${accountId}' and kind = '${kind}' order by created_at desc limit 1`,
  )[0] ?? null;

export async function run({ account, keys, args = {}, stackDir, state, open = database }) {
  if (!stackDir)
    throw new Error('the account worker steps need --stack-dir (the replay directory)');
  if (!UUID.test(account.id)) throw new Error('not a member id');
  const kind = KINDS[args.kind];
  if (['kill', 'finish'].includes(args.action) && !kind)
    throw new Error(`kind must be export or erasure, not ${args.kind}`);
  const db = open({ projectDir: stackDir }, { apiUrl: JOURNEY_API_URL });
  // The directory's ports are checked by `supabase status`; its container name comes from its config.toml. Both must be the journey replay's.
  if (db.container !== `supabase_db_${JOURNEY_PROJECT_ID}`)
    throw new Error(`refusing: ${db.container} is not the journey replay's database`);
  const ws = workspace(state);
  const problems = [];
  const events = [];

  if (args.action === 'start') {
    const w = startWorker(ws, keys, args);
    events.push({ started: w.id, hold: w.hold });
  } else if (args.action === 'kill') {
    const w = ws.children.get(args.name);
    if (!w) throw new Error(`no worker ${args.name}`);
    const job = await until('the member’s job', () => jobOf(db, account.id, kind));
    const at = await until(`${w.id} to reach its hold`, () =>
      existsSync(w.marker) ? JSON.parse(readFileSync(w.marker, 'utf8')) : null,
    );
    if (at.jobId !== job.id) problems.push('the held worker is on another job than the member’s');
    w.child.kill('SIGKILL');
    const ended = await stopWorker(w);
    if (ended.signal !== 'SIGKILL') problems.push(`the worker ended with ${JSON.stringify(ended)}`);
    events.push({
      killed: w.id,
      at: at.step,
      signal: ended.signal,
      status: jobOf(db, account.id, kind)?.status,
    });
  } else if (args.action === 'finish') {
    const w = startWorker(ws, keys, { name: args.name, hold: null, lease: args.lease ?? 15 });
    const done = await until(
      `the ${args.kind} job to succeed`,
      () => {
        const job = jobOf(db, account.id, kind);
        if (job?.status === 'failed' || job?.status === 'needs_attention')
          throw new Error(`the job is ${job.status} (${job.last_error_code})`);
        return job?.status === 'succeeded' ? job : null;
      },
      args.waitMs ?? 120_000,
    );
    await stopWorker(w);
    events.push({ finishedBy: w.id, attempts: done.attempts });
    if (args.attempts !== undefined && done.attempts !== args.attempts)
      problems.push(`the job was claimed ${done.attempts} times, expected ${args.attempts}`);
    if (args.kind === 'export') {
      const files = Number(
        scalar(db, `select count(*) from private.account_exports where job_id = '${done.id}'`),
      );
      events.push({ bundles: files });
      if (files !== 1) problems.push(`${files} export bundles, expected exactly one`);
    }
  } else if (args.action === 'count') {
    const read = () =>
      Number(
        scalar(db, `select count(*) from public.performed_sets where owner_id = '${account.id}'`),
      );
    // The set leaves the phone's outbox a moment after the screen shows it: wait for it, then look again to see it did not arrive twice.
    const sets = await until(
      `${args.sets} set(s) on the server`,
      () => (read() === args.sets ? args.sets : null),
      args.waitMs ?? 30_000,
    ).catch(() => read());
    await sleep(2000);
    const after = read();
    events.push({ sets, after });
    if (after !== args.sets) problems.push(`${after} sets on the server, expected ${args.sets}`);
  } else if (args.action === 'backdate') {
    const job = jobOf(db, account.id, KINDS.erasure);
    if (!job) throw new Error('no erasure job to move');
    exec(
      db,
      `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where job_id = '${job.id}';
       update private.jobs set run_after = now() where id = '${job.id}'`,
    );
    events.push({ moved: 'the upload-URL wait (7600 s)', job: job.id });
  } else if (args.action === 'gone') {
    const profile = Number(
      scalar(db, `select count(*) from public.profiles where id = '${account.id}'`),
    );
    const authUser = Number(
      scalar(db, `select count(*) from auth.users where id = '${account.id}'`),
    );
    const sets = Number(
      scalar(db, `select count(*) from public.performed_sets where owner_id = '${account.id}'`),
    );
    const tombstones = readdirSync(ws.tombstones).length;
    events.push({ profile, authUser, sets, tombstones });
    if (profile + authUser + sets !== 0) problems.push('a personal row of the member is left');
    if (tombstones !== 1) problems.push(`${tombstones} tombstones, expected exactly one`);
  } else throw new Error(`unknown action: ${args.action}`);
  return { problems, events: [{ action: args.action, ...Object.assign({}, ...events) }] };
}
