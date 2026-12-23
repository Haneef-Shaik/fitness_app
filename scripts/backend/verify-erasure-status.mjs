import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { database, exec, okData, refused, rows, scalar, serviceRpc } from './account-harness.mjs';
import {
  fileRegister,
  runAccountJobs,
  unavailableRegister,
  storageApi,
} from './account-worker.mjs';
import { createGym, grantRole } from './gym-fixtures.mjs';
import { invokedDirectly, LOCAL_API_URL } from './local-stack.mjs';
import { activeMember, runPlanSuite } from './plans-harness.mjs';

// PL-11, the erasure signal (PRD 22.3, 23.2; OD19-ER). account_erasure_status_v1 is the one route that answers without a
// session, so what it says and to whom is checked here: `erased` only once the tombstone register has confirmed the erasure,
// `unknown` for every other id with the same reply, a rate limit that does not depend on the id, and nothing else. It moves
// time with SQL and runs the erasure worker, so it runs only on a disposable replay (pnpm backend:test:replay-pl11).

const WORKER = 'pl11-erasure-worker';
const ROUTE = 'account_erasure_status_v1';
const PER_SOURCE = 30;
const CEILING = 600;

async function suite({ h, check, ids, gyms, options, target }) {
  const db = database(options, target);
  if (db.apiUrl === LOCAL_API_URL)
    throw new Error(
      'verify-erasure-status moves time and erases accounts, so it runs only on a disposable replay: pnpm backend:test:replay-pl11',
    );
  const register = fileRegister(mkdtempSync(join(tmpdir(), 'fitlog-pl11-register-')));
  const storage = storageApi(h.call);

  /** An activated member the generic cleanup does not track: erasure deletes it. */
  const untracked = async (label) => {
    const email = h.email(label);
    const password = h.password();
    const created = await h.call('/auth/v1/admin/users', {
      method: 'POST',
      admin: true,
      body: { email, password, email_confirm: true },
    });
    assert.equal(created.ok, true, `create ${label}`);
    const account = { id: created.data.id, email, password };
    return activeMember({ ...h, confirmedAccount: async () => account }, label, []);
  };

  const windows = () => exec(db, 'delete from private.erasure_status_windows');
  /** Calls the route with no session: only the publishable key, as the app does. */
  const ask = (id, { token, headers, method = 'POST' } = {}) =>
    method === 'GET'
      ? h.call(`/rest/v1/rpc/${ROUTE}?p_user=${id}`, { token, headers })
      : h.call(`/rest/v1/rpc/${ROUTE}`, { method, body: { p_user: id }, token, headers });
  const answer = async (id, expected, what, options) => {
    const out = await ask(id, options);
    assert.equal(out.status, 200, `${what}: HTTP ${out.status} ${JSON.stringify(out.data)}`);
    assert.deepEqual(out.data, { status: expected }, what);
  };
  /** A fixed window is a clock minute: a check that fills one starts early enough in it. */
  const freshMinute = async () => {
    const second = Number(scalar(db, 'select extract(second from clock_timestamp())'));
    if (second > 40) await new Promise((done) => setTimeout(done, (61 - second) * 1000));
    windows();
  };

  const owner = await activeMember(h, 'status-owner', ids);
  const live = await activeMember(h, 'status-live', ids);
  const revoked = await activeMember(h, 'status-revoked', ids);
  const subject = await untracked('status-subject');
  const gymId = await createGym(h, owner, gyms);
  await grantRole(h, gymId, subject, 'manager');

  await check(
    'a live account is unknown, asked with no session and with its own token',
    async () => {
      windows();
      await answer(live.id, 'unknown', 'no session');
      await answer(live.id, 'unknown', 'own token', { token: live.token });
    },
  );

  await check('a revoked token is unknown: its account was not erased', async () => {
    windows();
    const login = await h.signIn(revoked.email, revoked.password);
    assert.equal(login.ok, true);
    exec(db, `delete from auth.sessions where user_id = '${revoked.id}'`);
    const renewal = await h.call('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: login.data.refresh_token },
    });
    assert.equal(renewal.ok, false, 'the renewal is refused');
    await answer(revoked.id, 'unknown', 'revoked, no session');
    await answer(revoked.id, 'unknown', 'revoked, its old access token', {
      token: login.data.access_token,
    });
  });

  await check(
    'an id that never existed and a null id are unknown, with the same reply',
    async () => {
      windows();
      await answer(randomUUID(), 'unknown', 'never existed');
      await answer(null, 'unknown', 'null');
    },
  );

  await check(
    'an actor that is not a member is unknown (it can never carry an erasure time)',
    async () => {
      windows();
      const actor = randomUUID();
      exec(db, `insert into private.actors(id, kind) values ('${actor}', 'system')`);
      await answer(actor, 'unknown', 'system actor');
    },
  );

  let jobId;
  await check('a requested erasure the register has not confirmed is still unknown', async () => {
    windows();
    okData(
      await h.rpc(
        'account_deletion_request_v1',
        { p_operation_id: randomUUID(), p_confirmed: true },
        subject.token,
      ),
      'request',
    );
    jobId = scalar(
      db,
      `select job_id from private.account_erasures where actor_id = '${subject.id}'`,
    );
    await answer(subject.id, 'unknown', 'requested');
    await runAccountJobs(h.call, {
      worker: WORKER,
      kinds: ['account.erase'],
      register: unavailableRegister,
      storage,
    });
    assert.equal(
      scalar(db, `select tombstoned_at from private.account_erasures where job_id = '${jobId}'`),
      null,
    );
    await answer(subject.id, 'unknown', 'register unavailable');
  });

  await check('once the register confirmed the append, the id is erased', async () => {
    windows();
    exec(db, `update private.jobs set run_after = now() where id = '${jobId}'`);
    await runAccountJobs(h.call, { worker: WORKER, kinds: ['account.erase'], register, storage });
    assert.notEqual(
      scalar(db, `select tombstoned_at from private.account_erasures where job_id = '${jobId}'`),
      null,
    );
    await answer(subject.id, 'erased', 'tombstoned, no session');
    await answer(subject.id, 'erased', 'tombstoned, any caller', { token: live.token });
    await answer(live.id, 'unknown', 'nobody else changed');
  });

  await check('it stays erased after the rows and the auth user are gone', async () => {
    windows();
    exec(
      db,
      `update private.account_erasures set requested_at = requested_at - interval '3 hours', due_at = due_at - interval '3 hours',
         revoked_at = revoked_at - interval '3 hours', objects_after = objects_after - interval '3 hours' where job_id = '${jobId}';
       update private.jobs set run_after = now() where id = '${jobId}'`,
    );
    await runAccountJobs(h.call, { worker: WORKER, kinds: ['account.erase'], register, storage });
    assert.equal(
      Number(scalar(db, `select count(*) from auth.users where id = '${subject.id}'`)),
      0,
      'the auth user is gone',
    );
    await answer(subject.id, 'erased', 'purged');
  });

  await check(
    'a restore that imports the register answers erased with no erasure record',
    async () => {
      windows();
      const restored = randomUUID();
      exec(
        db,
        `select private.restore_tombstones('[{"actorId":"${restored}","erasedAt":"2026-12-01T00:00:00Z","jobId":"${randomUUID()}"}]'::jsonb, false)`,
      );
      await answer(restored, 'erased', 'restored tombstone');
    },
  );

  await check('only POST answers; a GET says nothing about the account', async () => {
    windows();
    const out = await ask(subject.id, { method: 'GET' });
    assert.notEqual(out.status, 200);
    assert.doesNotMatch(JSON.stringify(out.data), /erased|unknown/);
  });

  await check('one address is limited, whatever id it asks about, with one reply', async () => {
    await freshMinute();
    const headers = { 'cf-connecting-ip': '203.0.113.7' };
    for (let i = 0; i < PER_SOURCE; i += 1)
      await answer(randomUUID(), 'unknown', `call ${i + 1}`, { headers });
    const replies = [];
    for (const id of [subject.id, live.id, randomUUID()]) {
      const out = await ask(id, { headers });
      refused(out, 429, 'PT429', 'over the limit');
      replies.push(JSON.stringify(out.data));
    }
    assert.equal(new Set(replies).size, 1, `limited replies differ: ${replies}`);
    await answer(subject.id, 'erased', 'another address is not limited', {
      headers: { 'cf-connecting-ip': '203.0.113.8' },
    });
    const stored = rows(db, 'select bucket, hits from private.erasure_status_windows');
    assert.ok(stored.length >= 2);
    assert.ok(
      stored.every((row) => !/203\.0\.113/.test(row.bucket)),
      'no address is stored in the clear',
    );
    assert.equal(
      Math.max(...stored.filter((r) => r.bucket !== 'all').map((r) => r.hits)),
      PER_SOURCE,
    );
  });

  await check(
    'without a proxy header of its own, a changed X-Forwarded-For does not reset the limit',
    async () => {
      await freshMinute();
      for (let i = 0; i < PER_SOURCE; i += 1)
        await answer(randomUUID(), 'unknown', `call ${i + 1}`, {
          headers: { 'x-forwarded-for': `198.51.100.${i}` },
        });
      refused(
        await ask(randomUUID(), { headers: { 'x-forwarded-for': '198.51.100.200' } }),
        429,
        'PT429',
        'the address the proxy appended is what counts',
      );
    },
  );

  /** Spends one caller's whole limit, one address per call. */
  const spend = async (address) => {
    for (let i = 0; i < PER_SOURCE; i += 1)
      await answer(randomUUID(), 'unknown', `call ${i + 1} from ${address(i)}`, {
        headers: { 'cf-connecting-ip': address(i) },
      });
  };
  const from = (address) => ask(randomUUID(), { headers: { 'cf-connecting-ip': address } });
  const limited = async (address, what) => refused(await from(address), 429, 'PT429', what);
  const answered = async (address, what) =>
    answer(randomUUID(), 'unknown', what, { headers: { 'cf-connecting-ip': address } });

  await check(
    'one IPv6 /64 shares one limit, and an unrelated address is still answered',
    async () => {
      await freshMinute();
      await spend((i) => `2001:db8:1:2:${(i + 1).toString(16)}:abcd::${i + 1}`);
      await limited('2001:db8:1:2:ffff:ffff:ffff:ffff', 'the same /64');
      await limited('2001:DB8:1:2::1', 'the same /64, written another way');
      await answered('2001:db8:1:3::1', 'the neighbouring /64');
      await answered('203.0.113.9', 'an unrelated address');
    },
  );

  await check(
    'an IPv4-mapped address counts as its IPv4 address, never as one shared /64',
    async () => {
      await freshMinute();
      await spend(() => '::ffff:198.51.100.7');
      await limited('198.51.100.7', 'the plain form of the same address');
      await limited('::ffff:c633:6407', 'the same address in hexadecimal');
      await answered('::ffff:198.51.100.8', 'another mapped address');
      await answered('198.51.100.9', 'another address');
    },
  );

  await check('an unreadable address header joins one shared limit and never fails', async () => {
    await freshMinute();
    const junk = [
      'nonsense',
      '999.1.1.1',
      'fe80::1%eth0',
      '1.2.3.4, 5.6.7.8',
      "'; drop table x;--",
      'x'.repeat(300),
    ];
    await spend((i) => junk[i % junk.length]);
    await limited('still nonsense', 'another unreadable value');
    await answered('203.0.113.10', 'a readable address');
  });

  await check('a ceiling over all addresses holds when the address is forged', async () => {
    await freshMinute();
    exec(
      db,
      `insert into private.erasure_status_windows(bucket, window_start, hits) values ('all', date_trunc('minute', now()), ${CEILING - 1})`,
    );
    await answer(randomUUID(), 'unknown', 'the last one', {
      headers: { 'cf-connecting-ip': '192.0.2.1' },
    });
    for (const [n, id] of [subject.id, live.id].entries())
      refused(
        await ask(id, { headers: { 'cf-connecting-ip': `192.0.2.${n + 2}` } }),
        429,
        'PT429',
        'ceiling',
      );
  });

  await check('old windows are pruned', async () => {
    await freshMinute();
    exec(
      db,
      `insert into private.erasure_status_windows(bucket, window_start, hits) values ('all', date_trunc('minute', now()) - interval '1 hour', 5)`,
    );
    await answer(randomUUID(), 'unknown', 'first call of the minute');
    assert.equal(
      Number(
        scalar(
          db,
          `select count(*) from private.erasure_status_windows where window_start < now() - interval '10 minutes'`,
        ),
      ),
      0,
    );
  });

  await check(
    'grants: it is the only function a signed-out caller may run, and no role may touch its counters',
    async () => {
      const anonymous = rows(
        db,
        `select p.oid::regprocedure::text as fn from pg_proc p join pg_namespace s on s.oid = p.pronamespace
         where s.nspname in ('public','private') and has_function_privilege('anon', p.oid, 'execute')`,
      ).map((row) => row.fn);
      assert.deepEqual(anonymous, [`${ROUTE}(uuid)`]);
      const fn = rows(
        db,
        `select p.prosecdef, p.proconfig, p.provolatile,
           exists(select 1 from aclexplode(p.proacl) a where a.grantee = 0) as public_execute
         from pg_proc p where p.oid = 'public.${ROUTE}(uuid)'::regprocedure`,
      );
      assert.deepEqual(fn, [
        { prosecdef: true, proconfig: ['search_path=""'], provolatile: 'v', public_execute: false },
      ]);
      for (const role of ['anon', 'authenticated', 'service_role'])
        for (const privilege of ['select', 'insert', 'update', 'delete'])
          assert.equal(
            scalar(
              db,
              `select has_table_privilege('${role}', 'private.erasure_status_windows', '${privilege}')`,
            ),
            false,
            `${role} ${privilege}`,
          );
      assert.equal(
        scalar(db, `select has_schema_privilege('anon', 'private', 'usage')`),
        false,
        'anon still has no way into the private schema',
      );
    },
  );

  windows();
  // The restored tombstone and the erased subject stay: an erasure is not undone, and the replay is removed afterwards.
}

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await runPlanSuite('verify-erasure-status', suite, {
    projectDir,
    expectedApiUrl,
  });
}
