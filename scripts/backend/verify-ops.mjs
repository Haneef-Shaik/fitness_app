import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { okData, serviceRpc } from './account-harness.mjs';
import { aiJobs } from './ai-jobs-harness.mjs';
import { adminRpc } from './g18-fixtures.mjs';
import { createGym, gymCmd, ok, purgeGyms, today } from './gym-fixtures.mjs';
import { brief } from './identity-harness.mjs';
import { startedWorkout, setOp } from './logging-harness.mjs';
import { foodMeal, grams, logMeal, saveFood, withFoodCleanup } from './food-harness.mjs';
import { invokedDirectly, LOCAL_API_URL } from './local-stack.mjs';
import { evaluate, loadRules } from './ops-alerts.mjs';
import { activeMember, applyOk, localDate, operation, runPlanSuite } from './plans-harness.mjs';

// PL-9 (PRD 23.2; 003 3.11; AC32): the feature flags and the monitoring signals, over the real API. Who may use them and what
// the signals answer are checked on any local stack and change nothing. The rest switch flags, which changes what every
// account on the stack gets, so it runs only on a disposable replay (`node scripts/backend/replay-pl9.mjs verify`) or on a CI
// runner's throwaway stack, never on the shared local stack. Every account is synthetic and removed afterwards.

const SIGNALS = loadRules()
  .rules.filter((rule) => rule.source === 'database')
  .map((rule) => rule.signal);
/** The only calls that read gym data and stay open with the gym layer off (003 3.11): leaving a gym, stopping its messages,
 * withdrawing a join request and handing over or closing a gym; the deletion preview, which is an account path and never
 * depends on a flag; and the member's record of the programmes already accepted, which the training screens read. */
const OPEN_BY_DESIGN = [
  'account_deletion_preview_v1',
  'gym_join_withdraw_v1',
  'gym_lifecycle_command_v1',
  'gym_offboard_preview_v1',
  'gym_unlink_v1',
  'gym_utility_set_v1',
  'my_programme_sources_v1',
];

async function suite(context) {
  const { check, h, ids, gyms, target } = context;
  withFoodCleanup(h, ids, [], []);
  const ai = aiJobs(context);
  const { sql } = ai;
  const service = async (name, args = {}) => okData(await serviceRpc(h, name, args), name);
  const signals = () => service('ops_signals_v1');
  const flag = (name, enabled, reason = 'verify-ops') =>
    service('feature_flag_set_v1', {
      p_flag: name,
      p_enabled: enabled,
      p_reason: reason,
      p_by: 'verify-ops',
    });
  const member = (label) => activeMember(h, `pl9-${label}`, ids);
  const call = (who, name, args = {}) => h.rpc(name, args, who.token);

  // ---------------------------------------------------------------- on any local stack
  await check(
    'only the service role reads or switches a flag, reads signals or reports a heartbeat',
    async () => {
      const someone = await member('stranger');
      for (const [name, args] of [
        ['feature_flags_v1', {}],
        ['feature_flag_set_v1', { p_flag: 'gym', p_enabled: false, p_reason: 'no', p_by: 'me' }],
        ['ops_signals_v1', {}],
        ['ops_heartbeat_v1', { p_name: 'backup' }],
      ]) {
        for (const token of [someone.token, undefined]) {
          const out = await h.rpc(name, args, token);
          assert.ok([401, 403, 404].includes(out.status), `${name}: ${brief(out)}`);
        }
      }
      const flags = await service('feature_flags_v1');
      assert.deepEqual(
        flags.map((row) => [row.flag, row.enabled]),
        [
          ['ai', true],
          ['gym', true],
          ['messaging', true],
        ],
      );
    },
  );

  await check(
    'the signals are numbers or nothing, one for every rule that reads the database',
    async () => {
      const found = await signals();
      for (const name of SIGNALS) assert.ok(name in found, `no signal ${name}`);
      for (const [name, value] of Object.entries(found))
        assert.ok(value === null || Number.isFinite(value), `${name}: ${JSON.stringify(value)}`);
    },
  );

  const disposable = target.apiUrl !== LOCAL_API_URL || process.env.GITHUB_ACTIONS === 'true';
  if (!disposable) {
    context.io.stdout.write(
      'skipped: the flag and signal checks switch flags, so they run on a replay (replay-pl9.mjs verify) or in CI\n',
    );
    return;
  }

  await check(
    'every gym table and every client call that reads gym data is behind the gym gate',
    async () => {
      // Inside one transaction that is rolled back: nothing another session sees changes.
      const probe = async (route) =>
        (
          await sql(`begin;
        update private.feature_flags set enabled=false where flag='gym';
        create temp table probe(closed boolean) on commit drop; grant all on probe to authenticated;
        select set_config('request.path','${route}',true);
        set local role authenticated;
        do $$ begin perform gate.pre_request(); insert into probe values(false);
          exception when sqlstate 'PT503' then insert into probe values(true); end $$;
        select 'closed:'||closed from probe;
        rollback;`)
        ).includes('closed:true');
      const tables = (
        await sql(
          `select table_name from information_schema.columns where table_schema='public' and column_name='gym_id' group by 1
       union select table_name from information_schema.tables where table_schema='public' and table_name like 'gym%'`,
        )
      ).split('\n');
      assert.ok(tables.length > 10, `only ${tables.length} gym tables found`);
      for (const table of tables) assert.equal(await probe(`/${table}`), true, `table ${table}`);
      // The public wrapper, and every private function it names, one step down.
      const readers = (
        await sql(`
      select distinct p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
       left join pg_proc q on q.pronamespace='private'::regnamespace and p.prosrc ~ ('private\\.'||q.proname||'\\M')
      where has_function_privilege('authenticated',p.oid,'execute')
        and (p.prosrc||coalesce(q.prosrc,'')) ~ '(public|private)\\.gym'
      order by 1`)
      ).split('\n');
      assert.ok(readers.length > 40, `only ${readers.length} gym calls found`);
      const open = [];
      for (const name of readers) if (!(await probe(`/rpc/${name}`))) open.push(name);
      assert.deepEqual(open, OPEN_BY_DESIGN, 'gym calls that stay open with the gym layer off');
      for (const route of ['/rpc/apply_operation_v1', '/workout_sessions', '/rpc/my_sessions_v1'])
        assert.equal(await probe(route), false, route);
    },
  );

  const allOn = async () => {
    for (const name of ['ai', 'messaging', 'gym']) await flag(name, true);
  };
  /** Switches the named flags off for one check, and always back on. */
  const off = async (names, run) => {
    try {
      for (const name of names) await flag(name, false);
      await run();
    } finally {
      await allOn();
    }
  };

  const owner = await member('owner');
  const gym = await createGym(h, owner, gyms);
  // It has a job and message rows, which the gym suites' own purge removes (run before the accounts are).
  const cleanup = h.cleanup;
  h.cleanup = async () => [
    ...(await purgeGyms(h, gyms.splice(0), {
      projectDir: context.options.projectDir,
      expectedApiUrl: context.options.expectedApiUrl ?? target.apiUrl,
    })),
    ...(await cleanup()),
  ];
  const joined = async (phone) => {
    const memberId = randomUUID();
    ok(
      await gymCmd(h, owner, gym, 'member.save', {
        memberId,
        name: 'PL-9 fixture',
        phone,
        ageStatus: 'adult',
        joinedOn: today(-30),
        noticeVersion: 'dev',
      }),
      'member.save',
    );
    return memberId;
  };
  const enqueue = async (memberId) =>
    ok(
      await adminRpc(h, 'message_enqueue_v1', {
        p_gym: gym,
        p_member: memberId,
        p_purpose: 'renewal',
        p_language: 'en',
        p_variables: { gym_name: 'Fixture Gym', end_date: '2027-01-31' },
        p_logical_key: `pl9-${randomUUID()}`,
      }),
      'message_enqueue_v1',
    ).id;
  const messageStatus = (id) =>
    sql(`select status from private.message_dispatches where id='${id}'`);
  const jobStatus = (id) => sql(`select status from private.jobs where id='${id}'`);

  await check(
    'a flag change needs a reason and a name, and its history cannot be rewritten',
    async () => {
      for (const args of [
        { p_flag: 'ai', p_enabled: false, p_reason: ' ', p_by: 'x' },
        { p_flag: 'ai', p_enabled: false, p_reason: 'why not', p_by: '' },
        { p_flag: 'ai', p_enabled: null, p_reason: 'why not', p_by: 'x' },
        { p_flag: 'workouts', p_enabled: false, p_reason: 'why not', p_by: 'x' },
      ]) {
        const out = await serviceRpc(h, 'feature_flag_set_v1', args);
        assert.equal(out.status, 400, `${JSON.stringify(args)}: ${brief(out)}`);
      }
      await off(['ai'], async () => {
        assert.equal(
          await sql(
            `select reason||'/'||changed_by from private.feature_flag_changes where flag='ai' order by id desc limit 1`,
          ),
          'verify-ops/verify-ops',
        );
      });
      for (const statement of [
        `update private.feature_flag_changes set reason='rewritten'`,
        'delete from private.feature_flag_changes',
        'truncate private.feature_flag_changes',
      ])
        await assert.rejects(sql(statement), /append-only/, statement);
    },
  );

  await check(
    'gym off: every gym screen and call is 503 FEATURE_DISABLED, the exits and account paths are not',
    async () => {
      const queued = ok(
        await h.rpc(
          'gym_job_enqueue_v1',
          { p_command: { id: randomUUID(), gymId: gym, kind: 'gym.export', payload: {} } },
          owner.token,
        ),
        'gym_job_enqueue_v1',
      );
      const closed = (out, what) => {
        assert.equal(out.status, 503, `${what}: ${brief(out)}`);
        assert.deepEqual([out.data.hint, out.data.details], ['FEATURE_DISABLED', 'gym'], what);
      };
      await off(['gym'], async () => {
        closed(await gymCmd(h, owner, gym, 'gym.update', {}), 'gym_command_v1');
        closed(await call(owner, 'gym_workspaces_v1'), 'gym_workspaces_v1');
        closed(await call(owner, 'my_gym_card_v1', { p_gym: gym }), 'my_gym_card_v1');
        closed(await h.call('/rest/v1/gyms?select=id', { token: owner.token }), 'gyms');
        closed(
          await h.call(`/rest/v1/gym_members?gym_id=eq.${gym}`, { token: owner.token }),
          'gym_members',
        );
        closed(
          await h.call('/graphql/v1', {
            method: 'POST',
            token: owner.token,
            body: { query: '{ gymsCollection { edges { node { id } } } }' },
          }),
          'graphql',
        );
        closed(
          await serviceRpc(h, 'job_claim_v1', { p_worker: 'pl9', p_limit: 50 }),
          'job_claim_v1',
        );
        assert.equal(await jobStatus(queued.id), 'queued', 'the job waits, unclaimed');
        for (const [name, args] of [
          ['gym_unlink_v1', { p_gym: gym }],
          ['gym_utility_set_v1', { p_gym: gym, p_enabled: false }],
        ]) {
          const out = await call(owner, name, args);
          assert.notEqual(out.status, 503, `${name}: ${brief(out)}`);
        }
        const exporter = await member('exporter');
        okData(
          await call(exporter, 'account_export_request_v1', { p_operation_id: randomUUID() }),
          'export',
        );
        okData(await call(exporter, 'account_deletion_preview_v1'), 'deletion preview');
      });
      const claimed = await service('job_claim_v1', { p_worker: 'pl9', p_limit: 50 });
      assert.ok(
        claimed.some((job) => job.id === queued.id),
        'claimed once the layer is back',
      );
    },
  );

  await check(
    'AI off: a request is refused with nothing written or spent, and manual food still works',
    async () => {
      const eater = await ai.member();
      await ai.cap(1_000_000_000_000);
      const spent = await ai.spent();
      await off(['ai'], async () => {
        await ai.refused(
          eater,
          'ai_submit_v1',
          { p_request: ai.describe(eater) },
          503,
          'AI_UNAVAILABLE',
        );
        assert.deepEqual(await ai.ok(eater, 'ai_analyses_v1'), []);
        assert.equal(await ai.spent(), spent);
        const reserve = await service('ai_spend_reserve_v1', {
          p_dispatch: randomUUID(),
          p_model: 'claude-opus-5-6',
          p_kind: 'text',
          p_micros: 10,
        });
        assert.equal(reserve.status, 'disabled');
        const food = await saveFood(h, eater);
        await logMeal(h, eater, foodMeal(localDate(eater.timezone), food, grams(100)));
      });
      const body = ai.describe(eater);
      await ai.submit(eater, body);
      await ai.work();
      assert.equal((await ai.get(eater, body.id)).status, 'ready', 'and again once it is on');
    },
  );

  await check(
    'AI off: a job accepted before the switch ends without a call, its money and allowance given back',
    async () => {
      const eater = await ai.member();
      const body = ai.describe(eater);
      const before = await ai.spent();
      await ai.submit(eater, body);
      assert.ok((await ai.spent()) > before, 'money is held');
      await off(['ai'], async () => {
        const calls = ai.calls.length;
        await ai.work();
        assert.equal(ai.calls.length, calls, 'no provider call');
      });
      const done = await ai.get(eater, body.id);
      assert.deepEqual([done.status, done.failureCode], ['failed', 'PROVIDER_UNAVAILABLE']);
      assert.equal(await ai.spent(), before);
      assert.equal(
        await sql(`select allowance from private.ai_analyses where id='${body.id}'`),
        'released',
      );
    },
  );

  await check('AI off: a call that fails after the switch is not tried again', async () => {
    const eater = await ai.member();
    const body = ai.describe(eater);
    await ai.submit(eater, body);
    const [job] = await service('ai_job_claim_v1', { p_worker: 'pl9', p_limit: 1 });
    assert.equal(job.operationId, body.operationId, 'the claim names the member operation');
    await service('ai_dispatch_v1', {
      p_dispatch: job.dispatchId,
      p_model: 'claude-opus-5-6',
      p_micros: 160_000,
    });
    await off(['ai'], async () => {
      const answer = await service('ai_finish_v1', {
        p_dispatch: job.dispatchId,
        p_report: {
          outcome: 'failed',
          code: 'PROVIDER_UNAVAILABLE',
          retryable: true,
          costMicros: 0,
          worker: 'pl9',
        },
      });
      assert.equal(answer.status, 'failed');
      assert.equal(
        await sql(`select failure_code from private.ai_analyses where id='${body.id}'`),
        'PROVIDER_UNAVAILABLE',
        'ended by its own failure, not by a refused reservation',
      );
    });
  });

  await check(
    'messaging off: gym messages and pushes stay queued and unsent, and go once it is on',
    async () => {
      const memberId = await joined('+919800000101');
      const id = await enqueue(memberId);
      const reader = await member('push');
      okData(
        await call(reader, 'push_device_register_v1', {
          p_token: `ExponentPushToken[${randomUUID()}]`,
          p_platform: 'android',
        }),
        'register',
      );
      const notice = randomUUID();
      await sql(
        `select private.notify('${reader.id}','export_ready','account/export/${notice}','{}'::jsonb,'pl9:${notice}')`,
      );
      const pushStatus = () =>
        sql(`select status from private.push_deliveries where owner_id='${reader.id}'`);
      await off(['messaging'], async () => {
        assert.deepEqual(await service('message_claim_v1', { p_worker: 'pl9', p_limit: 100 }), []);
        assert.deepEqual(await service('push_claim_v1', { p_limit: 100 }), { messages: [] });
        assert.deepEqual([await messageStatus(id), await pushStatus()], ['queued', 'queued']);
      });
      await off(['gym'], async () => {
        const refused = await serviceRpc(h, 'message_claim_v1', { p_worker: 'pl9', p_limit: 100 });
        assert.deepEqual(okData(refused, 'claim'), []);
        assert.equal(await messageStatus(id), 'queued', 'gym off holds gym messages too');
      });
      const claimed = await service('message_claim_v1', { p_worker: 'pl9', p_limit: 100 });
      assert.ok(claimed.some((row) => row.id === id));
      await service('push_claim_v1', { p_limit: 100 });
      assert.equal(await pushStatus(), 'sending');
    },
  );

  await check(
    'all three off, and the flags table gone: a workout is still started, logged, finished and read',
    async () => {
      const lifter = await member('lifter');
      const train = async () => {
        const s = await startedWorkout(h, lifter);
        const set = setOp(lifter, s.id, s.instanceId, 1);
        await applyOk(h, lifter, set);
        await applyOk(
          h,
          lifter,
          operation(lifter, 'session.finish', s.id, 2, {
            status: 'completed',
            endedAt: new Date().toISOString(),
            notes: '',
          }),
        );
        const stored = await h.call(`/rest/v1/performed_sets?session_id=eq.${s.id}`, {
          token: lifter.token,
        });
        assert.equal(stored.data.length, 1);
      };
      await off(['ai', 'messaging', 'gym'], train);
      await sql('alter table private.feature_flags rename to feature_flags_away');
      try {
        await train();
      } finally {
        await sql('alter table private.feature_flags_away rename to feature_flags');
      }
    },
  );

  await check('each seeded fault shows in the signals and fires its rule', async () => {
    await sql(`delete from private.ops_heartbeats where name='backup'`);
    const before = await signals();
    const lifter = await member('late');
    const s = await startedWorkout(h, lifter);
    await applyOk(
      h,
      lifter,
      setOp(lifter, s.id, s.instanceId, 1, {
        performedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      }),
    );
    const job =
      await sql(`with j as (insert into private.jobs(kind,scope,user_id,run_after) values('pl9.stuck','user','${lifter.id}',now()-interval '1 hour') returning id)
      select id from j`);
    await sql(
      `insert into private.job_attempts(job_id,attempt,outcome,error_code) select '${job}',n,'failed','PL9' from generate_series(1,3) n`,
    );
    const held = await enqueue(await joined('+919800000102'));
    await sql(
      `update private.message_dispatches set status='held',held_at=now()-interval '2 hours',dispatch_id=gen_random_uuid() where id='${held}'`,
    );
    await sql(
      `insert into private.webhook_events(provider,event_id,status,event_time) values('test','pl9-${randomUUID()}','sent',now()-interval '10 minutes')`,
    );
    await sql(
      `insert into public.gym_receipt_counters(gym_id,year,kind,last) values('${gym}',2026,'payment',2)`,
    );
    for (const [label, offset] of [
      ['overdue', '-1 hour'],
      ['due', '1 hour'],
    ]) {
      const who = await member(label);
      okData(
        await call(who, 'account_export_request_v1', { p_operation_id: randomUUID() }),
        'export',
      );
      await sql(
        `update private.jobs set deadline=now()+interval '${offset}' where kind='account.export' and user_id='${who.id}'`,
      );
    }
    const found = await signals();
    assert.ok(found['jobs.oldest_due_seconds'] >= 3_600);
    assert.equal(found['jobs.failed_1h'], before['jobs.failed_1h'] + 3);
    assert.ok(found['messages.held_oldest_seconds'] >= 7_200);
    assert.ok(found['webhooks.lag_p95_seconds'] >= 599);
    assert.ok(found['sync.lag_p95_seconds'] > 900, `lag ${found['sync.lag_p95_seconds']}`);
    assert.equal(found['receipts.series_with_gaps'], before['receipts.series_with_gaps'] + 1);
    assert.equal(found['deadlines.overdue'], before['deadlines.overdue'] + 1);
    assert.equal(found['deadlines.due_6h'], before['deadlines.due_6h'] + 1);
    assert.equal(found['backup.age_seconds'], null, 'no backup has reported');
    const firing = async () =>
      evaluate(loadRules(), await signals())
        .filter((r) => r.state === 'firing')
        .map((r) => r.id);
    const now = await firing();
    for (const id of [
      'job-queue-age',
      'job-failures',
      'message-held',
      'webhook-lag',
      'outbox-age',
      'receipt-gaps',
      'deadline-missed',
      'deadline-near',
      'backup-stale',
    ])
      assert.ok(now.includes(id), `${id} did not fire: ${now}`);
    okData(await serviceRpc(h, 'ops_heartbeat_v1', { p_name: 'backup' }), 'heartbeat');
    assert.ok((await signals())['backup.age_seconds'] <= 5);
    assert.ok(!(await firing()).includes('backup-stale'));
    await sql(`delete from public.gym_receipt_counters where gym_id='${gym}'`);
  });
}

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await runPlanSuite(
    'PL-9 ops',
    suite,
    projectDir ? { projectDir, expectedApiUrl } : {},
  );
}
