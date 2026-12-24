import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runAccountJobs, unavailableRegister } from './account-worker.mjs';
import { aiJobs } from './ai-jobs-harness.mjs';
import { templateBody } from './g21-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import { nutrients } from './food-harness.mjs';
import { sendInvite } from './g18-fixtures.mjs';
import { today } from './gym-fixtures.mjs';
import { addDays } from './plans-harness.mjs';

// The rows the denial cases act on and the ledger fixture does not make: a second of whatever one case ends, so that each
// positive control still has something to act on, and the objects that only a worker builds (a finished photo, a ready
// analysis, an export file).

export async function prepare(context) {
  const { h, w, ids: accounts } = context;
  const { users, ids, sql, rpc } = w;
  const { M, oA } = users;
  const gym = ids.gym;
  const command = (user, route, kind, payload) =>
    rpc(user, route, { p_command: { id: randomUUID(), gymId: gym, kind, payload } });

  // ---- the member -------------------------------------------------------------------------------------------------
  const ai = aiJobs({ ...context, ids: accounts });
  // X is entitled and has given AI permission too, so it is ownership that refuses X and not the paywall.
  await ai.grantPro(users.X);
  await rpc(users.X, 'ai_consent_set_v1', { p_decision: 'accepted' });
  await ai.cap(1_000_000_000_000);
  const photo = await ai.photo(M);
  Object.assign(ids, { photoAsset: photo.assetId, photoPath: photo.objectPath });
  ids.uploadOperation = randomUUID();
  const reserved = await rpc(M, 'upload_intent_v1', {
    p_operation_id: ids.uploadOperation,
    p_bytes: 1000,
    p_content_type: 'image/jpeg',
    p_purpose: 'progress_photo',
    p_variant: 'original',
  });
  ids.uploadAsset = reserved.assetId;
  const analysis = async (text = '2 eggs and 1 roti') => {
    const id = randomUUID();
    await rpc(M, 'ai_submit_v1', {
      p_request: {
        id,
        operationId: randomUUID(),
        kind: 'text',
        text: `${w.marker} ${text}`,
        date: w.date,
        category: 'lunch',
        timezone: 'Asia/Kolkata',
      },
    });
    return id;
  };
  // At most two analyses may wait at once, so the worker runs after each one (the world's own analysis first).
  const work = async () => {
    for (let i = 0; i < 3; i += 1) await ai.work();
  };
  await work();
  ids.ready = await analysis();
  await work();
  ids.dismissable = await analysis();
  await work();
  const ready = await rpc(M, 'ai_analysis_v1', { p_id: ids.ready });
  assert.equal(ready.status, 'ready', `the analysis is ${ready.status}`);
  ids.readyItems = ready.candidates.map((c) =>
    ai.confirmRow(c, { quantity: c.quantity ?? 1, unit: c.unit ?? 'g', nutrients: nutrients(100) }),
  );
  ids.failed = await analysis();
  sql(`update private.ai_analyses set status='failed' where id='${ids.failed}'`);
  ids.submitted = randomUUID();
  // Left waiting, so that M's AI status differs from another account's.
  await analysis('a waiting meal');

  // A deployed worker woken meanwhile may build it first, so the export is read by its job, not from this pass.
  await runAccountJobs((path, options) => h.call(path, options), {
    register: unavailableRegister,
    kinds: ['account.export'],
    worker: 'qa12-denials',
  });
  ids.export = sql(`select id from private.account_exports where job_id = '${ids.exportJob}'`);
  assert.ok(ids.export, 'the export was not built');
  const built = await rpc(M, 'account_export_get_v1', { p_export: ids.export });
  ids.exportFile = built.files?.[0];
  assert.ok(ids.exportFile, `the export has no file: ${built.status}`);

  const occurrence = sql(
    `select id||' '||revision||' '||local_date from public.schedule_occurrences where owner_id='${M.id}' and status='pending' and local_date>'${w.date}' order by local_date limit 1`,
  ).split(' ');
  ids.moved = { id: occurrence[0], revision: Number(occurrence[1]), to: addDays(w.date, 20) };

  const history = (exerciseRef) => ({
    source: 'strong',
    exercises: [exerciseRef],
    workouts: [],
    meals: [],
  });
  ids.history = history({
    ref: 'Imported bench',
    exerciseId: null,
    create: { type: 'resistance', loadBasis: 'total', primaryMuscles: ['chest'] },
  });
  ids.history.workouts = [
    {
      key: 'qa12',
      name: 'Imported',
      startedAt: new Date(Math.floor(Date.now() / 1000) * 1000 - 5 * 86_400_000).toISOString(),
      endedAt: new Date(
        Math.floor(Date.now() / 1000) * 1000 - 5 * 86_400_000 + 3_600_000,
      ).toISOString(),
      timezone: 'Asia/Kolkata',
      notes: '',
      replaceRevision: null,
      exercises: [
        {
          ref: 'Imported bench',
          sets: [
            {
              reps: 8,
              loadKg: 60,
              durationSeconds: null,
              distanceMetres: null,
              rpe: null,
              type: 'working',
              notes: '',
            },
          ],
        },
      ],
    },
  ];
  ids.stolenHistory = {
    ...ids.history,
    exercises: [{ ref: 'Imported bench', exerciseId: ids.customExercise, create: null }],
  };
  const before = sql(`select string_agg(id::text, ',') from auth.sessions where user_id='${M.id}'`);
  await h.token(M);
  ids.secondSession = sql(
    `select id from auth.sessions where user_id='${M.id}' and id::text <> all(string_to_array('${before}', ',')) limit 1`,
  );
  ids.deletionOperation = randomUUID();

  // ---- the gym -----------------------------------------------------------------------------------------------------
  ids.gymRevision = Number(sql(`select revision from public.gyms where id='${gym}'`));
  ids.request = sql(`select id from public.gym_requests where gym_id='${gym}' limit 1`);
  ids.freezeRevision = Number(
    sql(`select revision from public.gym_freezes where id='${ids.freezeId}'`),
  );
  const spare = templateBody({ name: `${w.gymMarker} spare` });
  await command(oA, 'gym_programme_command_v1', 'template.save', spare);
  ids.spareTemplate = spare.templateId;
  const offered = templateBody({ name: `${w.gymMarker} offered` });
  await command(oA, 'gym_programme_command_v1', 'template.save', offered);
  ids.spareOffer = randomUUID();
  await command(oA, 'gym_programme_command_v1', 'offer.send', {
    offerId: ids.spareOffer,
    memberId: ids.member,
    templateId: offered.templateId,
    version: 1,
  });
  ids.spareChallenge = randomUUID();
  await command(oA, 'gym_challenge_command_v1', 'challenge.create', {
    challengeId: ids.spareChallenge,
  });
  const code = await command(M, 'gym_challenge_member_v1', 'referral.code', {});
  ids.referralCode = code.code;
  ids.alert = randomUUID();
  sql(
    `insert into private.gym_alerts(id,gym_id,member_id,rule,rule_version,period_start,period_end,confidence,confidence_reasons,status)
     values('${ids.alert}','${gym}','${ids.member}','absence',1,'${today(-14)}','${today(-1)}','high','{}','open')`,
  );
  // A fourth register row, so one invitation is still open for staff to withdraw (a second send to a row waits a day).
  const spareMember = randomUUID();
  const phone = nextPhone();
  await rpc(oA, 'gym_command_v1', {
    p_command: {
      id: randomUUID(),
      gymId: gym,
      ownerId: oA.id,
      kind: 'member.save',
      payload: {
        memberId: spareMember,
        name: `${w.gymMarker} spare`,
        phone,
        ageStatus: 'adult',
        joinedOn: today(-30),
        noticeVersion: 'dev',
      },
    },
  });
  ids.spareInvite = (await sendInvite(h, sql, oA, gym, spareMember)).inviteId;
  const exported = await rpc(oA, 'gym_export_get_v1', { p_gym: gym, p_export: ids.gymExport });
  ids.gymExportFile = exported.files?.[0]?.name ?? exported.files?.[0] ?? 'gyms.csv';
}
