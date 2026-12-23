import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { database, execError, rows, scalar, exec } from './account-harness.mjs';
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
    assert.ok(Date.parse(row.occurred_at) <= Date.parse(row.recorded_at), `${event} is not in the future`);
    return row;
  };
  const gymPseudonym = (gymId) =>
    scalar(db, `select subject_id from private.analytics_gyms where gym_id = '${gymId}'`);
  const oneInGym = (userId, event, gymId, operationId) => {
    const row = one(userId, event, operationId);
    assert.equal(row.gym_subject_id, gymPseudonym(gymId), `${event} gym pseudonym`);
    assert.notEqual(row.gym_subject_id, gymId, `${event} must not carry the gym id`);
    return row;
  };

  // ------------------------------------------------------------ signup
  let signup;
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
    return { id, address, password };
  };
  await check('signup_started: a sign-up request is one event, before the address is confirmed', async () => {
    signup = await signUpRaw();
    one(signup.id, 'signup_started');
    assert.equal(named(signup.id, 'signup_completed').length, 0);
  });
  await check('signup_completed: confirming the address is one event; a later change adds none', async () => {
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
  });
  await check('onboarding_completed: finishing onboarding is one event, replayed or not', async () => {
    const who = await member('onboard');
    const first = one(who.id, 'onboarding_completed');
    exec(db, `update public.profiles set onboarding_complete = true where id = '${who.id}'`);
    assert.deepEqual(named(who.id, 'onboarding_completed').map((r) => r.operation_id), [first.operation_id]);
  });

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
  await check('set_committed: a set is one event with its operation id; a replay adds none', async () => {
    set = setOp(lifter, workout.id, workout.instanceId, 1, {
      loadKg: SENTINEL.load,
      notes: SENTINEL.note,
      performedAt: new Date(Date.now() - 1_800_000).toISOString(),
    });
    await applyOk(h, lifter, set);
    await applyOk(h, lifter, set);
    const row = one(lifter.id, 'set_committed', set.id);
    assert.equal(Date.parse(row.occurred_at), Date.parse(set.payload.set.performedAt));
  });
  await check('workout_finished: finishing is one event; a discarded workout finishes nothing', async () => {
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
  });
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
    const meal = quickMeal(localDate(eater.timezone), SENTINEL.meal, nutrients(512));
    const op = operation(eater, 'meal.log', meal.id, 0, { meal });
    await applyOk(h, eater, op);
    one(eater.id, 'meal_confirmed', op.id);
    await logMeal(h, eater, { ...meal, category: 'dinner' }, 1);
    assert.equal(named(eater.id, 'meal_confirmed').length, 1, 'an edit is not a new confirmation');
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
    exec(db, `update private.jobs set status = '${status}', updated_at = now() where id = '${job.id}'`);
  let analyst;
  await check('analysis_started: queueing an analysis is one event with its operation id', async () => {
    analyst = await member('analyst');
    const job = queueAnalysis(analyst.id);
    one(analyst.id, 'analysis_started', job.operationId);
    exec(
      db,
      `insert into private.jobs(kind,scope,user_id,operation_id) values('account.export_probe','user','${analyst.id}','${randomUUID()}')`,
    );
    assert.equal(named(analyst.id, 'analysis_started').length, 1, 'another job kind is not an analysis');
  });
  await check('analysis_ready: a finished analysis is one event; a cancelled one is none', async () => {
    const [job] = jobs;
    endJob({ id: job }, 'succeeded');
    endJob({ id: job }, 'succeeded');
    one(analyst.id, 'analysis_ready', scalar(db, `select operation_id from private.jobs where id = '${job}'`));
    endJob(queueAnalysis(analyst.id), 'cancelled');
    assert.equal(named(analyst.id, 'analysis_ready').length, 1);
    assert.equal(named(analyst.id, 'analysis_failed').length, 0);
  });
  await check('analysis_failed: a failed analysis is one event with its operation id', async () => {
    const job = queueAnalysis(analyst.id);
    endJob(job, 'failed');
    one(analyst.id, 'analysis_failed', job.operationId);
  });
  await check('analysis_confirmed: confirming proposals is one event and one meal_confirmed per operation', async () => {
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
  });
  await check('analytics_attach_ai attaches the trigger once the confirmations table exists', async () => {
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
  });

  // ------------------------------------------------------------ client events
  const send = (who, event, operationId = randomUUID(), userId = who.id) =>
    h.rpc('analytics_record_v1', { p_event: event, p_operation_id: operationId, p_user: userId }, who.token);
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
  await check('purchase_verified: the server-only emitter records it (the entitlement goal calls it)', async () => {
    const who = await member('buyer');
    const operationId = randomUUID();
    assert.equal(
      scalar(db, `select private.analytics_emit('purchase_verified','${who.id}','${operationId}')`),
      true,
    );
    one(who.id, 'purchase_verified', operationId);
  });
  await check('a send for another account, a server event and an unknown name record nothing', async () => {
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
    assert.equal(eventsOf(a.id).filter((r) => r.event !== 'onboarding_completed' && !r.event.startsWith('signup')).length, 0);
  });
  await check('a phone is limited to 200 events a day', async () => {
    const who = await member('flood');
    exec(
      db,
      `select private.analytics_emit('history_previous_opened','${who.id}',gen_random_uuid()) from generate_series(1,200)`,
    );
    assert.equal(okData(await send(who, 'paywall_opened')), false);
    assert.equal(named(who.id, 'paywall_opened').length, 0);
  });

  // ------------------------------------------------------------ gym
  const notices = await noticeVersions(h);
  const owner = await member('owner');
  const gymId = await createGym(h, owner, gyms);
  await check('payment_recorded, visit_saved and freeze_decided come from the gym commands', async () => {
    const who = await addMember(h, gymId, owner, SENTINEL.person);
    const ledger = await seedLedger(h, gymId, owner, who);
    const operationOf = (kind) =>
      scalar(db, `select id from public.gym_commands where gym_id = '${gymId}' and kind = '${kind}'`);
    oneInGym(owner.id, 'payment_recorded', gymId, operationOf('payment.record'));
    oneInGym(owner.id, 'visit_saved', gymId, operationOf('visit.record'));
    const decision = randomUUID();
    ok(
      await freezeCmd(h, owner, gymId, 'reject', { memberId: who, freezeId: ledger.freezeId, requestRevision: 1, reason: 'Fixture' }, { id: decision }),
      'freeze reject',
    );
    oneInGym(owner.id, 'freeze_decided', gymId, decision);
  });
  await check('gym_import_completed: committing a register import is one event; a preview is none', async () => {
    const importer = await member('importer');
    const gym = await createGym(h, importer, gyms);
    const { batchId, out } = await importPreview(h, importer, gym, importRows(1, { prefix: 'Sentinel' }));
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
            payload: { batchId, previewHash: previewed.previewHash, selectedRows: [2], noticeVersion: 'dev' },
          },
        },
        importer.token,
      ),
      'import.commit',
    );
    oneInGym(importer.id, 'gym_import_completed', gym, operationId);
  });
  let linked;
  await check('invite_sent and gym_linked: a real invite, claimed by the member', async () => {
    linked = await linkedAdult(h, sql, owner, gymId, notices, SENTINEL.person);
    ids.push(linked.user.id);
    const invite = rows(
      db,
      `select c.id as command, l.invite_id from public.gym_commands c, private.gym_link_events l
       where c.gym_id = '${gymId}' and c.kind = 'invite.send' and l.gym_id = c.gym_id and l.kind = 'invite_claimed'`,
    )[0];
    oneInGym(owner.id, 'invite_sent', gymId, invite.command);
    oneInGym(linked.user.id, 'gym_linked', gymId, invite.invite_id);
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
  await check('the event table has no column a name, meal, weight, picture or health value could go in', async () => {
    assert.deepEqual(
      rows(
        db,
        `select column_name || ':' || data_type as c from information_schema.columns
         where table_schema = 'private' and table_name = 'analytics_events' order by column_name`,
      ).map((row) => row.c),
      EVENT_COLUMNS,
    );
    // The only text column is the event name, and only a catalog name fits it.
    assert.match(
      execError(
        db,
        `insert into private.analytics_events(event,version,subject_id,operation_id,occurred_at)
         select '${SENTINEL.meal}',1,subject_id,gen_random_uuid(),now() from private.analytics_subjects limit 1`,
      ) ?? '',
      /violates foreign key constraint/,
    );
  });
  await check('nothing a member or a gym typed or measured, and no account or gym id, is in any event', async () => {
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
    const phones = rows(db, `select phone from public.gym_members where gym_id = '${gymId}' and phone <> ''`);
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
  });
  await check('no member, staff or anonymous caller can read events or use the server emitter', async () => {
    for (const role of ['anon', 'authenticated', 'service_role'])
      for (const table of ['analytics_events', 'analytics_subjects', 'analytics_gyms', 'analytics_catalog'])
        assert.equal(
          scalar(db, `select has_table_privilege('${role}','private.${table}','select,insert,update,delete')`),
          false,
          `${role} on ${table}`,
        );
    for (const role of ['anon', 'authenticated', 'service_role'])
      assert.equal(
        scalar(db, `select has_function_privilege('${role}','private.analytics_emit(text,uuid,uuid,timestamptz,uuid)','execute')`),
        false,
        `${role} emitter`,
      );
    const anon = await h.call('/rest/v1/rpc/analytics_record_v1', {
      method: 'POST',
      body: { p_event: 'paywall_opened', p_operation_id: randomUUID(), p_user: randomUUID() },
    });
    assert.equal(anon.ok, false);
    assert.ok([401, 403, 404].includes(anon.status), String(anon.status));
  });
  await check('a broken event sink never loses the set, the meal or the sign-up', async () => {
    const who = await member('broken');
    const start = startOp(who);
    await applyOk(h, who, start.op);
    exec(db, 'alter table private.analytics_events add constraint analytics_broken check (false) not valid');
    try {
      const op = setOp(who, start.id, start.instanceId, 1);
      await applyOk(h, who, op);
      assert.equal(scalar(db, `select count(*) from public.performed_sets where mutation_id = '${op.id}'`), 1);
      assert.equal(named(who.id, 'set_committed').length, 0);
      const meal = quickMeal(localDate(who.timezone), 'Toast', nutrients(100));
      await logMeal(h, who, meal);
      await signUpRaw();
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
  await check('erasure removes the pseudonym and its events, and nothing recreates them', async () => {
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
    assert.equal(scalar(db, `select count(*) from private.analytics_subjects where user_id = '${who.id}'`), 0);
    assert.equal(scalar(db, `select count(*) from private.analytics_events where subject_id = '${subject}'`), 0);
    assert.equal(emit(), false, 'an erased account records nothing');
    assert.equal(scalar(db, `select count(*) from private.analytics_subjects where user_id = '${who.id}'`), 0);
  });

  // ------------------------------------------------------------ the launch funnel
  await check('the checked-in query reads the launch funnel from a test sink, with exact numbers', async () => {
    const query = readFileSync(FUNNEL_SQL, 'utf8');
    // Five synthetic sign-ups in an otherwise empty sink, all rolled back: 5 start, 4 confirm, 3 onboard, 3 start a
    // workout, 2 finish one; 2 analyse, 1 confirms; 1 reopens history; nobody sees a paywall.
    const people = Array.from({ length: 5 }, () => randomUUID());
    const emit = (event, who, at = '2026-01-06T10:00:00Z') =>
      `perform private.analytics_emit('${event}','${people[who]}',gen_random_uuid(),'${at}');`;
    const reach = (event, count, at) =>
      Array.from({ length: count }, (_, i) => emit(event, i, at)).join('');
    const sink = `
      begin;
      delete from private.analytics_subjects;
      insert into auth.users(id, aud, role) select unnest(array['${people.join("','")}']::uuid[]), 'authenticated', 'authenticated';
      do $$ begin
        ${reach('signup_completed', 4)}
        ${reach('onboarding_completed', 3)}
        ${reach('workout_started', 3)}
        ${reach('set_committed', 3)}
        ${reach('workout_finished', 2)}
        ${reach('workout_finished', 1, '2026-01-13T10:00:00Z')}
        ${reach('meal_confirmed', 2, '2026-01-13T11:00:00Z')}
        ${reach('analysis_started', 2)}
        ${reach('analysis_ready', 2)}
        ${reach('analysis_confirmed', 1)}
        ${reach('history_previous_opened', 1)}
      end $$;`;
    const out = sql(`${sink}\n${query}\nrollback;`);
    const table = out.split('\n').filter((line) => line.includes('|'));
    assert.deepEqual(table, [
      'activation|1|signup_started||5|5|100.0',
      'activation|2|signup_completed||4|5|80.0',
      'activation|3|onboarding_completed||3|4|75.0',
      'activation|4|workout_started||3|3|100.0',
      'activation|5|set_committed||3|3|100.0',
      'activation|6|workout_finished||2|3|66.7',
      'weekly_logging|1|logged_a_workout_or_meal|2026-01-05|2|3|66.7',
      'weekly_logging|1|logged_a_workout_or_meal|2026-01-12|2|3|66.7',
      'ai_confirmation|1|analysis_started||2|2|100.0',
      'ai_confirmation|2|analysis_ready||2|2|100.0',
      'ai_confirmation|3|analysis_confirmed||1|2|50.0',
      'ai_confirmation|4|analysis_failed||0|2|0.0',
      'history_retrieval|1|history_previous_opened||1|2|50.0',
      'conversion|1|paywall_opened||0|3|0.0',
      'conversion|2|purchase_verified||0|0|',
    ]);
  });

  assert.deepEqual(await purgeGyms(h, gyms.splice(0), options), [], 'gym fixtures removed');
  if (jobs.length) exec(db, `delete from private.jobs where id in ('${jobs.join("','")}') or kind = 'account.export_probe'`);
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
