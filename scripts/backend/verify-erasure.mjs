import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  database,
  exec,
  okData,
  refused,
  rows,
  scalar,
  seedMember,
  serviceRpc,
} from './account-harness.mjs';
import {
  fileRegister,
  runAccountJobs,
  storageApi,
  unavailableRegister,
} from './account-worker.mjs';
import { runFoodSuite } from './food-harness.mjs';
import { addMember, createGym, grantRole, linkMember } from './gym-fixtures.mjs';
import { brief } from './identity-harness.mjs';
import { deletionApi, failureText } from '../../web/account-deletion/page.mjs';
import { invokedDirectly, LOCAL_API_URL } from './local-stack.mjs';
import { activeMember } from './plans-harness.mjs';

// MB-7, account erasure (PRD 22.3, 5.1; AC30; 003 3.3 deletion graph and tombstone register). One member with a row in
// every entity, a progress photo object, a ready export, a gym card and a staff role is erased step by step; between the
// steps the suite looks at what has and has not happened. A snapshot of the database taken before the request is then
// restored into a scratch database in the same disposable container, and the tombstones from the external register (the
// local file register, never erased_at) are replayed into it. Every account is synthetic. Because it dumps the whole
// database and creates a scratch database beside it, it runs only on a disposable replay (pnpm backend:test:replay:account),
// never on the shared stack.

const WORKER = 'mb7-erasure-worker';

/** An activated member the harness does not track: erasure deletes it, so the generic cleanup must not try to. */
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
  const ids = [];
  const member = await activeMember({ ...h, confirmedAccount: async () => account }, label, ids);
  return member;
}
const signIn = (h, member) => h.signIn(member.email, member.password);
const PROBE = 'mb7-erasure-probe';
/** Leases one erasure job to the probe worker, so a step can be called out of order, then hands it back untouched. */
async function probeJob(h, db, jobId, body) {
  exec(db, `update private.jobs set run_after = now() where id = '${jobId}'`);
  const claimed = okData(
    await serviceRpc(h, 'account_job_claim_v1', {
      p_worker: PROBE,
      p_kinds: ['account.erase'],
      p_limit: 50,
    }),
    'probe claim',
  );
  assert.ok(
    claimed.some((j) => j.id === jobId),
    'the probe holds the job',
  );
  try {
    await body();
  } finally {
    exec(
      db,
      `update private.jobs set status = 'queued', lease_owner = null, lease_expires_at = null, attempts = attempts - 1,
         run_after = coalesce((select case when tombstoned_at is null then now() else objects_after end from private.account_erasures where job_id = '${jobId}'), now())
       where lease_owner = '${PROBE}'`,
    );
  }
}
const stepRefused = (result, status, code, message, what) => {
  refused(result, status, code, what);
  assert.match(String(result.data?.message), message, what);
};
const fresh = async (h, member) => ({ ...member, token: await h.token(member) });

/** Runs pg_dump, createdb and pg_restore inside the replay's own database container. */
function container(db, args, input) {
  const out = spawnSync('docker', ['exec', '-i', db.container, ...args], {
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: out.status, stdout: out.stdout, stderr: out.stderr };
}
const scratchSql = (db, sql) => {
  const out = container(db, [
    'psql',
    '-U',
    'postgres',
    '-d',
    'mb7_restore_scratch',
    '-X',
    '-v',
    'ON_ERROR_STOP=1',
    '-At',
    '-c',
    sql,
  ]);
  assert.equal(out.status, 0, out.stderr);
  return out.stdout.trim();
};

async function suite({ h, check, ids, gyms, options, target }) {
  const db = database(options, target);
  if (db.apiUrl === LOCAL_API_URL)
    throw new Error(
      'verify-erasure dumps and restores the database, so it runs only on a disposable replay: pnpm backend:test:replay:account',
    );
  const register = fileRegister(mkdtempSync(join(tmpdir(), 'fitlog-mb7-register-')));
  const storage = storageApi(h.call);
  const owner = await activeMember(h, 'erase-owner', ids);
  const control = await activeMember(h, 'erase-control', ids);
  let e = await untrackedMember(h, 'erase-subject');
  const gymId = await createGym(h, owner, gyms);
  await grantRole(h, gymId, e, 'manager');
  const card = await addMember(h, gymId, owner, 'MB-7 linked card');
  await linkMember(h, card, e);
  await addMember(h, gymId, e, 'Added by the manager');
  const seeded = await seedMember(h, e, target);
  await seedMember(h, control, target);
  const exportJob = okData(
    await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, e.token),
    'export',
  );
  await runAccountJobs(h.call, { worker: WORKER, kinds: ['account.export'] });
  const auditRows = Number(
    scalar(db, `select count(*) from public.gym_audit where actor_id = '${e.id}'`),
  );
  const controlCounts = () =>
    rows(
      db,
      `select entity, relation, owner_column from private.personal_entities where erase = 'purge' order by entity`,
    ).map((x) => [
      x.entity,
      Number(
        scalar(db, `select count(*) from ${x.relation} where ${x.owner_column} = '${control.id}'`),
      ),
    ]);
  const controlBefore = controlCounts();
  const deleteOp = randomUUID();
  const requests = [];
  let requestId;
  let jobId;

  await check(
    'the preview shows the consequences, and a sole gym owner is told to transfer first',
    async () => {
      const preview = okData(await h.rpc('account_deletion_preview_v1', {}, e.token), 'preview');
      assert.equal(preview.reauthenticationRequired, false);
      assert.deepEqual(preview.soleOwnerGyms, []);
      assert.equal(preview.staffRoles, 1);
      assert.equal(preview.linkedGymCards, 1);
      assert.equal(preview.photos, 1);
      assert.equal(preview.erasureDays, 30);
      assert.ok(preview.consequences.includes('gym_records_kept_by_gym'));
      const owners = okData(
        await h.rpc('account_deletion_preview_v1', {}, owner.token),
        'owner preview',
      );
      assert.deepEqual(
        owners.soleOwnerGyms.map((g) => g.gymId),
        [gymId],
      );
    },
  );

  await check(
    'a request is refused without confirmation, from a sole gym owner, without a recent sign-in, and without a session',
    async () => {
      refused(
        await h.rpc(
          'account_deletion_request_v1',
          { p_operation_id: randomUUID(), p_confirmed: false },
          e.token,
        ),
        400,
        '22023',
        'unconfirmed',
      );
      refused(
        await h.rpc(
          'account_deletion_request_v1',
          { p_operation_id: randomUUID(), p_confirmed: true, p_source: 'fax' },
          e.token,
        ),
        400,
        '22023',
        'source',
      );
      // The request's own guard, not the gym's last-owner trigger further down.
      const sole = await h.rpc(
        'account_deletion_request_v1',
        { p_operation_id: randomUUID(), p_confirmed: true },
        owner.token,
      );
      stepRefused(sole, 409, 'PT409', /Transfer ownership of your gym/, 'sole owner');
      assert.deepEqual(
        JSON.parse(sole.data.details).map((g) => g.gymId),
        [gymId],
      );
      exec(
        db,
        `update auth.sessions set created_at = now() - interval '11 minutes' where user_id = '${control.id}'`,
      );
      const stale = await h.rpc(
        'account_deletion_request_v1',
        { p_operation_id: randomUUID(), p_confirmed: true },
        control.token,
      );
      refused(stale, 403, '42501', 'stale sign-in');
      assert.match(String(stale.data.message), /Reauthentication required/);
      assert.equal(
        okData(await h.rpc('account_deletion_preview_v1', {}, control.token), 'stale preview')
          .reauthenticationRequired,
        true,
      );
      refused(
        await h.rpc('account_deletion_request_v1', {
          p_operation_id: randomUUID(),
          p_confirmed: true,
        }),
        401,
        null,
        'anon',
      );
      assert.equal(
        scalar(db, `select status from public.profiles where id = '${control.id}'`),
        'active',
      );
      assert.equal(
        scalar(
          db,
          `select count(*) from private.account_erasures where actor_id in ('${control.id}', '${owner.id}')`,
        ),
        0,
      );
    },
  );

  // The pre-erasure snapshot for the restore check (taken before any erasure step).
  const dump = container(db, [
    'pg_dump',
    '-U',
    'postgres',
    '-d',
    'postgres',
    '-Fc',
    '-n',
    'public',
    '-n',
    'private',
    '-n',
    'auth',
    '-n',
    'storage',
    '-f',
    '/tmp/mb7-pre-erasure.dump',
  ]);
  assert.equal(dump.status, 0, dump.stderr);

  await check(
    'step 1 happens with the request: sessions end, sign-in is refused, roles are revoked, exports cancelled and bundles purged',
    async () => {
      e = await fresh(h, e);
      // An export queued but not yet built is cancelled by the request.
      const pending = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, e.token),
        'pending export',
      );
      // A sign-in nine minutes old is still recent enough.
      exec(
        db,
        `update auth.sessions set created_at = now() - interval '9 minutes' where user_id = '${e.id}'`,
      );
      const out = okData(
        await h.rpc(
          'account_deletion_request_v1',
          { p_operation_id: deleteOp, p_confirmed: true, p_source: 'app' },
          e.token,
        ),
        'request',
      );
      requestId = out.requestId;
      assert.equal(out.status, 'in_progress');
      assert.equal(Date.parse(out.dueBy) - Date.parse(out.requestedAt), 30 * 86_400_000);
      jobId = scalar(db, `select job_id from private.account_erasures where id = '${requestId}'`);
      assert.equal(
        scalar(db, `select status from public.profiles where id = '${e.id}'`),
        'deletion_pending',
      );
      assert.equal(scalar(db, `select count(*) from auth.sessions where user_id = '${e.id}'`), 0);
      assert.deepEqual((await h.call('/rest/v1/profiles?select=id', { token: e.token })).data, []);
      refused(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, e.token),
        403,
        '42501',
        'old token',
      );
      const login = await signIn(h, e);
      assert.equal(login.ok, false, 'a banned account cannot sign in');
      assert.equal(
        scalar(
          db,
          `select count(*) from public.gym_roles where user_id = '${e.id}' and revoked_at is null`,
        ),
        0,
      );
      assert.equal(
        scalar(db, `select count(*) from private.account_exports where owner_id = '${e.id}'`),
        0,
      );
      assert.equal(
        scalar(db, `select status from private.jobs where id = '${exportJob.jobId}'`),
        'succeeded',
      );
      assert.deepEqual(
        rows(
          db,
          `select status, last_error_code from private.jobs where id = '${pending.jobId}'`,
        )[0],
        {
          status: 'cancelled',
          last_error_code: 'ACCOUNT_ERASURE',
        },
      );
      // The same request again (a retry after a lost reply) answers with the same request.
      assert.equal(
        okData(
          await h.rpc(
            'account_deletion_request_v1',
            { p_operation_id: deleteOp, p_confirmed: true },
            e.token,
          ),
          'replay',
        ).requestId,
        requestId,
      );
      // Status is for support tooling (service role); no anonymous or member call reaches it.
      assert.equal(
        (await h.rpc('account_deletion_status_v1', { p_request: requestId })).ok,
        false,
        'anon',
      );
      assert.equal(
        (await h.rpc('account_deletion_status_v1', { p_request: requestId }, control.token)).ok,
        false,
        'member',
      );
      const status = okData(
        await serviceRpc(h, 'account_deletion_status_v1', { p_request: requestId }),
        'service status',
      );
      assert.deepEqual(Object.keys(status).sort(), [
        'completedAt',
        'dueBy',
        'requestId',
        'requestedAt',
        'status',
      ]);
      assert.equal(status.status, 'in_progress');
      refused(
        await serviceRpc(h, 'account_deletion_status_v1', { p_request: randomUUID() }),
        404,
        'PT404',
        'unknown request',
      );
    },
  );

  await check(
    'steps called out of order are refused: no object step before the tombstone, no tombstone without a receipt',
    async () => {
      await probeJob(h, db, jobId, async () => {
        const args = { p_job: jobId, p_worker: PROBE };
        stepRefused(
          await serviceRpc(h, 'account_erasure_objects_cleared_v1', args),
          409,
          'PT409',
          /The tombstone is not confirmed/,
          'objects first',
        );
        stepRefused(
          await serviceRpc(h, 'account_erasure_purge_v1', args),
          409,
          'PT409',
          /Objects are not cleared/,
          'purge first',
        );
        refused(
          await serviceRpc(h, 'account_erasure_tombstoned_v1', { ...args, p_receipt: null }),
          400,
          '22023',
          'no receipt',
        );
        refused(
          await serviceRpc(h, 'account_erasure_tombstoned_v1', { ...args, p_receipt: '' }),
          400,
          '22023',
          'empty receipt',
        );
      });
      assert.equal(scalar(db, `select erased_at from private.actors where id = '${e.id}'`), null);
      assert.equal(
        scalar(db, `select tombstoned_at from private.account_erasures where id = '${requestId}'`),
        null,
      );
    },
  );

  await check(
    'a failed tombstone append stops erasure before any object or row is deleted, alerts, and retries',
    async () => {
      // Even at its attempt cap an erasure is never given up: it stays queued for the retry.
      exec(db, `update private.jobs set max_attempts = attempts + 1 where id = '${jobId}'`);
      const results = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register: unavailableRegister,
        storage,
      });
      assert.deepEqual(
        results.find((r) => r.jobId === jobId),
        { jobId, failed: 'REGISTER_UNAVAILABLE' },
      );
      assert.equal(scalar(db, `select erased_at from private.actors where id = '${e.id}'`), null);
      assert.equal(
        scalar(db, `select tombstoned_at from private.account_erasures where id = '${requestId}'`),
        null,
      );
      assert.equal(
        scalar(db, `select count(*) from storage.objects where name like '${e.id}/%'`),
        1,
        'the photo object is still there',
      );
      assert.equal(scalar(db, `select count(*) from public.profiles where id = '${e.id}'`), 1);
      assert.equal(
        scalar(
          db,
          `select count(*) from private.ops_alerts where job_id = '${jobId}' and kind = 'erasure_step_failed'`,
        ),
        1,
      );
      const job = rows(
        db,
        `select status, last_error_code, run_after > now() as later from private.jobs where id = '${jobId}'`,
      )[0];
      assert.deepEqual(job, {
        status: 'queued',
        last_error_code: 'REGISTER_UNAVAILABLE',
        later: true,
      });
      assert.equal(register.list().length, 0);
      exec(db, `update private.jobs set run_after = now() where id = '${jobId}'`);
    },
  );

  await check(
    'the tombstone is appended and confirmed before erased_at is set; objects wait for upload URLs to die',
    async () => {
      const results = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register,
        storage,
      });
      const mine = results.find((r) => r.jobId === jobId);
      assert.ok(mine?.deferredUntil, JSON.stringify(results));
      const waited =
        Date.parse(mine.deferredUntil) -
        Date.parse(
          scalar(db, `select revoked_at from private.account_erasures where id = '${requestId}'`),
        );
      assert.equal(waited, 7_500_000, 'step 3 waits 7,500 s after step 1');
      assert.deepEqual(
        register.list().map((x) => x.actorId),
        [e.id],
      );
      assert.notEqual(
        scalar(db, `select erased_at from private.actors where id = '${e.id}'`),
        null,
      );
      assert.ok(
        scalar(
          db,
          `select register_receipt from private.account_erasures where id = '${requestId}'`,
        ).startsWith('sha256:'),
      );
      assert.equal(
        scalar(db, `select count(*) from storage.objects where name like '${e.id}/%'`),
        1,
        'not yet',
      );
      assert.equal(scalar(db, `select status from private.jobs where id = '${jobId}'`), 'queued');
      // Called directly before the upload-URL lifetime has passed, the object step is refused.
      await probeJob(h, db, jobId, async () => {
        stepRefused(
          await serviceRpc(h, 'account_erasure_objects_cleared_v1', {
            p_job: jobId,
            p_worker: PROBE,
          }),
          409,
          'PT409',
          /Upload URLs issued before the request may still be live/,
          'objects too early',
        );
      });
      const early = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register,
        storage,
      });
      assert.equal(
        early.find((r) => r.jobId === jobId),
        undefined,
        'not claimed before its time',
      );
      // The upload-URL lifetime passes (time moved, not waited for).
      exec(
        db,
        `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where id = '${requestId}';
       update private.jobs set run_after = now() where id = '${jobId}'`,
      );
    },
  );

  await check(
    'steps 3 to 5 empty the prefix, the personal rows and the profile; between steps 5 and 6 the account can neither sign in nor onboard',
    async () => {
      // A Storage pass that leaves the object behind does not count as step 3: the job fails, alerts and retries.
      const stuck = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register,
        storage: { deletePrefix: async () => 0 },
      });
      assert.deepEqual(
        stuck.find((r) => r.jobId === jobId),
        { jobId, failed: 'SQL_PT409' },
      );
      assert.equal(
        scalar(
          db,
          `select objects_cleared_at from private.account_erasures where id = '${requestId}'`,
        ),
        null,
      );
      assert.equal(
        scalar(
          db,
          `select count(*) from private.ops_alerts where job_id = '${jobId}' and kind = 'erasure_step_failed'`,
        ),
        2,
      );
      assert.equal(
        scalar(db, `select count(*) from public.profiles where id = '${e.id}'`),
        1,
        'no row purged',
      );
      exec(db, `update private.jobs set run_after = now() where id = '${jobId}'`);
      const results = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register,
        storage,
        stopBefore: 'auth',
      });
      assert.deepEqual(
        results.find((r) => r.jobId === jobId),
        { jobId, stoppedBefore: 'auth' },
      );
      assert.equal(
        scalar(db, `select count(*) from storage.objects where name like '${e.id}/%'`),
        0,
      );
      for (const x of rows(
        db,
        `select entity, relation, owner_column from private.personal_entities where erase in ('purge', 'profile')`,
      ))
        assert.equal(
          Number(
            scalar(db, `select count(*) from ${x.relation} where ${x.owner_column} = '${e.id}'`),
          ),
          0,
          x.entity,
        );
      assert.equal(
        scalar(db, `select linked_user_id from public.gym_members where id = '${card}'`),
        null,
        'the gym link is cleared',
      );
      assert.equal(
        Number(scalar(db, `select count(*) from public.gym_audit where actor_id = '${e.id}'`)),
        auditRows,
        'gym records keep the actor id',
      );
      assert.equal(
        scalar(db, `select count(*) from auth.users where id = '${e.id}'`),
        1,
        'step 6 has not run',
      );
      assert.equal((await signIn(h, e)).ok, false, 'still banned');
      // Even if the ban were lifted by mistake, onboarding refuses an erased actor.
      exec(db, `update auth.users set banned_until = null where id = '${e.id}'`);
      const token = await h.token(e);
      const notices = await h.call('/rest/v1/notice_versions?select=notice,version');
      const v = (n) => notices.data.find((row) => row.notice === n).version;
      const back = await h.rpc(
        'complete_onboarding_v1',
        {
          p_name: 'Back again',
          p_dob: '1990-05-01',
          p_timezone: 'Asia/Kolkata',
          p_locale: 'en',
          p_terms: v('terms'),
          p_privacy: v('privacy'),
        },
        token,
      );
      refused(back, 403, '42501', 'onboarding after erasure');
      assert.equal(scalar(db, `select count(*) from public.profiles where id = '${e.id}'`), 0);
      exec(
        db,
        `update auth.users set banned_until = now() + interval '100 years' where id = '${e.id}'; delete from auth.sessions where user_id = '${e.id}'`,
      );
      // The worker that stopped lost its lease; the next claim recovers the job and finishes it.
      exec(
        db,
        `update private.jobs set lease_expires_at = now() - interval '1 second' where id = '${jobId}'`,
      );
      const done = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register,
        storage,
      });
      assert.deepEqual(
        done.find((r) => r.jobId === jobId),
        { jobId, done: true },
      );
    },
  );

  await check(
    'after step 6 nothing in the database refers to the account except actor-keyed gym and job records; status reads completed',
    async () => {
      assert.equal(scalar(db, `select count(*) from auth.users where id = '${e.id}'`), 0);
      assert.equal(
        okData(
          await serviceRpc(h, 'account_deletion_status_v1', { p_request: requestId }),
          'status',
        ).status,
        'completed',
      );
      assert.equal(
        scalar(db, `select status from private.jobs where id = '${jobId}'`),
        'succeeded',
      );
      assert.deepEqual(
        rows(db, `select result from private.jobs where id = '${jobId}'`)[0].result,
        { requestId },
      );
      const keep = rows(
        db,
        `select relation from private.personal_entities where erase = 'keep'`,
      ).map((x) => x.relation);
      // Every uuid column of every table in public, private and auth, and every storage object name.
      const columns = rows(
        db,
        `select n.nspname || '.' || c.relname as rel, a.attname as col from pg_attribute a join pg_class c on c.oid = a.attrelid
          join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'private', 'auth')
          and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype`,
      );
      const found = [];
      for (const { rel, col } of columns) {
        const n = Number(scalar(db, `select count(*) from ${rel} where "${col}" = '${e.id}'`));
        if (n > 0) found.push(rel);
      }
      assert.deepEqual(
        [...new Set(found)].filter((rel) => !keep.includes(rel)).sort(),
        [],
        'only kept, actor-keyed records',
      );
      assert.equal(
        scalar(
          db,
          `select count(*) from storage.objects where name like '${e.id}/%' or owner_id = '${e.id}'`,
        ),
        0,
      );
      for (const text of ['email', 'MB-7 seed'])
        assert.equal(
          scalar(
            db,
            `select count(*) from private.jobs where (payload::text || coalesce(result::text, '')) ilike '%${text === 'email' ? e.email : text}%'`,
          ),
          0,
          `no ${text} in job records`,
        );
      // A repeated append returns the first receipt and changes nothing.
      const [entry] = register.list();
      assert.equal(
        await register.append(entry),
        scalar(
          db,
          `select register_receipt from private.account_erasures where id = '${requestId}'`,
        ),
      );
      assert.equal(register.list().length, 1);
      assert.deepEqual(controlCounts(), controlBefore, "the control member's rows are untouched");
    },
  );

  await check(
    'restoring the pre-erasure snapshot into a scratch database and replaying the register does not resurrect the account',
    async () => {
      container(db, ['dropdb', '-U', 'postgres', '--if-exists', 'mb7_restore_scratch']);
      const made = container(db, ['createdb', '-U', 'postgres', 'mb7_restore_scratch']);
      assert.equal(made.status, 0, made.stderr);
      try {
        const restored = container(db, [
          'pg_restore',
          '-U',
          'postgres',
          '-d',
          'mb7_restore_scratch',
          '--no-owner',
          '/tmp/mb7-pre-erasure.dump',
        ]);
        // pg_restore reports only what a scratch database cannot take: the existing public schema and the platform's default
        // privileges for its own admin role.
        const errors = restored.stderr
          .split('\n')
          .filter((l) => l.startsWith('pg_restore: error:'));
        assert.ok(
          errors.every((l) =>
            /schema "public" already exists|permission denied to change default privileges/.test(l),
          ),
          errors.join('\n'),
        );
        // Control: the snapshot holds the account, alive, with erased_at empty (so the replay cannot rely on it).
        assert.equal(
          scratchSql(db, `select count(*) from public.profiles where id = '${e.id}'`),
          '1',
        );
        assert.equal(scratchSql(db, `select count(*) from auth.users where id = '${e.id}'`), '1');
        assert.equal(
          scratchSql(db, `select count(*) from public.workout_sessions where owner_id = '${e.id}'`),
          '1',
        );
        assert.equal(
          scratchSql(
            db,
            `select coalesce(erased_at::text, 'null') from private.actors where id = '${e.id}'`,
          ),
          'null',
        );
        const controlRows = scratchSql(
          db,
          `select count(*) from public.meal_items where owner_id = '${control.id}'`,
        );
        // Suppose that after the snapshot the account had become the gym's only owner (then handed it on before erasure):
        // the replay must still purge it, leaving an inert owner role and naming the gym that needs an owner.
        scratchSql(
          db,
          `set session_replication_role = replica;
           update public.gym_roles set role = 'owner' where gym_id = '${gymId}' and user_id = '${e.id}';
           update public.gym_roles set revoked_at = now(), revoked_by = '${owner.id}' where gym_id = '${gymId}' and user_id = '${owner.id}'`,
        );
        const entries = JSON.stringify(register.list()).replaceAll("'", "''");
        const out = JSON.parse(
          scratchSql(db, `select private.restore_tombstones('${entries}'::jsonb, true)`),
        );
        // The register's entries, plus any account the snapshot already marked erased (earlier runs on this replay).
        assert.ok(out.purged.includes(e.id));
        assert.ok(!out.purged.includes(control.id));
        assert.deepEqual(out.remaining, []);
        assert.ok(out.gymsNeedingOwner.includes(gymId), JSON.stringify(out.gymsNeedingOwner));
        for (const sql of [
          `select count(*) from public.profiles where id = '${e.id}'`,
          `select count(*) from auth.users where id = '${e.id}'`,
          `select count(*) from public.workout_sessions where owner_id = '${e.id}'`,
          `select count(*) from public.meal_items where owner_id = '${e.id}'`,
          `select count(*) from public.assets where owner_id = '${e.id}'`,
          `select count(*) from storage.objects where name like '${e.id}/%'`,
          `select count(*) from public.gym_members where linked_user_id = '${e.id}'`,
        ])
          assert.equal(scratchSql(db, sql), '0', sql);
        assert.notEqual(
          scratchSql(
            db,
            `select coalesce(erased_at::text, 'null') from private.actors where id = '${e.id}'`,
          ),
          'null',
        );
        assert.equal(
          scratchSql(db, `select count(*) from public.profiles where id = '${control.id}'`),
          '1',
        );
        assert.equal(
          scratchSql(db, `select count(*) from public.meal_items where owner_id = '${control.id}'`),
          controlRows,
        );
        assert.equal(
          scratchSql(db, `select private.restore_check('[]'::jsonb)`),
          '[]',
          'erased_at copy now covers it too',
        );
        // A profile insert for the erased id (a stale client finishing onboarding) is refused in the restored database too.
        const insert = container(db, [
          'psql',
          '-U',
          'postgres',
          '-d',
          'mb7_restore_scratch',
          '-X',
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `insert into public.profiles(id, display_name, date_of_birth, terms_version, privacy_version) values ('${e.id}', 'x', '1990-01-01', 't', 'p')`,
        ]);
        assert.notEqual(insert.status, 0);
        assert.match(insert.stderr, /Account unavailable/);
        assert.ok(seeded.assetId);
      } finally {
        container(db, ['dropdb', '-U', 'postgres', '--if-exists', 'mb7_restore_scratch']);
        container(db, ['rm', '-f', '/tmp/mb7-pre-erasure.dump']);
      }
    },
  );

  await check(
    'the public web page: its origin passes the CORS preflight, and its own calls sign in, preview and request (source web); status is service-role only',
    async () => {
      const w = await untrackedMember(h, 'erase-web');
      const origin = 'https://delete.fitlog.example';
      for (const [path, headers] of [
        ['/auth/v1/token?grant_type=password', 'apikey,content-type'],
        ['/rest/v1/rpc/account_deletion_preview_v1', 'apikey,authorization,content-type'],
        ['/rest/v1/rpc/account_deletion_request_v1', 'apikey,authorization,content-type'],
      ]) {
        const pre = await fetch(`${target.apiUrl}${path}`, {
          method: 'OPTIONS',
          headers: {
            Origin: origin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': headers,
          },
        });
        assert.ok(pre.status === 200 || pre.status === 204, `${path} preflight ${pre.status}`);
        assert.ok(
          ['*', origin].includes(pre.headers.get('access-control-allow-origin')),
          `${path} allows the page's origin`,
        );
        for (const header of headers.split(','))
          assert.match(
            pre.headers.get('access-control-allow-headers') ?? '',
            new RegExp(header, 'i'),
            `${path} ${header}`,
          );
      }
      // The page's own module, with fetch sending the page's Origin.
      const withOrigin = (url, init) =>
        fetch(url, { ...init, headers: { ...init.headers, Origin: origin } });
      const api = deletionApi(withOrigin, target.apiUrl, target.publishableKey);
      const bad = await api.signInWithPassword(w.email, `${w.password}x`);
      assert.equal(bad.ok, false);
      assert.equal(failureText(bad), 'Those sign-in details did not work.');
      const login = await api.signInWithPassword(w.email, w.password);
      assert.equal(login.ok, true, brief(login));
      const preview = await api.preview(login.data.access_token);
      assert.equal(preview.ok, true, brief(preview));
      assert.deepEqual(preview.data.soleOwnerGyms, []);
      const operationId = randomUUID();
      const done = await api.request(login.data.access_token, operationId);
      assert.equal(done.ok, true, brief(done));
      requests.push(done.data.requestId);
      assert.equal(
        scalar(
          db,
          `select source from private.account_erasures where id = '${done.data.requestId}'`,
        ),
        'web',
      );
      assert.equal(
        scalar(db, `select status from public.profiles where id = '${w.id}'`),
        'deletion_pending',
      );
      assert.equal(
        (await api.signInWithPassword(w.email, w.password)).ok,
        false,
        'signed out and banned at once',
      );
      assert.equal(typeof api.status, 'undefined', 'the page has no anonymous status call');
      const status = okData(
        await serviceRpc(h, 'account_deletion_status_v1', { p_request: done.data.requestId }),
        'status',
      );
      assert.equal(status.status, 'in_progress');
      // Finish it, so nothing is left queued.
      exec(
        db,
        `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where id = '${done.data.requestId}'`,
      );
      await runAccountJobs(h.call, { worker: WORKER, kinds: ['account.erase'], register, storage });
      assert.equal(
        okData(
          await serviceRpc(h, 'account_deletion_status_v1', { p_request: done.data.requestId }),
          'done',
        ).status,
        'completed',
      );
    },
  );

  await check(
    'an erasure past its 30 days is signalled once, and the job is still completed afterwards',
    async () => {
      let f = await untrackedMember(h, 'erase-late');
      f = await fresh(h, f);
      const late = okData(
        await h.rpc(
          'account_deletion_request_v1',
          { p_operation_id: randomUUID(), p_confirmed: true },
          f.token,
        ),
        'late request',
      );
      const lateJob = scalar(
        db,
        `select job_id from private.account_erasures where id = '${late.requestId}'`,
      );
      requests.push(late.requestId, requestId);
      exec(
        db,
        `update private.account_erasures set requested_at = requested_at - interval '31 days', due_at = due_at - interval '31 days',
         revoked_at = revoked_at - interval '31 days', objects_after = objects_after - interval '31 days' where id = '${late.requestId}'`,
      );
      const overdue = okData(await serviceRpc(h, 'account_lifecycle_overdue_v1', {}), 'overdue');
      assert.ok(overdue.some((x) => x.jobId === lateJob && x.kind === 'account.erase'));
      okData(await serviceRpc(h, 'account_lifecycle_overdue_v1', {}), 'again');
      assert.equal(
        scalar(
          db,
          `select count(*) from private.ops_alerts where job_id = '${lateJob}' and kind = 'deadline_missed'`,
        ),
        1,
      );
      const done = await runAccountJobs(h.call, {
        worker: WORKER,
        kinds: ['account.erase'],
        register,
        storage,
      });
      assert.deepEqual(
        done.find((r) => r.jobId === lateJob),
        { jobId: lateJob, done: true },
      );
      assert.equal(scalar(db, `select count(*) from auth.users where id = '${f.id}'`), 0);
      // This suite's own erasures and exports: none is left queued or running.
      assert.equal(
        scalar(
          db,
          `select count(*) from private.jobs where kind like 'account.%' and status in ('queued', 'running')
          and (id in (select job_id from private.account_erasures where id = any('{${requests.join(',')}}'::uuid[])) or user_id in ('${e.id}', '${control.id}'))`,
        ),
        0,
      );
    },
  );
}

export const main = (options) => runFoodSuite('erasure', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
