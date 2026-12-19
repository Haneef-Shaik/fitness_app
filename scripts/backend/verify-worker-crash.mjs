import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  database,
  exec,
  okData,
  rows,
  scalar,
  seedMember,
  serviceRpc,
} from './account-harness.mjs';
import { runFoodSuite } from './food-harness.mjs';
import { brief } from './identity-harness.mjs';
import { invokedDirectly, LOCAL_API_URL, REPO_ROOT } from './local-stack.mjs';
import { activeMember, applyOk, operation } from './plans-harness.mjs';
import { setOp, startOp } from './logging-harness.mjs';

// QA-3.rest, AC32 (PRD 22.3, 25): the account worker is a real process, killed with `kill -9` in the middle of an export job
// and of an erasure job (twice, at two different steps) and started again. Each job completes exactly once: one export bundle,
// one tombstone, one erasure, no double erase. While the worker is down a set another member logs (and replays under the same
// operation id) syncs once, and the member's own reads say what is true (the job is not ready; the account is being erased).
// Time is moved, not waited for: a dead worker's lease is expired in the database, as verify-erasure does.

const CLI = join(REPO_ROOT, 'scripts/backend/account-worker-cli.mjs');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, read, ms = 45_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

async function untrackedMember(h, label) {
  const email = h.email(label);
  const password = h.password();
  const created = await h.call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { email, password, email_confirm: true },
  });
  assert.equal(created.ok, true, brief(created));
  const account = { id: created.data.id, email, password };
  return activeMember({ ...h, confirmedAccount: async () => account }, label, []);
}

export async function suite({ h, check, ids, options, target }) {
  const db = database(options, target);
  if (db.apiUrl === LOCAL_API_URL)
    throw new Error('verify-worker-crash kills a worker and moves time: a disposable replay only');
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-qa3rest-crash-'));
  const tombstones = join(dir, 'register');
  mkdirSync(tombstones);
  const children = [];
  let n = 0;
  /** A worker process (the CLI). `hold` is the step at which it stops and waits to be killed. */
  const startWorker = (hold) => {
    n += 1;
    const id = `qa3rest-worker-${n}`;
    const marker = join(dir, `${id}.marker`);
    const env = {
      PATH: process.env.PATH,
      ACCOUNT_API_URL: target.apiUrl,
      ACCOUNT_SECRET_KEY: target.secretKey,
      TOMBSTONE_DIR: tombstones,
      WORKER_ID: id,
      WORKER_LOG: join(dir, 'worker.log'),
      WORKER_POLL_MS: '300',
      ...(hold ? { WORKER_HOLD_AT: hold, WORKER_HOLD_MARKER: marker } : {}),
    };
    const child = spawn(process.execPath, [CLI], { env, stdio: 'ignore' });
    const exited = new Promise((done) =>
      child.once('exit', (code, signal) => done({ code, signal })),
    );
    children.push(child);
    return { id, child, marker, exited };
  };
  const killNine = async (w) => {
    w.child.kill('SIGKILL');
    return w.exited;
  };
  const held = async (w, jobId) => {
    const at = await until(
      `${w.id} to reach its hold`,
      () => existsSync(w.marker) && JSON.parse(readFileSync(w.marker, 'utf8')),
    );
    assert.equal(at.jobId, jobId, 'the worker holds the job under test, not a leftover one');
    return at;
  };
  const expireLease = (jobId) =>
    exec(
      db,
      `update private.jobs set lease_expires_at = now() - interval '1 second' where id = '${jobId}'`,
    );
  const job = (id) =>
    rows(
      db,
      `select status, attempts, lease_owner, last_error_code from private.jobs where id = '${id}'`,
    )[0];
  const fresh = async (member) => ({ ...member, token: await h.token(member) });

  let subject = await untrackedMember(h, 'crash-subject');
  const control = await activeMember(h, 'crash-control', ids);
  await seedMember(h, subject, target);
  await seedMember(h, control, target);
  const controlRows = () =>
    rows(
      db,
      `select entity, relation, owner_column from private.personal_entities where erase = 'purge' order by entity`,
    ).map((x) => [
      x.entity,
      Number(
        scalar(db, `select count(*) from ${x.relation} where ${x.owner_column} = '${control.id}'`),
      ),
    ]);
  const exportFiles = (jobId) =>
    scalar(db, `select count(*) from private.account_exports where job_id = '${jobId}'`);

  try {
    await check(
      'AC32 export: a worker killed (kill -9) while it holds an export job, then restarted, builds exactly one bundle',
      async () => {
        subject = await fresh(subject);
        const request = okData(
          await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, subject.token),
          'export request',
        );
        const jobId = scalar(
          db,
          `select id from private.jobs where kind = 'account.export' and user_id = '${subject.id}' order by created_at desc limit 1`,
        );
        assert.ok(request && jobId);
        const dueIn =
          Date.parse(scalar(db, `select deadline from private.jobs where id = '${jobId}'`)) -
          Date.now();
        assert.ok(
          dueIn > 23 * 3_600_000 && dueIn <= 24 * 3_600_000,
          `due within 24 hours: ${dueIn} ms`,
        );

        const w1 = startWorker('export:claimed');
        const at = await held(w1, jobId);
        assert.equal(at.step, 'export:claimed');
        assert.deepEqual(
          [job(jobId).status, job(jobId).lease_owner, job(jobId).attempts],
          ['running', w1.id, 1],
        );
        // While w1's lease is live a second worker must not take the job.
        const rival = startWorker();
        await sleep(3000);
        assert.deepEqual(
          [job(jobId).status, job(jobId).lease_owner, job(jobId).attempts],
          ['running', w1.id, 1],
          'a live lease keeps the job with its worker',
        );
        await killNine(rival);
        const died = await killNine(w1);
        assert.deepEqual(
          died,
          { code: null, signal: 'SIGKILL' },
          `the worker died by SIGKILL: ${JSON.stringify(died)}`,
        );
        assert.equal(exportFiles(jobId), 0, 'nothing was built');

        // The worker is down. The member sees the truth: the export is not ready, and no file can be fetched.
        const listed = okData(await h.rpc('account_exports_v1', {}, subject.token), 'exports');
        const mine = listed.find((x) => x.id === jobId || x.jobId === jobId);
        assert.ok(mine, `the request is listed: ${JSON.stringify(listed)}`);
        assert.equal(
          mine.status,
          'running',
          `the member is told it is still being prepared: ${JSON.stringify(mine)}`,
        );

        // While the worker is down another member logs a set and the phone replays it: it syncs once.
        const started = startOp(control);
        await applyOk(h, control, started.op);
        const commit = setOp(control, started.id, started.instanceId, 1, { loadKg: 55 });
        await applyOk(h, control, commit);
        const again = await h.rpc('apply_operation_v1', { p_operation: commit }, control.token);
        assert.equal(again.ok, true, brief(again));
        assert.equal(
          Number(
            scalar(
              db,
              `select count(*) from public.performed_sets where session_id = '${started.id}'`,
            ),
          ),
          1,
          'the replayed set is stored once',
        );

        expireLease(jobId);
        const w2 = startWorker();
        await until('the export to be built', () => job(jobId).status === 'succeeded');
        await killNine(w2);
        assert.equal(Number(exportFiles(jobId)), 1, 'exactly one bundle');
        assert.equal(job(jobId).attempts, 2, 'claimed twice (killed once), completed once');
        assert.equal(
          Number(
            scalar(
              db,
              `select count(*) from public.notifications where owner_id = '${subject.id}' and kind like '%export%'`,
            ),
          ),
          1,
          'one export-ready notice',
        );
        const manifest = okData(
          await h.rpc(
            'account_export_get_v1',
            {
              p_export: scalar(
                db,
                `select id from private.account_exports where job_id = '${jobId}'`,
              ),
            },
            subject.token,
          ),
          'bundle',
        );
        assert.doesNotMatch(
          JSON.stringify(manifest),
          new RegExp(control.id),
          "none of another member's ids",
        );
      },
    );

    await check(
      'AC32 export: a worker killed after the bundle was built but before it reported is not rebuilt: still one bundle and one notice',
      async () => {
        subject = await fresh(subject);
        okData(
          await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, subject.token),
          'second export request',
        );
        const jobId = scalar(
          db,
          `select id from private.jobs where kind = 'account.export' and user_id = '${subject.id}' and status = 'queued' order by created_at desc limit 1`,
        );
        const notices = () =>
          Number(
            scalar(
              db,
              `select count(*) from public.notifications where owner_id = '${subject.id}' and kind like '%export%'`,
            ),
          );
        const before = notices();
        const w = startWorker('export:built');
        await held(w, jobId);
        assert.equal(Number(exportFiles(jobId)), 1, 'the bundle exists at the moment of the kill');
        await killNine(w);
        expireLease(jobId);
        const again = startWorker();
        await until('the job to finish', () => job(jobId).status === 'succeeded');
        await killNine(again);
        assert.equal(Number(exportFiles(jobId)), 1, 'exactly one bundle after the restart');
        assert.equal(notices() - before, 1, 'exactly one export-ready notice');
      },
    );

    await check(
      'AC32 erasure: a worker killed at the object step and again at the last step, then restarted, erases once, in order, and touches nobody else',
      async () => {
        subject = await fresh(subject);
        const controlBefore = controlRows();
        exec(
          db,
          `update auth.sessions set created_at = now() - interval '2 minutes' where user_id = '${subject.id}'`,
        );
        const out = okData(
          await h.rpc(
            'account_deletion_request_v1',
            { p_operation_id: randomUUID(), p_confirmed: true, p_source: 'app' },
            subject.token,
          ),
          'erasure request',
        );
        const requestId = out.requestId;
        const jobId = scalar(
          db,
          `select job_id from private.account_erasures where id = '${requestId}'`,
        );
        const status = async () =>
          okData(
            await serviceRpc(h, 'account_deletion_status_v1', { p_request: requestId }),
            'status',
          ).status;
        assert.equal(await status(), 'in_progress');

        // Worker 3: tombstone, then the wait for upload URLs to die (deferred; time is moved), then it stops before the objects.
        const w3 = startWorker('erase:objects');
        await until('the tombstone', () => readdirSync(tombstones).length === 1);
        await until(
          'the job to be deferred',
          () =>
            job(jobId).status === 'queued' &&
            scalar(
              db,
              `select tombstoned_at is not null from private.account_erasures where id = '${requestId}'`,
            ),
        );
        exec(
          db,
          `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where id = '${requestId}';
         update private.jobs set run_after = now() where id = '${jobId}'`,
        );
        const at3 = await held(w3, jobId);
        assert.equal(at3.step, 'erase:objects');
        assert.deepEqual(await killNine(w3), { code: null, signal: 'SIGKILL' });
        assert.equal(
          Number(
            scalar(db, `select count(*) from storage.objects where name like '${subject.id}/%'`),
          ),
          1,
          'objects not yet deleted',
        );
        assert.equal(
          await status(),
          'in_progress',
          'the member is told the erasure is still running',
        );

        // Worker 4: after the lease is lost it clears objects and purges, and stops before the last step (the auth user).
        expireLease(jobId);
        const w4 = startWorker('erase:auth');
        const at4 = await held(w4, jobId);
        assert.equal(at4.step, 'erase:auth');
        assert.equal(
          Number(
            scalar(db, `select count(*) from storage.objects where name like '${subject.id}/%'`),
          ),
          0,
        );
        assert.equal(
          Number(scalar(db, `select count(*) from public.profiles where id = '${subject.id}'`)),
          0,
        );
        assert.equal(
          Number(scalar(db, `select count(*) from auth.users where id = '${subject.id}'`)),
          1,
          'the sign-in row is still there before the last step',
        );
        await killNine(w4);
        assert.equal(await status(), 'in_progress');

        // Worker 5 finishes it.
        expireLease(jobId);
        const w5 = startWorker();
        await until('the erasure to complete', async () => (await status()) === 'completed');
        await killNine(w5);
        assert.equal(readdirSync(tombstones).length, 1, 'one tombstone, appended once');
        assert.equal(
          JSON.parse(readFileSync(join(tombstones, readdirSync(tombstones)[0]), 'utf8')).actorId,
          subject.id,
        );
        assert.equal(
          Number(scalar(db, `select count(*) from auth.users where id = '${subject.id}'`)),
          0,
        );
        for (const x of rows(
          db,
          `select entity, relation, owner_column from private.personal_entities where erase in ('purge', 'profile')`,
        ))
          assert.equal(
            Number(
              scalar(
                db,
                `select count(*) from ${x.relation} where ${x.owner_column} = '${subject.id}'`,
              ),
            ),
            0,
            `${x.entity} is empty`,
          );
        assert.equal(
          Number(
            scalar(db, `select count(*) from storage.objects where name like '${subject.id}/%'`),
          ),
          0,
        );
        assert.deepEqual(controlRows(), controlBefore, "another member's data is untouched");
        assert.equal(
          Number(
            scalar(
              db,
              `select count(*) from private.account_erasures where actor_id = '${subject.id}'`,
            ),
          ),
          1,
          'one erasure record',
        );
      },
    );

    await check(
      'AC32 erasure: a worker killed after the tombstone was appended but before it was confirmed leaves one tombstone and erases once',
      async () => {
        let second = await untrackedMember(h, 'crash-subject-2');
        await seedMember(h, second, target);
        second = await fresh(second);
        exec(
          db,
          `update auth.sessions set created_at = now() - interval '2 minutes' where user_id = '${second.id}'`,
        );
        const out = okData(
          await h.rpc(
            'account_deletion_request_v1',
            { p_operation_id: randomUUID(), p_confirmed: true, p_source: 'app' },
            second.token,
          ),
          'erasure request',
        );
        const jobId = scalar(
          db,
          `select job_id from private.account_erasures where id = '${out.requestId}'`,
        );
        const status = async () =>
          okData(
            await serviceRpc(h, 'account_deletion_status_v1', { p_request: out.requestId }),
            'status',
          ).status;
        const before = readdirSync(tombstones).length;
        const w = startWorker('erase:tombstone-appended');
        await held(w, jobId);
        assert.equal(
          readdirSync(tombstones).length,
          before + 1,
          'the tombstone is already in the register',
        );
        assert.equal(
          scalar(
            db,
            `select tombstoned_at is null from private.account_erasures where id = '${out.requestId}'`,
          ),
          true,
          'but the database has not confirmed it',
        );
        await killNine(w);
        expireLease(jobId);
        const w2 = startWorker();
        await until('the tombstone to be confirmed and the wait begun', () =>
          scalar(
            db,
            `select tombstoned_at is not null from private.account_erasures where id = '${out.requestId}'`,
          ),
        );
        exec(
          db,
          `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where id = '${out.requestId}'; update private.jobs set run_after = now() where id = '${jobId}'`,
        );
        await until('the erasure to complete', async () => (await status()) === 'completed');
        await killNine(w2);
        assert.equal(
          readdirSync(tombstones).length,
          before + 1,
          'still one tombstone for this account after the restart',
        );
        assert.equal(readdirSync(tombstones).filter((f) => f.startsWith(second.id)).length, 1);
        assert.equal(
          Number(scalar(db, `select count(*) from auth.users where id = '${second.id}'`)),
          0,
        );
        assert.equal(
          Number(
            scalar(
              db,
              `select count(*) from private.account_erasures where actor_id = '${second.id}'`,
            ),
          ),
          1,
        );
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
    for (const child of children)
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}

export const main = (options) => runFoodSuite('worker-crash', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
