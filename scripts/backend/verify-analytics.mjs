import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { database, execError, rows, scalar, exec } from './account-harness.mjs';
import { confirmThroughAi, failThroughAi } from './analytics-ai-fixtures.mjs';
import { flowChecks } from './analytics-flow-checks.mjs';
import { logMeal, nutrients, quickMeal } from './food-harness.mjs';
import { preview as importPreview, importRows } from './g17-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { checkin, goodCheckin, linkedAdult, posterCmd } from './g19-fixtures.mjs';
import { accept, saveTemplate, sendOffer } from './g21-fixtures.mjs';
import {
  createGym,
  freezeCmd,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  seedLedger,
  addMember,
} from './gym-fixtures.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import { analyticsEventRecordSchema } from '../../packages/domain/src/analytics.ts';
import { setOp, startOp } from './logging-harness.mjs';
import { activeMember, applyOk, localDate, operation, runPlanSuite } from './plans-harness.mjs';

// PL-10, product analytics events (PRD 23.3, 22.1): every event through the command that causes it, the closed shape that
// keeps personal data out, who may read or send, erasure, and the checked-in launch funnel. Runs on a disposable replay;
// every account is synthetic and removed afterwards.

export const FUNNEL_SQL = join(REPO_ROOT, 'scripts/analytics/launch-funnel.sql');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EVENT_COLUMNS = [
  'event:text',
  'gym_subject_id:uuid',
  'id:bigint',
  'occurred_at:timestamp with time zone',
  'operation_id:uuid',
  'recorded_at:timestamp with time zone',
  'subject_id:uuid',
  'version:smallint',
];
// Values a member or a gym typed or measured, none of which may reach an event.
const SENTINEL = {
  person: 'Zebulon Sentinelson',
  meal: 'Sentinel paneer curry',
  gym: 'Sentinel Iron House',
  weight: 83.7,
  load: 137.5,
  note: 'sentinel knee pain note',
};

async function suite({ h, check, ids, gyms, options, target }) {
  const db = database(options, target);
  const sql = sqlOn(options);
  const member = (label) => activeMember(h, `analytics-${label}`, ids);
  const eventsOf = (userId) =>
    rows(
      db,
      `select e.event, e.version, e.operation_id, e.subject_id, e.gym_subject_id, e.occurred_at, e.recorded_at
       from private.analytics_events e join private.analytics_subjects s on s.subject_id = e.subject_id
       where s.user_id = '${userId}' order by e.id`,
    );
  const named = (userId, event) => eventsOf(userId).filter((row) => row.event === event);
  /** Exactly one `event` for the account, with a pseudonym, version 1, a time and the operation id. */
  const one = (userId, event, operationId) => {
    const found = named(userId, event);
    assert.equal(found.length, 1, `${event}: ${found.length} events`);
    const [row] = found;
    assert.equal(row.version, 1, `${event} version`);
    assert.match(row.subject_id, UUID);
    assert.notEqual(row.subject_id, userId, `${event} must not carry the account id`);
    assert.match(row.operation_id, UUID);
    if (operationId) assert.equal(row.operation_id, operationId, `${event} operation id`);
    assert.ok(!Number.isNaN(Date.parse(row.occurred_at)), `${event} occurred_at`);
    assert.ok(
      Date.parse(row.occurred_at) <= Date.parse(row.recorded_at),
      `${event} is not in the future`,
    );
    return row;
  };
  const gymPseudonym = (gymId) =>
    scalar(db, `select subject_id from private.analytics_gyms where gym_id = '${gymId}'`);
  const oneInGym = (userId, event, gymId, operationId) => {
    const row = one(userId, event, operationId);
    assert.match(String(row.gym_subject_id), UUID, `${event} has a gym pseudonym`);
    assert.equal(row.gym_subject_id, gymPseudonym(gymId), `${event} gym pseudonym`);
    assert.notEqual(row.gym_subject_id, gymId, `${event} must not carry the gym id`);
    return row;
  };

  // ------------------------------------------------------------ signup
  let signup;
  // Accounts the sign-up route made are not in the harness's registry, so the suite removes them itself.
  const signups = [];
  const signUpRaw = async () => {
    const address = `analytics-signup-${randomUUID()}@example.test`;
    const password = `Pw-${randomUUID()}`;
    const out = await h.call('/auth/v1/signup', {
      method: 'POST',
      body: { email: address, password },
    });
    assert.equal(out.ok, true, `signup: ${out.status} ${JSON.stringify(out.data)}`);
    const id = out.data.id ?? out.data.user?.id;
    ids.push(id);
    signups.push(id);
    return { id, address, password };
  };
  await check(
    'signup_started: a sign-up request is one event, before the address is confirmed',
    async () => {
      signup = await signUpRaw();
      one(signup.id, 'signup_started');
      assert.equal(named(signup.id, 'signup_completed').length, 0);
    },
  );
  await check(
    'signup_completed: confirming the address is one event; a later change adds none',
    async () => {
      const confirm = () =>
        h.call(`/auth/v1/admin/users/${signup.id}`, {
          method: 'PUT',
          admin: true,
          body: { email_confirm: true },
        });
      assert.equal((await confirm()).ok, true);
      one(signup.id, 'signup_completed');
      assert.equal((await confirm()).ok, true);
      one(signup.id, 'signup_completed');
      one(signup.id, 'signup_started');
    },
  );
  await check(
    'onboarding_completed: finishing onboarding is one event, replayed or not',
    async () => {
      const who = await member('onboard');
      const first = one(who.id, 'onboarding_completed');
      exec(db, `update public.profiles set onboarding_complete = true where id = '${who.id}'`);
      assert.deepEqual(
        named(who.id, 'onboarding_completed').map((r) => r.operation_id),
        [first.operation_id],
      );
    },
  );

  // ------------------------------------------------------------ training
  let lifter;
  let workout;
  await check('workout_started: the start command is one event with its operation id', async () => {
    lifter = await member('lifter');
    workout = startOp(lifter, new Date(Date.now() - 3_600_000));
    await applyOk(h, lifter, workout.op);
    const row = one(lifter.id, 'workout_started', workout.op.id);
    assert.equal(
      Date.parse(row.occurred_at),
      Date.parse(workout.op.payload.session.startedAt),
      'the time the workout started, not the time it synced',
    );
  });
  let set;
  await check(
    'set_committed: a set is one event with its operation id; a replay adds none',
    async () => {
      set = setOp(lifter, workout.id, workout.instanceId, 1, {
        loadKg: SENTINEL.load,
        notes: SENTINEL.note,
        performedAt: new Date(Date.now() - 1_800_000).toISOString(),
      });
      await applyOk(h, lifter, set);
      await applyOk(h, lifter, set);
      const row = one(lifter.id, 'set_committed', set.id);
      assert.equal(Date.parse(row.occurred_at), Date.parse(set.payload.set.performedAt));
    },
  );
  await check(
    'workout_finished: finishing is one event; a discarded workout finishes nothing',
    async () => {
      const finish = operation(lifter, 'session.finish', workout.id, 2, {
        status: 'completed',
        endedAt: new Date().toISOString(),
        notes: '',
      });
      await applyOk(h, lifter, finish);
      one(lifter.id, 'workout_finished', finish.id);
      const other = startOp(lifter);
      await applyOk(h, lifter, other.op);
      await applyOk(
        h,
        lifter,
        operation(lifter, 'session.finish', other.id, 1, {
          status: 'discarded',
          endedAt: new Date().toISOString(),
          notes: '',
        }),
      );
      assert.equal(named(lifter.id, 'workout_finished').length, 1);
      assert.equal(named(lifter.id, 'workout_started').length, 2);
    },
  );
  await check('a time ahead of the server clock is recorded as now', async () => {
    const early = await member('clock');
    const operationId = randomUUID();
    scalar(
      db,
      `select private.analytics_emit('paywall_opened','${early.id}','${operationId}', now() + interval '1 day')`,
    );
    one(early.id, 'paywall_opened', operationId);
  });

  // ------------------------------------------------------------ food and AI
  await check('meal_confirmed: logging a meal is one event with its operation id', async () => {
    const eater = await member('eater');
    // Yesterday's meal: noon today is still ahead of a morning run, and a future time is clamped to now.
    const daysAgo = (days) => localDate(eater.timezone, new Date(Date.now() - days * 86_400_000));
    const meal = quickMeal(daysAgo(1), SENTINEL.meal, nutrients(512));
    const op = operation(eater, 'meal.log', meal.id, 0, { meal });
    await applyOk(h, eater, op);
    one(eater.id, 'meal_confirmed', op.id);
    await logMeal(h, eater, { ...meal, category: 'dinner' }, 1);
    assert.equal(named(eater.id, 'meal_confirmed').length, 1, 'an edit is not a new confirmation');
    assert.equal(
      Date.parse(named(eater.id, 'meal_confirmed')[0].occurred_at),
      Date.parse(meal.consumedAt),
      'the meal time',
    );
    const copy = operation(eater, 'meal.copy', randomUUID(), 0, {
      sourceDate: meal.localDate,
      destinationDate: daysAgo(2),
      timezone: eater.timezone,
    });
    await applyOk(h, eater, copy);
    assert.equal(
      named(eater.id, 'meal_confirmed').filter((r) => r.operation_id === copy.id).length,
      1,
      'meal.copy',
    );
  });

  // AI-3 queues an analysis as an ai.food_analysis job and ends the job as succeeded or failed.
  const jobs = [];
  const queueAnalysis = (userId) => {
    const operationId = randomUUID();
    const id = scalar(db, 'select gen_random_uuid()');
    exec(
      db,
      `insert into private.jobs(id,kind,scope,user_id,operation_id,max_attempts)
       values('${id}','ai.food_analysis','user','${userId}','${operationId}',4)`,
    );
    jobs.push(id);
    return { id, operationId };
  };
  const endJob = (job, status) =>
    exec(
      db,
      `update private.jobs set status = '${status}', updated_at = now() where id = '${job.id}'`,
    );
  let analyst;
  await check(
    'analysis_started: queueing an analysis is one event with its operation id',
    async () => {
      analyst = await member('analyst');
      const job = queueAnalysis(analyst.id);
      one(analyst.id, 'analysis_started', job.operationId);
      exec(
        db,
        `insert into private.jobs(kind,scope,user_id,operation_id) values('account.export_probe','user','${analyst.id}','${randomUUID()}')`,
      );
      assert.equal(
        named(analyst.id, 'analysis_started').length,
        1,
        'another job kind is not an analysis',
      );
    },
  );
  await check(
    'analysis_ready: a finished analysis is one event; a cancelled one is none',
    async () => {
      const [job] = jobs;
      endJob({ id: job }, 'succeeded');
      endJob({ id: job }, 'succeeded');
      one(
        analyst.id,
        'analysis_ready',
        scalar(db, `select operation_id from private.jobs where id = '${job}'`),
      );
      endJob(queueAnalysis(analyst.id), 'cancelled');
      assert.equal(named(analyst.id, 'analysis_ready').length, 1);
      assert.equal(named(analyst.id, 'analysis_failed').length, 0);
    },
  );
  await check('analysis_failed: a failed analysis is one event with its operation id', async () => {
    const job = queueAnalysis(analyst.id);
    endJob(job, 'failed');
    one(analyst.id, 'analysis_failed', job.operationId);
    const stuck = queueAnalysis(analyst.id);
    endJob(stuck, 'needs_attention');
    assert.equal(
      named(analyst.id, 'analysis_failed').filter((r) => r.operation_id === stuck.operationId)
        .length,
      1,
    );
    const ready = named(analyst.id, 'analysis_ready').length;
    exec(
      db,
      `update private.jobs set status = 'succeeded' where user_id = '${analyst.id}' and kind = 'account.export_probe'`,
    );
    assert.equal(
      named(analyst.id, 'analysis_ready').length,
      ready,
      'another job kind ends no analysis',
    );
  });
  await check(
    'analysis_confirmed: confirming proposals is one event and one meal_confirmed per operation',
    async () => {
      const who = await member('confirmer');
      const operationId = randomUUID();
      // AI-3's confirmations table, or a stand-in with the two columns the trigger reads, in a transaction that is kept.
      const real = scalar(db, `select to_regclass('private.ai_confirmations') is not null`);
      if (real)
        assert.equal(
          scalar(
            db,
            `select count(*) from pg_trigger where tgrelid = to_regclass('private.ai_confirmations') and tgname = 'analytics_ai_confirmed'`,
          ),
          1,
          'AI-3 is here, so its confirmations must be measured',
        );
      exec(
        db,
        `begin;
       create table private.analytics_probe(owner_id uuid, operation_id uuid);
       create trigger analytics_ai_confirmed after insert on private.analytics_probe
         for each row execute function private.analytics_ai_confirmed();
       insert into private.analytics_probe values('${who.id}','${operationId}'),('${who.id}','${operationId}');
       drop table private.analytics_probe;
       commit`,
      );
      one(who.id, 'analysis_confirmed', operationId);
      one(who.id, 'meal_confirmed', operationId);
    },
  );
  await check(
    'analysis_confirmed through AI-3 itself, where its migration is applied: two items, one event of each',
    async () => {
      if (!scalar(db, `select to_regclass('private.ai_confirmations') is not null`)) return;
      const who = await member('ai-confirm');
      const { submitOp, confirmOp, mealItemIds } = await confirmThroughAi(h, db, who);
      assert.equal(
        scalar(
          db,
          `select count(*) from public.meal_items where id in ('${mealItemIds.join("','")}')`,
        ),
        2,
        'both meals saved',
      );
      one(who.id, 'analysis_started', submitOp);
      one(who.id, 'analysis_ready', submitOp);
      one(who.id, 'analysis_confirmed', confirmOp);
      one(who.id, 'meal_confirmed', confirmOp);
    },
  );
  await check(
    'analysis_failed through AI-3 itself, where its migration is applied: a refused call is one event',
    async () => {
      if (!scalar(db, `select to_regclass('private.ai_confirmations') is not null`)) return;
      const who = await member('ai-fail');
      const { submitOp } = await failThroughAi(h, db, who);
      one(who.id, 'analysis_started', submitOp);
      one(who.id, 'analysis_failed', submitOp);
      assert.equal(named(who.id, 'analysis_ready').length, 0);
    },
  );
  await check(
    'analytics_attach_ai attaches the trigger once the confirmations table exists',
    async () => {
      const real = scalar(db, `select to_regclass('private.ai_confirmations') is not null`);
      if (real) return;
      const out = sql(
        `begin;
       select private.analytics_attach_ai();
       create table private.ai_confirmations(owner_id uuid, operation_id uuid);
       select private.analytics_attach_ai();
       select private.analytics_attach_ai();
       select count(*) from pg_trigger where tgrelid = 'private.ai_confirmations'::regclass and tgname = 'analytics_ai_confirmed';
       rollback`,
      );
      assert.deepEqual(
        out.split('\n').filter((line) => /^[tf0-9]+$/.test(line)),
        ['f', 't', 't', '1'],
      );
    },
  );

  // ------------------------------------------------------------ client events
  const send = (who, event, operationId = randomUUID(), userId = who.id) =>
    h.rpc(
      'analytics_record_v1',
      { p_event: event, p_operation_id: operationId, p_user: userId },
      who.token,
    );
  await check('history_previous_opened: a phone records it once per operation id', async () => {
    const who = await member('history');
    const operationId = randomUUID();
    assert.equal(okData(await send(who, 'history_previous_opened', operationId)), true);
    assert.equal(okData(await send(who, 'history_previous_opened', operationId)), false);
    one(who.id, 'history_previous_opened', operationId);
  });
  await check('paywall_opened: a phone records it (no paywall screen calls it yet)', async () => {
    const who = await member('paywall');
    const operationId = randomUUID();
    assert.equal(okData(await send(who, 'paywall_opened', operationId)), true);
    one(who.id, 'paywall_opened', operationId);
  });
  await check(
    'purchase_verified: the server-only emitter records it (the entitlement goal calls it)',
    async () => {
      const who = await member('buyer');
      const operationId = randomUUID();
      assert.equal(
        scalar(
          db,
          `select private.analytics_emit('purchase_verified','${who.id}','${operationId}')`,
        ),
        true,
      );
      one(who.id, 'purchase_verified', operationId);
    },
  );
  await check(
    'a send for another account, a server event and an unknown name record nothing',
    async () => {
      const [a, b] = [await member('a'), await member('b')];
      // The send was made for A, and B is signed in by the time it arrives.
      assert.equal(okData(await send(b, 'history_previous_opened', randomUUID(), a.id)), false);
      assert.equal(named(a.id, 'history_previous_opened').length, 0);
      assert.equal(named(b.id, 'history_previous_opened').length, 0);
      for (const event of ['purchase_verified', 'set_committed', 'no_such_event']) {
        const out = await send(a, event);
        assert.equal(out.ok, false, `${event} must be refused`);
        assert.equal(out.data.code, '22023', event);
      }
      assert.equal(
        eventsOf(a.id).filter(
          (r) => r.event !== 'onboarding_completed' && !r.event.startsWith('signup'),
        ).length,
        0,
      );
    },
  );
  await check('a phone is limited to 200 of its own events a day, per account', async () => {
    const who = await member('flood');
    const emit = (event, count) =>
      exec(
        db,
        `select private.analytics_emit('${event}','${who.id}',gen_random_uuid()) from generate_series(1,${count})`,
      );
    // Server events do not use the allowance.
    emit('set_committed', 250);
    emit('history_previous_opened', 199);
    assert.equal(okData(await send(who, 'paywall_opened')), true, 'the 200th');
    assert.equal(okData(await send(who, 'paywall_opened')), false, 'the 201st');
    assert.equal(named(who.id, 'paywall_opened').length, 1);
    const other = await member('quiet');
    assert.equal(
      okData(await send(other, 'paywall_opened')),
      true,
      'another account is not limited',
    );
    exec(
      db,
      `update private.analytics_events e set recorded_at = now() - interval '25 hours', occurred_at = now() - interval '25 hours'
       from private.analytics_subjects s where s.subject_id = e.subject_id and s.user_id = '${who.id}'`,
    );
    assert.equal(okData(await send(who, 'paywall_opened')), true, 'yesterday does not count');
  });

  // ------------------------------------------------------------ gym
  const notices = await noticeVersions(h);
  const owner = await member('owner');
  const gymId = await createGym(h, owner, gyms);
  let ledger;
  const operationOf = (kind) =>
    scalar(db, `select id from public.gym_commands where gym_id = '${gymId}' and kind = '${kind}'`);
  await check(
    'payment_recorded: recording a payment is one event with its operation id',
    async () => {
      const who = await addMember(h, gymId, owner, SENTINEL.person);
      ledger = await seedLedger(h, gymId, owner, who);
      oneInGym(owner.id, 'payment_recorded', gymId, operationOf('payment.record'));
    },
  );
  await check('visit_saved: a visit staff record is one event with its operation id', async () => {
    oneInGym(owner.id, 'visit_saved', gymId, operationOf('visit.record'));
  });
  await check(
    'freeze_decided: approving and rejecting a freeze are each one event; asking is none',
    async () => {
      assert.equal(named(owner.id, 'freeze_decided').length, 0);
      const approve = {
        memberId: ledger.memberId,
        freezeId: ledger.freezeId,
        shiftRenewals: false,
      };
      const preview = ok(
        await freezeCmd(h, owner, gymId, 'approve', approve, { preview: true }),
        'preview',
      );
      const approval = randomUUID();
      ok(
        await freezeCmd(
          h,
          owner,
          gymId,
          'approve',
          { ...approve, previewHash: preview.previewHash },
          { id: approval },
        ),
        'freeze approve',
      );
      oneInGym(owner.id, 'freeze_decided', gymId, approval);
      const freezeId = randomUUID();
      ok(
        await freezeCmd(h, owner, gymId, 'request', {
          memberId: ledger.memberId,
          freezeId,
          membershipId: ledger.membershipId,
          startsOn: localDate('Asia/Kolkata', new Date(Date.now() + 10 * 86_400_000)),
          endsOn: localDate('Asia/Kolkata', new Date(Date.now() + 12 * 86_400_000)),
          reason: 'Fixture freeze',
        }),
        'second request',
      );
      const rejection = randomUUID();
      ok(
        await freezeCmd(
          h,
          owner,
          gymId,
          'reject',
          { memberId: ledger.memberId, freezeId, requestRevision: 1, reason: 'Fixture' },
          { id: rejection },
        ),
        'freeze reject',
      );
      assert.deepEqual(
        named(owner.id, 'freeze_decided').map((r) => r.operation_id),
        [approval, rejection],
      );
    },
  );
  await check(
    'gym_import_completed: committing a register import is one event; a preview is none',
    async () => {
      const importer = await member('importer');
      const gym = await createGym(h, importer, gyms);
      const { batchId, out } = await importPreview(
        h,
        importer,
        gym,
        importRows(1, { prefix: 'Sentinel' }),
      );
      const previewed = ok(out, 'import.preview');
      assert.equal(named(importer.id, 'gym_import_completed').length, 0);
      const operationId = randomUUID();
      ok(
        await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: operationId,
              gymId: gym,
              kind: 'import.commit',
              payload: {
                batchId,
                previewHash: previewed.previewHash,
                selectedRows: [2],
                noticeVersion: 'dev',
              },
            },
          },
          importer.token,
        ),
        'import.commit',
      );
      oneInGym(importer.id, 'gym_import_completed', gym, operationId);
      ok(
        await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: randomUUID(),
              gymId: gym,
              kind: 'import.commit',
              payload: {
                batchId,
                previewHash: previewed.previewHash,
                selectedRows: [2],
                noticeVersion: 'dev',
              },
            },
          },
          importer.token,
        ),
        'import.commit again',
      );
      oneInGym(importer.id, 'gym_import_completed', gym, operationId);
    },
  );
  let linked;
  const invite = () =>
    rows(
      db,
      `select c.id as command, l.invite_id from public.gym_commands c, private.gym_link_events l
       where c.gym_id = '${gymId}' and c.kind = 'invite.send' and l.gym_id = c.gym_id and l.kind = 'invite_claimed'`,
    )[0];
  await check('invite_sent: sending a real invite is one event with its operation id', async () => {
    linked = await linkedAdult(h, sql, owner, gymId, notices, SENTINEL.person);
    ids.push(linked.user.id);
    oneInGym(owner.id, 'invite_sent', gymId, invite().command);
  });
  await check('gym_linked: the member claiming the invite is one event of their own', async () => {
    oneInGym(linked.user.id, 'gym_linked', gymId, invite().invite_id);
  });
  await check('visit_saved: a member checking in is one event of their own', async () => {
    const poster = ok(await posterCmd(h, owner, gymId, 'poster.issue'), 'poster.issue').payload;
    const operationId = randomUUID();
    ok(await checkin(h, linked.user, gymId, goodCheckin(poster), operationId), 'check-in');
    oneInGym(linked.user.id, 'visit_saved', gymId, operationId);
  });
  await check('programme_offer_accepted: accepting a gym programme is one event', async () => {
    const template = await saveTemplate(h, owner, gymId);
    const offerId = await sendOffer(h, owner, gymId, linked.memberId, template.templateId);
    ok(await accept(h, linked.user, offerId), 'accept');
    oneInGym(linked.user.id, 'programme_offer_accepted', gymId, offerId);
  });

  // ------------------------------------------------------------ privacy
  await check(
    'the event table has no column a name, meal, weight, picture or health value could go in',
    async () => {
      assert.deepEqual(
        rows(
          db,
          `select column_name || ':' || data_type as c from information_schema.columns
         where table_schema = 'private' and table_name = 'analytics_events' order by column_name`,
        ).map((row) => row.c),
        EVENT_COLUMNS,
      );
      for (const [table, columns] of [
        ['analytics_subjects', ['subject_id:uuid', 'user_id:uuid']],
        ['analytics_gyms', ['gym_id:uuid', 'subject_id:uuid']],
      ])
        assert.deepEqual(
          rows(
            db,
            `select column_name || ':' || data_type as c from information_schema.columns
           where table_schema = 'private' and table_name = '${table}' order by column_name`,
          ).map((row) => row.c),
          columns,
          table,
        );
      // Every stored row is a record of the published closed shape.
      const stored = rows(
        db,
        `select event, version, subject_id as "subjectId", gym_subject_id as "gymSubjectId", operation_id as "operationId",
        occurred_at as "occurredAt" from private.analytics_events`,
      );
      assert.ok(stored.length > 20);
      for (const row of stored) analyticsEventRecordSchema.parse(row);
      // The only text column is the event name, and only a catalog name fits it.
      assert.match(
        execError(
          db,
          `insert into private.analytics_events(event,version,subject_id,operation_id,occurred_at)
         select '${SENTINEL.meal}',1,subject_id,gen_random_uuid(),now() from private.analytics_subjects limit 1`,
        ) ?? '',
        /violates foreign key constraint/,
      );
    },
  );
  await check(
    'nothing a member or a gym typed or measured, and no account or gym id, is in any event',
    async () => {
      const weigher = await member(SENTINEL.person.replaceAll(' ', '-'));
      const meal = quickMeal(localDate(weigher.timezone), SENTINEL.meal, nutrients(512));
      await logMeal(h, weigher, meal);
      await applyOk(
        h,
        weigher,
        operation(weigher, 'body.save', randomUUID(), 0, {
          measuredAt: new Date().toISOString(),
          timezone: weigher.timezone,
          weightKg: SENTINEL.weight,
          bodyFat: null,
          measurements: {},
          notes: SENTINEL.note,
        }),
      );
      const stored = JSON.stringify(
        rows(
          db,
          `select to_jsonb(e) as e, to_jsonb(s) - 'user_id' as s, to_jsonb(g) - 'gym_id' as g
         from private.analytics_events e join private.analytics_subjects s using (subject_id)
         left join private.analytics_gyms g on g.subject_id = e.gym_subject_id`,
        ),
      );
      assert.ok(stored.length > 1000, 'the sweep has events to read');
      const phones = rows(
        db,
        `select phone from public.gym_members where gym_id = '${gymId}' and phone <> ''`,
      );
      const personal = [
        ...Object.values(SENTINEL).map(String),
        'Sentinel',
        'example.test',
        ...phones.map((row) => row.phone),
        ...ids,
        ...gyms,
      ];
      for (const value of personal)
        assert.equal(stored.includes(value), false, `an event holds ${value}`);
    },
  );
  await check(
    'no member, staff or anonymous caller can read events or use the server emitter',
    async () => {
      for (const role of ['anon', 'authenticated', 'service_role'])
        for (const table of [
          'analytics_events',
          'analytics_subjects',
          'analytics_gyms',
          'analytics_catalog',
        ])
          assert.equal(
            scalar(
              db,
              `select has_table_privilege('${role}','private.${table}','select,insert,update,delete')`,
            ),
            false,
            `${role} on ${table}`,
          );
      for (const role of ['anon', 'authenticated', 'service_role'])
        assert.equal(
          scalar(
            db,
            `select has_function_privilege('${role}','private.analytics_emit(text,uuid,uuid,timestamptz,uuid)','execute')`,
          ),
          false,
          `${role} emitter`,
        );
      const anon = await h.call('/rest/v1/rpc/analytics_record_v1', {
        method: 'POST',
        body: { p_event: 'paywall_opened', p_operation_id: randomUUID(), p_user: randomUUID() },
      });
      assert.equal(anon.ok, false);
      assert.ok([401, 403, 404].includes(anon.status), String(anon.status));
      for (const signature of [
        'private.analytics_try(text,uuid,uuid,timestamptz,uuid)',
        'private.analytics_attach_ai()',
      ])
        for (const role of ['anon', 'authenticated', 'service_role'])
          assert.equal(
            scalar(db, `select has_function_privilege('${role}','${signature}','execute')`),
            false,
            `${role} ${signature}`,
          );
      const who = await member('leaving');
      const noOperation = await h.rpc(
        'analytics_record_v1',
        { p_event: 'paywall_opened', p_operation_id: null, p_user: who.id },
        who.token,
      );
      assert.equal(noOperation.data.code, '22023');
      exec(db, `update public.profiles set status = 'deletion_pending' where id = '${who.id}'`);
      const out = await send(who, 'paywall_opened');
      assert.equal(out.ok, false, 'an account being deleted cannot send');
      assert.equal(out.data.code, '42501');
      const agent = await member('support');
      exec(db, `update private.actors set kind = 'support' where id = '${agent.id}'`);
      assert.equal(
        scalar(
          db,
          `select private.analytics_emit('paywall_opened','${agent.id}',gen_random_uuid())`,
        ),
        false,
        'only a member actor is measured',
      );
      exec(db, `update private.actors set kind = 'member' where id = '${agent.id}'`);
    },
  );
  await check('a broken event sink never loses the set, the meal or the sign-up', async () => {
    const who = await member('broken');
    const start = startOp(who);
    await applyOk(h, who, start.op);
    exec(
      db,
      'alter table private.analytics_events add constraint analytics_broken check (false) not valid',
    );
    try {
      const op = setOp(who, start.id, start.instanceId, 1);
      await applyOk(h, who, op);
      assert.equal(
        scalar(db, `select count(*) from public.performed_sets where mutation_id = '${op.id}'`),
        1,
      );
      assert.equal(named(who.id, 'set_committed').length, 0);
      const meal = quickMeal(localDate(who.timezone), 'Toast', nutrients(100));
      await logMeal(h, who, meal);
      await signUpRaw();
      // The recorder itself, without a trigger's own handler around it.
      sql(`select private.analytics_try('paywall_opened', '${who.id}', gen_random_uuid())`);
    } finally {
      exec(db, 'alter table private.analytics_events drop constraint analytics_broken');
    }
  });
  await check('a refused command records nothing', async () => {
    const who = await member('refused');
    const stray = setOp(who, randomUUID(), randomUUID(), 1);
    const out = await h.rpc('apply_operation_v1', { p_operation: stray }, who.token);
    assert.equal(out.ok, false);
    assert.equal(named(who.id, 'set_committed').length, 0);
  });

  // ------------------------------------------------------------ erasure
  await check(
    'erasure removes the pseudonym and its events, and nothing recreates them',
    async () => {
      const who = await member('erased');
      const start = startOp(who);
      await applyOk(h, who, start.op);
      const [{ subject_id: subject }] = eventsOf(who.id);
      assert.deepEqual(rows(db, `select relation, why from private.personal_entity_gaps()`), []);
      exec(db, `update public.profiles set status = 'deletion_pending' where id = '${who.id}'`);
      const emit = () =>
        scalar(db, `select private.analytics_emit('paywall_opened','${who.id}',gen_random_uuid())`);
      assert.equal(emit(), false, 'an account being deleted records nothing');
      exec(db, `update private.actors set erased_at = now() where id = '${who.id}'`);
      exec(db, `select private.erasure_purge_rows('${who.id}')`);
      assert.equal(
        scalar(db, `select count(*) from private.analytics_subjects where user_id = '${who.id}'`),
        0,
      );
      assert.equal(
        scalar(db, `select count(*) from private.analytics_events where subject_id = '${subject}'`),
        0,
      );
      assert.equal(emit(), false, 'an erased account records nothing');
      assert.equal(
        scalar(db, `select count(*) from private.analytics_subjects where user_id = '${who.id}'`),
        0,
      );
    },
  );

  // ------------------------------------------------------------ the launch funnel
  await check(
    'the checked-in query reads the launch funnel from a test sink, with exact numbers',
    async () => {
      const query = readFileSync(FUNNEL_SQL, 'utf8');
      const table = (sink) =>
        sql(
          `begin; set local timezone = 'Asia/Kolkata'; delete from private.analytics_subjects; ${sink}\n${query}\nrollback;`,
        )
          .split('\n')
          .filter((line) => line.includes('|'));
      // Six synthetic sign-ups in an otherwise empty sink, all rolled back. Groups deliberately do not nest, so each rule of
      // the query changes a number if it is dropped.
      const people = Array.from({ length: 6 }, () => randomUUID());
      const reach = (event, who, at = '2026-01-06T10:00:00Z') =>
        who
          .map(
            (i) =>
              `perform private.analytics_emit('${event}','${people[i]}',gen_random_uuid(),'${at}');`,
          )
          .join('');
      const sink = `
      insert into auth.users(id, aud, role) select unnest(array['${people.join("','")}']::uuid[]), 'authenticated', 'authenticated';
      do $$ begin
        ${reach('signup_completed', [0, 1, 2, 3])}
        ${reach('onboarding_completed', [0, 1, 2, 4])}
        ${reach('onboarding_completed', [5], '2026-01-20T10:00:00Z')}
        ${reach('workout_started', [0, 1, 2, 3])}
        ${reach('set_committed', [0, 1, 2])}
        ${reach('workout_finished', [0, 1])}
        ${reach('workout_finished', [5])}
        ${reach('workout_finished', [3])}
        ${reach('meal_confirmed', [2], '2026-01-11T23:59:00Z')}
        ${reach('meal_confirmed', [4], '2026-01-12T00:01:00Z')}
        ${reach('workout_finished', [0], '2026-01-20T10:00:00Z')}
        ${reach('analysis_started', [0, 1])}
        ${reach('analysis_ready', [0, 1, 2])}
        ${reach('analysis_confirmed', [0, 3])}
        ${reach('analysis_failed', [1, 4])}
        ${reach('history_previous_opened', [0, 2])}
        ${reach('paywall_opened', [3, 4])}
        ${reach('purchase_verified', [4, 0])}
      end $$;`;
      assert.deepEqual(table(sink), [
        'activation|1|signup_started||6|6|100.0',
        'activation|2|signup_completed||4|6|66.7',
        'activation|3|onboarding_completed||3|4|75.0',
        'activation|4|workout_started||3|3|100.0',
        'activation|5|set_committed||3|3|100.0',
        'activation|6|workout_finished||2|3|66.7',
        'weekly_logging|1|logged_a_workout_or_meal|2026-01-05|3|4|75.0',
        'weekly_logging|1|logged_a_workout_or_meal|2026-01-12|1|4|25.0',
        'weekly_logging|1|logged_a_workout_or_meal|2026-01-19|1|5|20.0',
        'ai_confirmation|1|analysis_started||2|2|100.0',
        'ai_confirmation|2|analysis_ready||2|2|100.0',
        'ai_confirmation|3|analysis_confirmed||1|3|33.3',
        'ai_confirmation|4|analysis_failed||1|2|50.0',
        'history_retrieval|1|history_previous_opened||1|4|25.0',
        'conversion|1|paywall_opened||1|5|20.0',
        'conversion|2|purchase_verified||1|2|50.0',
      ]);
      // An empty sink: nobody, and no percentage rather than 0%.
      const empty = table('');
      assert.ok(empty.length >= 10);
      for (const line of empty) assert.match(line, /\|0\|0\|$/, line);
    },
  );

  await flowChecks({ h, check, gyms, db, sql, member, named, signups });

  for (const id of signups)
    assert.equal(
      (await h.call(`/auth/v1/admin/users/${id}`, { method: 'DELETE', admin: true })).ok,
      true,
      'sign-up removed',
    );
  assert.deepEqual(await purgeGyms(h, gyms.splice(0), options), [], 'gym fixtures removed');
  if (jobs.length)
    exec(
      db,
      `delete from private.jobs where id in ('${jobs.join("','")}') or kind = 'account.export_probe'`,
    );
}

function okData(result) {
  assert.equal(result.ok, true, `${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}

export const main = (options) => runPlanSuite('analytics', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
