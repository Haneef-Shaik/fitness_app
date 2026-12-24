import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileRegister, runAccountJobs } from './account-worker.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import { invokedDirectly, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { activeMember } from './plans-harness.mjs';
import { database } from './signin-harness.mjs';

// QA-12: the DEPLOYED worker runs the account jobs (export, erasure, expiry); no script drives them here. A hosted project
// has no tombstone register yet (PL-5), so an erasure must stay pending, raise an alert and delete nothing. Every account
// is synthetic and removed afterwards.

/** An activated member the harness does not track: erasure deletes it, so the generic cleanup must not try to. */
export async function untrackedMember(h, label) {
  const account = { email: h.email(label), password: h.password() };
  const created = await h.call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { ...account, email_confirm: true },
  });
  assert.equal(created.ok, true, brief(created));
  return activeMember(
    { ...h, confirmedAccount: async () => ({ ...account, id: created.data.id }) },
    label,
    [],
  );
}

export async function suite({ h, check, options }) {
  const db = database(options);
  const ids = [];
  // worker-v1 takes the service-role token, as the database's wake sends it, not the secret API key.
  const status = spawnRunner(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', options.projectDir ?? REPO_ROOT],
    { cwd: REPO_ROOT },
  );
  const serviceToken = JSON.parse(status.stdout).SERVICE_ROLE_KEY;
  const work = () =>
    h.call('/functions/v1/worker-v1', { method: 'POST', body: {}, token: serviceToken });
  const worked = async () => {
    const out = await work();
    assert.equal(out.status, 200, `worker-v1: ${brief(out)}`);
  };
  const job = (id) =>
    db.query(
      `select status || ' ' || coalesce(last_error_code, '-') from private.jobs where id = '${id}'`,
    );
  const exportRequest = async (member) => {
    const out = await h.rpc(
      'account_export_request_v1',
      { p_operation_id: randomUUID() },
      member.token,
    );
    assert.equal(out.ok, true, brief(out));
    return out.data.jobId;
  };

  await check('the deployed worker builds a requested export', async () => {
    const member = await activeMember(h, 'qa12-export', ids);
    const jobId = await exportRequest(member);
    await worked();
    assert.equal(job(jobId), 'succeeded -');
    assert.equal(
      db.query(
        `select count(*) from private.account_exports where job_id = '${jobId}' and files <> '{}'`,
      ),
      '1',
    );
  });

  await check(
    'a member, the public key and no key cannot run it, and no job is claimed',
    async () => {
      const member = await activeMember(h, 'qa12-refused', ids);
      const jobId = await exportRequest(member);
      for (const extra of [{ token: member.token }, {}]) {
        const out = await h.call('/functions/v1/worker-v1', { method: 'POST', body: {}, ...extra });
        assert.equal(out.status, 401, brief(out));
      }
      assert.equal(job(jobId), 'queued -');
      await worked();
      assert.equal(job(jobId), 'succeeded -');
    },
  );

  await check('a worker pass drops the files of an expired export', async () => {
    const member = await activeMember(h, 'qa12-expired', ids);
    const jobId = await exportRequest(member);
    await worked();
    db.query(
      `update private.account_exports set created_at = created_at - interval '49 hours', expires_at = expires_at - interval '49 hours' where job_id = '${jobId}'`,
    );
    await worked();
    assert.equal(
      db.query(`select files::text from private.account_exports where job_id = '${jobId}'`),
      '{}',
    );
  });

  await check(
    'without a tombstone register an erasure stays pending, alerts and deletes nothing',
    async () => {
      const member = await untrackedMember(h, 'qa12-erase');
      const asked = await h.rpc(
        'account_deletion_request_v1',
        { p_operation_id: randomUUID(), p_confirmed: true, p_source: 'app' },
        member.token,
      );
      assert.equal(asked.ok, true, brief(asked));
      const jobId = db.query(
        `select job_id from private.account_erasures where actor_id = '${member.id}'`,
      );
      try {
        // Its tenth and eleventh failures: the gym jobs' cap of ten attempts must not stop an erasure retrying or alerting.
        db.query(`update private.jobs set attempts = 9 where id = '${jobId}'`);
        await worked();
        assert.equal(job(jobId), 'queued REGISTER_UNAVAILABLE');
        db.query(`update private.jobs set run_after = now() where id = '${jobId}'`);
        await worked();
        assert.equal(job(jobId), 'queued REGISTER_UNAVAILABLE');
        assert.equal(
          db.query(`select attempts::text from private.jobs where id = '${jobId}'`),
          '11',
        );
        assert.equal(
          db.query(
            `select count(*) from private.ops_alerts where job_id = '${jobId}' and kind = 'erasure_step_failed'`,
          ),
          '2',
        );
        assert.equal(
          db.query(
            `select concat_ws(' ', (tombstoned_at is null)::text, (rows_purged_at is null)::text, (auth_deleted_at is null)::text)
             from private.account_erasures where job_id = '${jobId}'`,
          ),
          'true true true',
        );
        assert.equal(
          db.query(`select count(*) from public.profiles where id = '${member.id}'`),
          '1',
        );
      } finally {
        // The request cannot complete on the deployed worker; the local driver finishes it so the account is removed.
        db.query(
          `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where job_id = '${jobId}';
           update private.jobs set run_after = now() where id = '${jobId}'`,
        );
        await runAccountJobs(h.call, {
          register: fileRegister(mkdtempSync(join(tmpdir(), 'fitlog-qa12-register-'))),
          kinds: ['account.erase'],
        });
      }
      assert.equal(
        db.query(`select count(*) from public.profiles where id = '${member.id}'`),
        '0',
        'the withdrawn fixture account was not removed',
      );
    },
  );

  await check('the database wakes the worker only while account work is due', async () => {
    const member = await activeMember(h, 'qa12-tick', ids);
    const jobId = await exportRequest(member);
    // Rolled back, so nothing is sent (pg_net sends on commit) and nothing else changes. Each of the three kinds of due
    // work is tried alone: a queued job, a job whose lease ran out, and an export file past its life.
    const posts = (label) =>
      `select private.account_tick();
       select '${label} ' || (select count(*) from net.http_request_queue) - n from seen;
       update seen set n = (select count(*) from net.http_request_queue);`;
    const posted = db.query(
      `begin;
       delete from vault.secrets where name in ('ai_worker_url', 'ai_worker_key');
       select vault.create_secret('http://127.0.0.1:9/qa12', 'ai_worker_url') is not null;
       select vault.create_secret('qa12', 'ai_worker_key') is not null;
       update private.jobs set run_after = now() + interval '1 day' where kind like 'account.%' and status = 'queued';
       update private.jobs set lease_expires_at = now() + interval '1 hour' where kind like 'account.%' and status = 'running';
       update private.account_exports set files = '{}' where expires_at <= now();
       create temporary table seen on commit drop as select count(*) as n from net.http_request_queue;
       ${posts('idle')}
       update private.jobs set run_after = now() where id = '${jobId}';
       ${posts('queued')}
       update private.jobs set status = 'running', lease_owner = 'gone', lease_expires_at = now() - interval '1 second' where id = '${jobId}';
       ${posts('lapsed')}
       update private.jobs set status = 'succeeded', lease_owner = null, lease_expires_at = null where id = '${jobId}';
       insert into private.account_exports(job_id, owner_id, manifest, files, created_at, expires_at)
         values ('${jobId}', '${member.id}', '{}', '{"a.json": {}}', now() - interval '49 hours', now() - interval '1 hour');
       ${posts('expired')}
       rollback`,
    );
    assert.deepEqual(
      posted.split('\n').filter((line) => /^(idle|queued|lapsed|expired) /.test(line)),
      ['idle 0', 'queued 1', 'lapsed 1', 'expired 1'],
    );
    // The tick also raises the missed-deadline alert, which needs no worker, once however often it runs.
    assert.equal(
      db
        .query(
          `begin;
         update private.jobs set deadline = now() - interval '1 second' where id = '${jobId}';
         select private.account_tick();
         select private.account_tick();
         select 'alerts ' || count(*) from private.ops_alerts where job_id = '${jobId}' and kind = 'deadline_missed';
         rollback`,
        )
        .split('\n')
        .find((line) => line.startsWith('alerts ')),
      'alerts 1',
    );
    assert.equal(
      db.query(
        `select schedule || ' ' || command from cron.job where jobname = 'account-job-tick'`,
      ),
      '* * * * * select private.account_tick()',
    );
    await worked();
  });
}

export const main = (options) => runSuite('account worker', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
