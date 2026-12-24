import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { hostedAccountPass, serviceCall } from './account-worker.mjs';
import { accountRegister, s3Register } from '../../supabase/functions/_shared/account/register.ts';
import { brief, runSuite } from './identity-harness.mjs';
import { invokedDirectly, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { registerStandIn } from './register-standin.mjs';
import { database } from './signin-harness.mjs';
import { untrackedMember } from './verify-account-worker.mjs';

// QA-12: the deployed worker's account pass, with a register configured, erases an account on a real database and Storage.
// The store is a local stand-in for a bucket with a retention lock (register-standin.mjs); provisioning the real one is the
// operator's. Every account is synthetic.

export async function suite({ target, h, check, options }) {
  const db = database(options);
  const status = spawnRunner(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', options.projectDir ?? REPO_ROOT],
    { cwd: REPO_ROOT },
  );
  const key = JSON.parse(status.stdout).SERVICE_ROLE_KEY;
  const call = serviceCall(
    (name) => ({ SUPABASE_URL: target.apiUrl, SUPABASE_SERVICE_ROLE_KEY: key })[name],
  );
  const store = await registerStandIn();
  const register = accountRegister(
    (name) =>
      ({
        TOMBSTONE_S3_URL: store.url,
        TOMBSTONE_S3_REGION: 'local',
        TOMBSTONE_S3_ACCESS_KEY_ID: 'writer',
        TOMBSTONE_S3_SECRET_ACCESS_KEY: 'stand-in',
      })[name],
    // The stand-in checks no signature; the deployed function signs with its library.
    async () => (url, init) => fetch(url, init),
  );
  const reported = [];
  const report = async (error) => reported.push(error.message);

  const one = (sql) => db.query(sql);
  const objects = (id) =>
    one(
      `select count(*) from storage.objects where bucket_id = 'personal-images' and name like '${id}/%'`,
    );
  async function withPhoto(label) {
    const member = await untrackedMember(h, label);
    const stored = await h.call(
      `/storage/v1/object/personal-images/${member.id}/${randomUUID()}.jpg`,
      {
        method: 'POST',
        admin: true,
        body: 'synthetic',
        headers: { 'Content-Type': 'image/jpeg' },
      },
    );
    assert.equal(stored.ok, true, brief(stored));
    return member;
  }
  /** Asks for deletion and moves the request past the wait for upload addresses to expire. */
  async function askedToGo(member) {
    const asked = await h.rpc(
      'account_deletion_request_v1',
      { p_operation_id: randomUUID(), p_confirmed: true, p_source: 'app' },
      member.token,
    );
    assert.equal(asked.ok, true, brief(asked));
    const jobId = one(
      `select job_id from private.account_erasures where actor_id = '${member.id}'`,
    );
    one(
      `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where job_id = '${jobId}'`,
    );
    return jobId;
  }
  /** Passes until this job has been run: a pass claims five jobs, and others may be waiting. */
  async function passFor(jobId) {
    const attempts = () => one(`select attempts::text from private.jobs where id = '${jobId}'`);
    const before = attempts();
    one(`update private.jobs set run_after = now() where id = '${jobId}' and status = 'queued'`);
    for (let i = 0; i < 10 && attempts() === before; i++)
      await hostedAccountPass(call, report, register);
    assert.notEqual(attempts(), before, 'the job was never claimed');
  }

  let member;
  let jobId;
  await check('an append the store does not confirm deletes nothing, and is reported', async () => {
    member = await withPhoto('qa12-register');
    jobId = await askedToGo(member);
    // Only this account's object: other requests may be waiting on the same stack.
    store.refuse(`${member.id}.json`);
    await passFor(jobId);
    store.recover();
    assert.equal(
      one(`select status || ' ' || last_error_code from private.jobs where id = '${jobId}'`),
      'queued REGISTER_APPEND_FAILED',
    );
    assert.ok(reported.includes('account job failed: REGISTER_APPEND_FAILED'), String(reported));
    assert.equal(objects(member.id), '1');
    assert.equal(one(`select count(*) from public.profiles where id = '${member.id}'`), '1');
    assert.equal(store.object(`${member.id}.json`), undefined);
  });

  await check('with the store answering, the deployed pass finishes the erasure', async () => {
    await passFor(jobId);
    assert.equal(
      one(
        `select concat_ws(' ', (tombstoned_at is not null)::text, (completed_at is not null)::text, register_receipt)
           from private.account_erasures where job_id = '${jobId}'`,
      ),
      `true true object-lock:${member.id}.json`,
    );
    assert.equal(objects(member.id), '0');
    assert.equal(one(`select count(*) from public.profiles where id = '${member.id}'`), '0');
    assert.equal(one(`select count(*) from auth.users where id = '${member.id}'`), '0');
    assert.deepEqual(Object.keys(JSON.parse(store.object(`${member.id}.json`).body)).sort(), [
      'actorId',
      'erasedAt',
      'jobId',
    ]);
    const told = await h.rpc('account_erasure_status_v1', { p_user: member.id });
    assert.equal(told.data?.status, 'erased', brief(told));
  });

  await check(
    "the store's entries drive a restore: a listed account that came back is purged",
    async () => {
      const returned = await withPhoto('qa12-restored');
      await s3Register({
        url: store.url,
        send: (url, init) => fetch(url, init),
        retentionDays: 120,
      }).append({ actorId: returned.id, erasedAt: new Date().toISOString(), jobId: randomUUID() });
      const entries = JSON.stringify(
        store.entries().filter((e) => [member.id, returned.id].includes(e.actorId)),
      );
      assert.equal(JSON.parse(entries).length, 2);
      one(`select private.restore_tombstones('${entries}'::jsonb, true)`);
      assert.equal(one(`select private.restore_check('${entries}'::jsonb)::text`), '[]');
      assert.equal(objects(returned.id), '0');
      assert.equal(one(`select count(*) from auth.users where id = '${returned.id}'`), '0');
    },
  );

  await store.close();
}

export const main = (options) => runSuite('erasure register', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
