import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { mealDraft, nutrients, saveFood } from './food-harness.mjs';
import { exercise, setOp, startOp } from './logging-harness.mjs';
import { buildProgramme, exerciseDraft, localDate, operation } from './plans-harness.mjs';
import {
  activeAccount,
  addMember,
  createGym,
  grantRole,
  linkMember,
  noticeVersions,
  seedLedger,
  today,
} from './gym-fixtures.mjs';
import { importRows, nextPhone } from './g17-fixtures.mjs';
import { adminPhoneAccount, sendInvite, sqlOn } from './g18-fixtures.mjs';
import { jpegBytes } from './ai-jobs-harness.mjs';

// The fixture of verify-denials.mjs (QA-12): one member (M) with a row in every kind of personal data, one gym (A) with staff,
// a linked member and a row in every gym table, a second gym with its own owner (oB), and an outsider (X). Everything is
// synthetic. Every name M or gym A wrote carries a marker, so a response that leaks one is seen whatever its shape.

export const ZONE = 'Asia/Kolkata';

const must = (result, what) => {
  assert.equal(result.ok, true, `${what}: ${brief(result)} ${result.data?.message ?? ''}`);
  return result.data;
};

export async function buildWorld({ h, options, gyms }) {
  const sql = sqlOn(options);
  const notices = await noticeVersions(h);
  const rpc = async (user, name, body) => must(await h.rpc(name, body, user.token), name);
  const apply = async (user, op) =>
    must(await h.rpc('apply_operation_v1', { p_operation: op }, user.token), op.kind);

  const marker = `qa12mark${randomUUID().slice(0, 8)}`;
  const gymMarker = `qa12gym${randomUUID().slice(0, 8)}`;
  const account = async (label, extra = {}) => {
    const user = await activeAccount(h, label, notices);
    return { ...user, timezone: ZONE, ...extra };
  };
  const users = {
    M: await account('qa12-member'),
    X: await account('qa12-outsider'),
    oA: await account('qa12-owner-a'),
    dA: await account('qa12-desk-a'),
    oB: await account('qa12-owner-b'),
    J: await account('qa12-joiner'),
  };
  const m = users.M;
  sql(`update public.profiles set display_name='${marker} Member' where id='${m.id}'`);
  const date = localDate(ZONE);
  const w = { h, sql, rpc, apply, account, notices, users, marker, gymMarker, date, ids: {} };
  const ids = w.ids;

  // ---- M's personal data -------------------------------------------------------------------------------------------
  ids.customExercise = randomUUID();
  await apply(
    m,
    operation(m, 'exercise.save', ids.customExercise, 0, {
      exercise: exerciseDraft(ids.customExercise, { name: `${marker} press` }),
    }),
  );
  const plan = await buildProgramme(h, m, {
    name: `${marker} plan`,
    day: { name: `${marker} day`, weekdays: [0, 1, 2, 3, 4, 5, 6] },
  });
  Object.assign(ids, { programme: plan.programmeId, day: plan.dayId, revision: plan.revision });
  await rpc(m, 'schedule_programme_v1', {
    p_id: plan.programmeId,
    p_version: plan.revision,
    p_effective: date,
    p_timezone: ZONE,
  });
  ids.occurrence = sql(
    `select id from public.schedule_occurrences where owner_id='${m.id}' order by local_date desc limit 1`,
  );

  const start = startOp(m, new Date(Date.now() - 3_600_000));
  start.op.payload.session.name = `${marker} workout`;
  start.op.payload.session.instances[0].exercise = { ...exercise, name: `${marker} bench` };
  let out = await apply(m, start.op);
  out = await apply(m, setOp(m, start.id, start.instanceId, out.revision, { notes: marker }));
  ids.session = start.id;
  ids.sessionRevision = out.revision;
  await apply(
    m,
    operation(m, 'session.finish', start.id, out.revision, {
      status: 'completed',
      endedAt: new Date().toISOString(),
      notes: '',
    }),
  );
  // A second workout left open: previous_session_v1 excludes it, and apply_operation_v1's denial edits it.
  ids.sessionStart = start.op.payload.session.startedAt;

  ids.food = await saveFood(h, m, { name: `${marker} dal`, aliases: [`${marker} daal`] });
  ids.recipe = randomUUID();
  await apply(
    m,
    operation(m, 'recipe.save', ids.recipe, 0, {
      recipe: {
        id: ids.recipe,
        name: `${marker} bowl`,
        yieldServings: 2,
        cookedYield: { quantity: 400, unit: 'g' },
        ingredients: [
          {
            id: randomUUID(),
            foodId: ids.food,
            foodVersion: null,
            amount: { kind: 'reference', quantity: 100, unit: 'g' },
          },
        ],
        notes: '',
      },
    }),
  );
  const meal = mealDraft(date, {
    source: 'quick',
    label: `${marker} lunch`,
    nutrients: nutrients(450, 20, 50, 10, 5),
  });
  await apply(m, operation(m, 'meal.log', meal.id, 0, { meal }));
  ids.meal = meal.id;
  await apply(
    m,
    operation(m, 'favourite.set', ids.food, 0, {
      subject: 'food',
      favourite: true,
    }),
  );
  ids.target = randomUUID();
  await apply(
    m,
    operation(m, 'target.save', ids.target, 0, {
      target: {
        id: ids.target,
        effectiveDate: date,
        kcal: 2345,
        protein: 111,
        carbs: null,
        fat: null,
        fibre: null,
        method: 'manual',
      },
      replace: false,
      confirmBackdate: false,
    }),
  );
  ids.body = randomUUID();
  await apply(
    m,
    operation(m, 'body.save', ids.body, 0, {
      measuredAt: new Date(Date.now() - 86_400_000).toISOString(),
      timezone: ZONE,
      weightKg: 77.7,
      bodyFat: null,
      measurements: {},
      notes: `${marker} weight`,
    }),
  );
  ids.goal = randomUUID();
  const goalPayload = {
    name: `${marker} goal`,
    type: 'loss',
    metric: 'weight',
    exerciseId: null,
    exerciseVersion: null,
    loadBasis: null,
    fixedLoadKg: null,
    baseline: 80,
    baselineSetId: null,
    baselineCutoff: new Date().toISOString(),
    startDate: date,
    deadline: null,
    target: 75,
    rangeMin: null,
    rangeMax: null,
    status: 'active',
    notes: '',
  };
  await apply(m, operation(m, 'goal.save', ids.goal, 0, goalPayload));
  // An edit of each, so their revision tables hold a row.
  await apply(m, operation(m, 'goal.save', ids.goal, 1, { ...goalPayload, notes: marker }));
  await apply(
    m,
    operation(m, 'body.save', ids.body, 1, {
      measuredAt: new Date(Date.now() - 86_400_000).toISOString(),
      timezone: ZONE,
      weightKg: 77.6,
      bodyFat: null,
      measurements: {},
      notes: `${marker} weight`,
    }),
  );

  const reserved = await rpc(m, 'upload_intent_v1', {
    p_operation_id: randomUUID(),
    p_bytes: jpegBytes().length,
    p_content_type: 'image/jpeg',
    p_purpose: 'progress_photo',
    p_variant: 'original',
  });
  ids.asset = reserved.assetId;
  ids.objectPath = reserved.objectPath;
  sql(
    `insert into public.progress_photos(id,owner_id,asset_id,taken_on,view,caption) values(gen_random_uuid(),'${m.id}','${ids.asset}','${date}','front','${marker}')`,
  );
  ids.notification = randomUUID();
  sql(
    `insert into public.notifications(id,owner_id,kind,destination,params,dedupe_key) values('${ids.notification}','${m.id}','export_ready','account/exports','{}','${marker}')`,
  );
  await rpc(m, 'push_device_register_v1', {
    p_token: `ExponentPushToken[${marker}]`,
    p_platform: 'android',
  });

  // The operator's Pro grant, so this member has an entitlement of their own that nobody else may see.
  ids.proUntil = new Date(Date.now() + 86_400_000).toISOString();
  must(
    await h.call('/rest/v1/rpc/pro_grant_v1', {
      method: 'POST',
      admin: true,
      body: {
        p_user: m.id,
        p_expires_at: ids.proUntil,
        p_reason: 'synthetic account of a backend check',
        p_operator: 'backend-check',
      },
    }),
    'pro_grant_v1',
  );
  await rpc(m, 'ai_consent_set_v1', { p_decision: 'accepted' });
  // An earlier suite may leave a small spend cap behind.
  sql('select public.ai_spend_cap_set_v1(1000000000000, 1000000000000)');
  ids.analysis = randomUUID();
  await rpc(m, 'ai_submit_v1', {
    p_request: {
      id: ids.analysis,
      operationId: randomUUID(),
      kind: 'text',
      text: `${marker} rice and dal`,
      date,
      category: 'lunch',
      timezone: ZONE,
    },
  });
  ids.exportOperation = randomUUID();
  ids.exportJob = (
    await rpc(m, 'account_export_request_v1', { p_operation_id: ids.exportOperation })
  ).jobId;
  ids.authSession = sql(
    `select id from auth.sessions where user_id='${m.id}' order by created_at limit 1`,
  );

  // ---- Gym A: staff, the linked member, a ledger and one row of every gym feature -------------------------------------
  ids.gym = await createGym(h, users.oA, gyms);
  ids.otherGym = await createGym(h, users.oB, gyms);
  await grantRole(h, ids.gym, users.dA, 'front_desk');
  sql(`update public.gyms set name='${gymMarker} gym' where id='${ids.gym}'`);
  ids.member = await addMember(h, ids.gym, users.oA, `${gymMarker} linked`);
  await linkMember(h, ids.member, m);
  Object.assign(ids, await seedLedger(h, ids.gym, users.oA, ids.member));
  await buildGymExtras(w);
  return w;
}

/** The rows of gym A that the ledger does not make. Each goes through the staff or member route that writes it. */
async function buildGymExtras(w) {
  const { h, sql, rpc, users, ids, gymMarker } = w;
  const { oA, M, J } = users;
  const gym = ids.gym;
  const command = (user, route, kind, payload, extra = {}) =>
    rpc(user, route, {
      p_command: { id: randomUUID(), gymId: gym, kind, payload, ...extra },
    });

  ids.staffInvite = randomUUID();
  await command(oA, 'gym_admin_command_v1', 'staff.invite', {
    inviteId: ids.staffInvite,
    email: J.email,
    role: 'front_desk',
  });
  const rows = importRows(1, { prefix: `${gymMarker} import` });
  ids.batch = randomUUID();
  await command(oA, 'gym_import_command_v1', 'import.preview', {
    batchId: ids.batch,
    mode: 'create',
    fileName: `${gymMarker}.csv`,
    rows,
  });
  // The two finance tables only an operator correction and a desk request fill.
  sql(
    `insert into public.gym_requests(id,gym_id,member_id,type,membership_id,effective_on,reason,requested_by) values(gen_random_uuid(),'${gym}','${ids.member}','membership.cancel','${ids.membershipId}',current_date+1,'${gymMarker} request','${oA.id}')`,
  );
  sql(
    `insert into public.gym_correction_groups(id,gym_id,reason,links,actor_id) values(gen_random_uuid(),'${gym}','${gymMarker} correction','[]','${oA.id}')`,
  );
  await command(oA, 'gym_job_enqueue_v1', 'gym.retention', { dedupeKey: randomUUID() });
  const exported = await command(oA, 'gym_lifecycle_command_v1', 'export.request', {});
  ids.gymExport = exported.exportId ?? exported.id;
  ids.job = sql(`select id from private.jobs where gym_id='${gym}' order by created_at limit 1`);

  await rpc(M, 'gym_utility_set_v1', { p_gym: gym, p_enabled: true });
  await command(oA, 'gym_poster_command_v1', 'poster.issue', {});
  ids.poster = (await rpc(oA, 'gym_poster_v1', { p_gym: gym })).current.payload;

  ids.template = randomUUID();
  await command(oA, 'gym_programme_command_v1', 'template.save', {
    templateId: ids.template,
    baseVersion: 0,
    name: `${gymMarker} template`,
    description: gymMarker,
    days: [
      {
        id: randomUUID(),
        name: `${gymMarker} day`,
        notes: '',
        weekdays: [],
        exercises: [
          {
            id: randomUUID(),
            exerciseId: exercise.id,
            exerciseVersion: 1,
            sets: 3,
            repsMin: 8,
            repsMax: 12,
            loadKg: null,
            durationSeconds: null,
            distanceMetres: null,
            restSeconds: 90,
            supersetId: null,
          },
        ],
      },
    ],
  });
  ids.offer = randomUUID();
  await command(oA, 'gym_programme_command_v1', 'offer.send', {
    offerId: ids.offer,
    memberId: ids.member,
    templateId: ids.template,
    version: 1,
  });
  ids.challenge = randomUUID();
  await command(oA, 'gym_challenge_command_v1', 'challenge.create', {
    challengeId: ids.challenge,
  });

  // Two more register rows with a phone, each invited through the capturing test provider: one invite is claimed by its
  // invitee (P), the other is the code a second person (J) asks to join with, which staff then decide.
  const invite = async (label) => {
    const phone = nextPhone();
    const memberId = randomUUID();
    await rpc(oA, 'gym_command_v1', {
      p_command: {
        id: randomUUID(),
        gymId: gym,
        ownerId: oA.id,
        kind: 'member.save',
        payload: {
          memberId,
          name: `${gymMarker} ${label}`,
          phone,
          ageStatus: 'adult',
          joinedOn: today(-30),
          noticeVersion: 'dev',
        },
      },
    });
    const sent = await sendInvite(h, sql, oA, gym, memberId);
    return { memberId, phone, inviteId: sent.inviteId, code: sent.code };
  };
  const claimable = await invite('invitee');
  Object.assign(ids, {
    invited: claimable.memberId,
    invite: claimable.inviteId,
    inviteCode: claimable.code,
  });
  users.P = await adminPhoneAccount(h, w.notices, {
    phone: claimable.phone,
    name: 'Invitee fixture',
  });
  const joinable = await invite('joiner');
  Object.assign(ids, { joinable: joinable.memberId, joinCode: joinable.code });
  const asked = await rpc(J, 'gym_join_request_v1', {
    p_token: joinable.code,
    p_notice: 'dev',
    p_share_email: false,
  });
  ids.joinRequest = asked.requestId;
  assert.ok(ids.joinRequest, `no join request: ${JSON.stringify(asked.status)}`);
  ids.memberUser = M.id;
}
