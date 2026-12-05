import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  LOCAL_API_URL,
  REPO_ROOT,
  invokedDirectly,
  localDatabase,
  psqlFailure,
} from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  addMember,
  adminCmd,
  createGym,
  grantRole,
  jobCmd,
  linkMember,
  message,
  noticeVersions,
  ok,
  purgeGyms,
} from './gym-fixtures.mjs';

// G16.api jobs (architecture 003 3.5; PRD 21.3, 22.1; AC21): a job is enqueued under one gym by a role that may request that
// kind, is idempotent by operation ID and logical key, is leased by a service-role worker with retries and an append-only
// attempt log, is visible only to the roles that may request it, and never runs for a requester who has lost the role.

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, member, ownerH] = await Promise.all(
      ['owner', 'manager', 'desk', 'member', 'ownerH'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    const other = await createGym(h, ownerH, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    await linkMember(h, await addMember(h, gym, owner), member);
    const db = localDatabase({
      projectDir: options.projectDir ?? REPO_ROOT,
      expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
    });
    const sql = (text) => {
      const out = db.psql(['-At', '-c', text]);
      assert.equal(out.status, 0, psqlFailure(out));
      return out.stdout.trim();
    };
    const worker = (name, body) =>
      h.call(`/rest/v1/rpc/${name}`, { method: 'POST', admin: true, body });
    const claim = async (worker_id = 'suite-worker', lease = 60) =>
      ok(
        await worker('job_claim_v1', { p_worker: worker_id, p_limit: 50, p_lease_seconds: lease }),
        'claim',
      );
    const job = async (as, kind, payload = {}, gymId = gym) =>
      ok(await jobCmd(h, as, gymId, kind, payload), `enqueue ${kind}`);
    const view = async (as, id, gymId = gym) =>
      h.rpc('gym_job_get_v1', { p_gym: gymId, p_job: id }, as.token);
    const row = (id) =>
      JSON.parse(sql(`select row_to_json(j) from private.jobs j where id='${id}'`));
    const attempts = (id) =>
      sql(
        `select coalesce(string_agg(attempt||':'||outcome, ',' order by ended_at, id),'') from private.job_attempts where job_id='${id}'`,
      );

    await check(
      'enqueue: a permitted role queues a job, a repeat with the same operation ID returns the same job, and a changed input is refused',
      async () => {
        const operation = randomUUID();
        const first = ok(
          await jobCmd(h, owner, gym, 'gym.import', { source: 'register.csv' }, operation),
          'enqueue',
        );
        assert.equal(first.status, 'queued');
        assert.deepEqual(
          ok(
            await jobCmd(h, owner, gym, 'gym.import', { source: 'register.csv' }, operation),
            'replay',
          ),
          first,
        );
        assert.equal(
          (await jobCmd(h, owner, gym, 'gym.import', { source: 'other.csv' }, operation)).status,
          400,
        );
        assert.equal(
          (await jobCmd(h, manager, gym, 'gym.import', { source: 'register.csv' }, operation))
            .status,
          400,
          'another actor cannot reuse the operation ID',
        );
        assert.equal(row(first.id).requested_by, owner.id);
        assert.equal(
          sql(`select count(*) from private.jobs where operation_id='${operation}'`),
          '1',
        );
        assert.equal((await claim()).filter((j) => j.id === first.id).length, 1);
      },
    );
    await check(
      'enqueue: a logical dedupe key returns the running job, is per gym, and frees up once the job has finished',
      async () => {
        const a = await job(owner, 'gym.message', { dedupeKey: 'renewal:2027-01' });
        const secondOperation = randomUUID();
        const secondPayload = { dedupeKey: 'renewal:2027-01', note: 'second request' };
        const again = ok(
          await jobCmd(h, owner, gym, 'gym.message', secondPayload, secondOperation),
          'deduped enqueue',
        );
        assert.deepEqual([again.id, again.deduped], [a.id, true]);
        const managerImport = await job(manager, 'gym.import', { dedupeKey: 'sheet:1' });
        const deskImport = await job(desk, 'gym.import', { dedupeKey: 'sheet:1' });
        assert.notEqual(
          deskImport.id,
          managerImport.id,
          "front desk never receives another person's job through a dedupe key",
        );
        assert.equal(deskImport.deduped, false);
        const elsewhere = await job(ownerH, 'gym.message', { dedupeKey: 'renewal:2027-01' }, other);
        assert.notEqual(elsewhere.id, a.id, "a key never matches another gym's job");
        assert.equal(elsewhere.deduped, false);
        const claimed = (await claim()).filter((j) => [a.id, elsewhere.id].includes(j.id));
        assert.equal(claimed.length, 2);
        for (const j of claimed)
          ok(
            await worker('job_complete_v1', {
              p_job: j.id,
              p_worker: 'suite-worker',
              p_result: { sent: 0 },
            }),
            'complete',
          );
        const replay = ok(
          await jobCmd(h, owner, gym, 'gym.message', secondPayload, secondOperation),
          'replay of a deduped enqueue after its job finished',
        );
        assert.deepEqual(
          [replay.id, replay.deduped],
          [a.id, true],
          'the outbox replays a deduped request without queueing a second job',
        );
        assert.equal(
          (
            await jobCmd(
              h,
              owner,
              gym,
              'gym.message',
              { ...secondPayload, note: 'changed' },
              secondOperation,
            )
          ).status,
          400,
          'a deduped operation ID cannot be reused with other input',
        );
        const fresh = await job(owner, 'gym.message', { dedupeKey: 'renewal:2027-01' });
        assert.notEqual(fresh.id, a.id);
        assert.equal(fresh.deduped, false);
        await claim();
      },
    );
    await check(
      'enqueue: an unknown kind is 400, an oversize payload 413, and a legacy sharing flag 403',
      async () => {
        assert.equal((await jobCmd(h, owner, gym, 'gym.coach', {})).status, 400);
        assert.equal(
          (await jobCmd(h, owner, gym, 'gym.import', { blob: 'x'.repeat(17000) })).status,
          413,
        );
        assert.equal(
          (await jobCmd(h, owner, gym, 'gym.import', { shareHealth: true })).status,
          403,
        );
        assert.equal(
          (await jobCmd(h, owner, gym, 'gym.import', { nested: [{ trainerId: randomUUID() }] }))
            .status,
          403,
        );
      },
    );
    await check(
      'enqueue: every accepted job writes an audit row naming the kind and the job, never the payload',
      async () => {
        const queued = await job(owner, 'gym.export', { secretNote: 'do-not-copy-1234' });
        const rows = (
          await h.call(`/rest/v1/gym_audit?gym_id=eq.${gym}&kind=eq.job.enqueue&select=detail`, {
            token: owner.token,
          })
        ).data;
        const mine = rows.find((r) => r.detail.jobId === queued.id);
        assert.deepEqual(mine.detail, { jobId: queued.id, kind: 'gym.export' });
        assert.doesNotMatch(JSON.stringify(rows), /do-not-copy/);
        await claim();
      },
    );
    await check(
      'visibility: the owner sees every job, a manager only the kinds a manager may request, front desk only its own',
      async () => {
        const exported = await job(owner, 'gym.export');
        const mgrMessage = await job(manager, 'gym.message');
        const deskImport = await job(desk, 'gym.import');
        const ownerImport = await job(owner, 'gym.import');
        const ids = async (as) =>
          ok(await h.rpc('gym_jobs_v1', { p_gym: gym, p_limit: 100 }, as.token), 'list').map(
            (j) => j.id,
          );
        const seen = {
          owner: await ids(owner),
          manager: await ids(manager),
          desk: await ids(desk),
        };
        for (const id of [exported.id, mgrMessage.id, deskImport.id, ownerImport.id])
          assert.ok(seen.owner.includes(id));
        assert.ok(
          seen.manager.includes(mgrMessage.id) &&
            seen.manager.includes(deskImport.id) &&
            seen.manager.includes(ownerImport.id),
        );
        assert.ok(!seen.manager.includes(exported.id), 'a manager does not see an export');
        assert.deepEqual(
          seen.desk.filter((id) =>
            [exported.id, mgrMessage.id, deskImport.id, ownerImport.id].includes(id),
          ),
          [deskImport.id],
        );
        assert.equal(
          (await view(manager, exported.id)).status,
          404,
          'a job the role may not see is a 404, not a 403',
        );
        assert.equal((await view(desk, ownerImport.id)).status, 404);
        assert.equal((await view(desk, deskImport.id)).ok, true);
        assert.equal(
          (await h.rpc('gym_jobs_v1', { p_gym: gym, p_limit: 1 }, owner.token)).data.length,
          1,
          'the limit applies',
        );
        await claim();
      },
    );
    await check(
      "visibility: another gym's job is a 404 even for its own owner under the wrong gym, and a member sees nothing",
      async () => {
        const mine = await job(owner, 'gym.import');
        const theirs = await job(ownerH, 'gym.import', {}, other);
        assert.equal((await view(owner, theirs.id)).status, 404);
        assert.equal((await view(ownerH, mine.id, other)).status, 404);
        assert.equal((await view(ownerH, mine.id)).status, 404);
        assert.equal((await view(member, mine.id)).status, 403);
        for (const table of ['private.jobs', 'private.job_attempts', 'private.job_operations'])
          for (const privilege of ['select', 'insert', 'update', 'delete'])
            assert.equal(
              sql(`select has_table_privilege('authenticated','${table}','${privilege}')`),
              'f',
              `${table} ${privilege} is not granted to signed-in users`,
            );
        await claim();
      },
    );
    await check(
      'worker: a claim leases the job and returns its payload once, completion stores a minimised result, and a second completion is refused',
      async () => {
        const queued = await job(owner, 'gym.import', { source: 'sheet.xlsx' });
        const claimed = (await claim('worker-a')).find((j) => j.id === queued.id);
        assert.deepEqual(
          [claimed.attempt, claimed.gymId, claimed.requestedBy, claimed.payload],
          [1, gym, owner.id, { source: 'sheet.xlsx' }],
        );
        assert.equal(
          (await claim('worker-b')).some((j) => j.id === queued.id),
          false,
          'a leased job is not handed out twice',
        );
        assert.equal(
          (
            await worker('job_complete_v1', {
              p_job: queued.id,
              p_worker: 'worker-b',
              p_result: {},
            })
          ).status,
          409,
          'only the lease holder completes',
        );
        assert.equal(
          (
            await worker('job_complete_v1', {
              p_job: queued.id,
              p_worker: 'worker-a',
              p_result: { shareHealth: true },
            })
          ).status,
          403,
          'a result carries no sharing flag',
        );
        assert.equal(
          (
            await worker('job_complete_v1', {
              p_job: queued.id,
              p_worker: 'worker-a',
              p_result: [1],
            })
          ).status,
          400,
        );
        assert.equal(row(queued.id).status, 'running');
        const done = ok(
          await worker('job_complete_v1', {
            p_job: queued.id,
            p_worker: 'worker-a',
            p_result: { rows: 12 },
          }),
          'complete',
        );
        assert.deepEqual([done.status, done.result], ['succeeded', { rows: 12 }]);
        assert.equal(
          (
            await worker('job_complete_v1', {
              p_job: queued.id,
              p_worker: 'worker-a',
              p_result: {},
            })
          ).status,
          409,
        );
        assert.equal(attempts(queued.id), '1:succeeded');
        assert.deepEqual((await view(owner, queued.id)).data.result, { rows: 12 });
        assert.equal(
          (await worker('job_claim_v1', { p_worker: 'w', p_limit: 0, p_lease_seconds: 60 })).status,
          400,
        );
      },
    );
    await check(
      'worker: a failure retries until the attempts run out, then the job is failed, and each attempt is logged',
      async () => {
        const queued = await job(owner, 'gym.message');
        for (const n of [1, 2]) {
          assert.equal((await claim('retry-worker')).find((j) => j.id === queued.id).attempt, n);
          const failed = ok(
            await worker('job_fail_v1', {
              p_job: queued.id,
              p_worker: 'retry-worker',
              p_error_code: 'PROVIDER_DOWN',
              p_retry_seconds: 0,
            }),
            'fail',
          );
          assert.deepEqual([failed.status, failed.lastErrorCode], ['queued', 'PROVIDER_DOWN']);
        }
        assert.equal((await claim('retry-worker')).find((j) => j.id === queued.id).attempt, 3);
        const last = ok(
          await worker('job_fail_v1', {
            p_job: queued.id,
            p_worker: 'retry-worker',
            p_error_code: 'PROVIDER_DOWN',
            p_retry_seconds: 0,
          }),
          'fail',
        );
        assert.equal(last.status, 'failed', 'three attempts are all it gets');
        assert.equal(attempts(queued.id), '1:failed,2:failed,3:failed');
        assert.equal(
          (await claim()).some((j) => j.id === queued.id),
          false,
        );
        assert.equal(
          (
            await worker('job_fail_v1', {
              p_job: queued.id,
              p_worker: 'retry-worker',
              p_error_code: 'lowercase',
            })
          ).status,
          400,
        );
      },
    );
    await check(
      'worker: a terminal failure stops at once, and a retry waits for its delay',
      async () => {
        const terminal = await job(owner, 'gym.message');
        const delayed = await job(owner, 'gym.message');
        const first = await claim('w');
        assert.ok(
          first.some((j) => j.id === terminal.id) && first.some((j) => j.id === delayed.id),
        );
        assert.equal(
          ok(
            await worker('job_fail_v1', {
              p_job: terminal.id,
              p_worker: 'w',
              p_error_code: 'BAD_INPUT',
              p_retry_seconds: 0,
              p_terminal: true,
            }),
            'fail',
          ).status,
          'failed',
        );
        assert.equal(
          ok(
            await worker('job_fail_v1', {
              p_job: delayed.id,
              p_worker: 'w',
              p_error_code: 'SLOW',
              p_retry_seconds: 3600,
            }),
            'fail',
          ).status,
          'queued',
        );
        assert.equal(
          (await claim()).some((j) => j.id === delayed.id),
          false,
          'not before its run_after',
        );
        sql(`update private.jobs set run_after=now() where id='${delayed.id}'`);
        assert.equal(
          (await claim()).some((j) => j.id === delayed.id),
          true,
        );
        ok(
          await worker('job_complete_v1', {
            p_job: delayed.id,
            p_worker: 'suite-worker',
            p_result: {},
          }),
          'complete',
        );
      },
    );
    await check(
      'worker: an expired lease returns the job to the queue, the old holder cannot complete it, and an exhausted job fails',
      async () => {
        const queued = await job(owner, 'gym.message');
        assert.ok((await claim('slow-worker')).some((j) => j.id === queued.id));
        sql(
          `update private.jobs set lease_expires_at=now()-interval '1 second' where id='${queued.id}'`,
        );
        assert.equal(
          (
            await worker('job_complete_v1', {
              p_job: queued.id,
              p_worker: 'slow-worker',
              p_result: {},
            })
          ).status,
          409,
          'an expired lease cannot complete',
        );
        const again = (await claim('fast-worker')).find((j) => j.id === queued.id);
        assert.equal(again.attempt, 2);
        assert.equal(attempts(queued.id), '1:lease_expired');
        assert.equal(
          (
            await worker('job_complete_v1', {
              p_job: queued.id,
              p_worker: 'slow-worker',
              p_result: {},
            })
          ).status,
          409,
          'the old holder is out',
        );
        sql(
          `update private.jobs set attempts=max_attempts, lease_expires_at=now()-interval '1 second' where id='${queued.id}'`,
        );
        await claim();
        assert.deepEqual(
          [row(queued.id).status, row(queued.id).last_error_code],
          ['failed', 'LEASE_EXPIRED'],
        );
      },
    );
    await check('worker: a job past its deadline fails instead of running', async () => {
      const queued = await job(owner, 'gym.message');
      sql(`update private.jobs set deadline=now()-interval '1 minute' where id='${queued.id}'`);
      assert.equal(
        (await claim()).some((j) => j.id === queued.id),
        false,
      );
      assert.deepEqual(
        [row(queued.id).status, row(queued.id).last_error_code],
        ['failed', 'DEADLINE_PASSED'],
      );
    });
    await check(
      'AC21 a job whose requester was revoked stops at Needs attention and never runs',
      async () => {
        const queued = await job(desk, 'gym.import', { source: 'late.csv' });
        const list = ok(
          await h.rpc('gym_staff_list_v1', { p_gym: gym }, owner.token),
          'staff list',
        );
        const revision = list.staff.find((s) => s.userId === desk.id).revision;
        ok(
          await adminCmd(h, owner, gym, 'staff.revoke', {
            userId: desk.id,
            expectedRevision: revision,
          }),
          'revoke',
        );
        const claimed = await claim();
        assert.equal(
          claimed.some((j) => j.id === queued.id),
          false,
          'the job is not handed to a worker',
        );
        const after = row(queued.id);
        assert.deepEqual(
          [after.status, after.last_error_code, after.attempts],
          ['needs_attention', 'REQUESTER_ROLE_REVOKED', 0],
        );
        assert.equal(attempts(queued.id), '1:needs_attention');
        const audit = (
          await h.call(
            `/rest/v1/gym_audit?gym_id=eq.${gym}&kind=eq.job.needs_attention&select=detail`,
            { token: owner.token },
          )
        ).data;
        assert.ok(
          audit.some(
            (r) => r.detail.jobId === queued.id && r.detail.reason === 'REQUESTER_ROLE_REVOKED',
          ),
        );
        assert.equal((await view(owner, queued.id)).data.status, 'needs_attention');
      },
    );
    await check(
      "AC21 a job whose requester was demoted below the kind's role also stops at Needs attention",
      async () => {
        const queued = await job(manager, 'gym.retention');
        const list = ok(
          await h.rpc('gym_staff_list_v1', { p_gym: gym }, owner.token),
          'staff list',
        );
        const revision = list.staff.find((s) => s.userId === manager.id).revision;
        ok(
          await adminCmd(h, owner, gym, 'staff.change_role', {
            userId: manager.id,
            role: 'front_desk',
            expectedRevision: revision,
          }),
          'demote',
        );
        assert.equal(
          (await claim()).some((j) => j.id === queued.id),
          false,
        );
        assert.deepEqual(
          [row(queued.id).status, row(queued.id).last_error_code],
          ['needs_attention', 'REQUESTER_ROLE_REVOKED'],
        );
      },
    );
    await check(
      'attempts are append-only: no update, delete or truncate, even by the database owner',
      async () => {
        const id = sql(
          `select a.id from private.job_attempts a join private.jobs j on j.id=a.job_id where j.gym_id='${gym}' order by a.ended_at limit 1`,
        );
        for (const statement of [
          `update private.job_attempts set outcome='succeeded' where id='${id}'`,
          `delete from private.job_attempts where id='${id}'`,
          'begin; truncate private.job_attempts; rollback;',
        ]) {
          const out = db.psql(['-q', '-c', statement]);
          assert.notEqual(out.status, 0, statement);
          assert.match(out.stderr, /append-only/);
        }
      },
    );
    assert.ok(brief && message);
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym jobs', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
