import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { foodMeal, grams, logMeal, saveFood } from './food-harness.mjs';
import { brief } from './identity-harness.mjs';
import { localDatabase, psqlFailure } from './local-stack.mjs';
import { memberCommand } from './member-writes.mjs';
import {
  applyOk,
  buildProgramme,
  exerciseDraft,
  localDate,
  operation,
  prescriptionDraft,
} from './plans-harness.mjs';

// Shared plumbing for MB-7's suites (verify-account, verify-erasure, verify-inbox): SQL reads and admin writes through psql
// in the target project's own database container (never another host), and the service-role RPC calls the account worker
// makes. Every account is synthetic and removed afterwards.

/** The target's database, refused unless `supabase status` reports the expected loopback API URL. */
export function database(options, target) {
  return localDatabase({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl ?? target.apiUrl,
  });
}

/** Rows of one SELECT as JSON objects, read as postgres. */
export function rows(db, query) {
  const out = db.psql(['-At', '-c', `select coalesce(json_agg(x), '[]'::json) from (${query}) x`]);
  assert.equal(out.status, 0, psqlFailure(out));
  return JSON.parse(out.stdout.trim());
}
/** One scalar. */
export const scalar = (db, query) => {
  const [row] = rows(db, `select (${query}) as v`);
  return row.v;
};
/** Runs SQL as postgres and asserts success. */
export function exec(db, sql) {
  const out = db.psql(['-c', sql]);
  assert.equal(out.status, 0, psqlFailure(out));
  return out.stdout;
}
/** Runs SQL as postgres and returns the failure text (or null when it succeeded). */
export function execError(db, sql) {
  const out = db.psql(['-c', sql]);
  return out.status === 0 ? null : out.stderr;
}

const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

/**
 * A member with at least one row in every entity a member writes today, all through the member commands except the photo:
 * its asset and photo rows are written with the service role and its bytes uploaded to personal-images/<id>/<asset> with
 * the service credential (as finalize would leave them), so the suite needs no Edge runtime. Returns the ids it made.
 */
export async function seedMember(h, member, target) {
  const today = localDate(member.timezone);
  const exerciseId = randomUUID();
  await applyOk(
    h,
    member,
    operation(member, 'exercise.save', exerciseId, 0, { exercise: exerciseDraft(exerciseId) }),
  );
  const plan = await buildProgramme(h, member, {
    prescriptions: [prescriptionDraft(randomUUID(), exerciseId)],
  });
  const sessionId = randomUUID();
  const instanceId = randomUUID();
  const startedAt = new Date(Date.now() - 2 * 3_600_000);
  await applyOk(
    h,
    member,
    operation(member, 'session.create', sessionId, 0, {
      session: {
        id: sessionId,
        ownerId: member.id,
        name: 'MB-7 export day',
        programmeId: null,
        dayId: null,
        occurrenceId: null,
        status: 'in_progress',
        startedAt: startedAt.toISOString(),
        localDate: localDate(member.timezone, startedAt),
        timezone: member.timezone,
        sets: [],
        instances: [
          {
            id: instanceId,
            exercise: {
              ...exerciseDraft(exerciseId),
              version: 1,
              ownerId: member.id,
              archived: false,
            },
            prescription: null,
            skipped: false,
          },
        ],
        pauses: [],
      },
    }),
  );
  const setOp = operation(member, 'set.commit', sessionId, 1, {});
  setOp.payload = {
    set: {
      id: randomUUID(),
      mutationId: setOp.id,
      instanceId,
      reps: 8,
      loadKg: 40,
      durationSeconds: null,
      distanceMetres: null,
      rpe: null,
      rir: null,
      type: 'working',
      notes: '',
      performedAt: new Date(startedAt.getTime() + 600_000).toISOString(),
      deletedAt: null,
    },
  };
  await applyOk(h, member, setOp);
  await applyOk(
    h,
    member,
    operation(member, 'session.finish', sessionId, 2, {
      status: 'completed',
      endedAt: new Date(startedAt.getTime() + 3_600_000).toISOString(),
      notes: '',
    }),
  );
  const foodId = await saveFood(h, member);
  await applyOk(
    h,
    member,
    operation(member, 'favourite.set', foodId, 0, { subject: 'food', favourite: true }),
  );
  const recipeId = randomUUID();
  await applyOk(
    h,
    member,
    operation(member, 'recipe.save', recipeId, 0, {
      recipe: {
        id: recipeId,
        name: 'MB-7 dal bowl',
        yieldServings: 2,
        cookedYield: null,
        ingredients: [{ id: randomUUID(), foodId, foodVersion: null, amount: grams(200) }],
        notes: '',
      },
    }),
  );
  await logMeal(h, member, foodMeal(today, foodId, grams(150)));
  const targetId = randomUUID();
  await applyOk(
    h,
    member,
    operation(member, 'target.save', targetId, 0, {
      target: {
        id: targetId,
        effectiveDate: today,
        kcal: 2000,
        protein: 100,
        carbs: null,
        fat: null,
        fibre: null,
        method: 'manual',
      },
      replace: false,
      confirmBackdate: false,
    }),
  );
  const bodyId = randomUUID();
  await h
    .call('/rest/v1/rpc/apply_operation_v1', {
      method: 'POST',
      token: member.token,
      body: memberCommand('body_entries', {
        id: bodyId,
        owner_id: member.id,
        measured_at: new Date().toISOString(),
        timezone: member.timezone,
        weight_kg: 81.5,
        notes: 'MB-7 seed',
      }),
    })
    .then((out) => assert.equal(out.ok, true, `body.save: ${brief(out)}`));
  // An edit, so the revision history has a row too.
  await applyOk(
    h,
    member,
    operation(member, 'body.save', bodyId, 1, {
      measuredAt: new Date().toISOString(),
      timezone: member.timezone,
      weightKg: 81.2,
      bodyFat: null,
      measurements: {},
      notes: 'MB-7 seed, edited',
    }),
  );
  const goalId = randomUUID();
  await applyOk(
    h,
    member,
    operation(member, 'goal.save', goalId, 0, {
      name: 'MB-7 goal',
      type: 'loss',
      metric: 'weight',
      exerciseId: null,
      exerciseVersion: null,
      loadBasis: null,
      fixedLoadKg: null,
      baseline: 82,
      baselineSetId: null,
      baselineCutoff: new Date().toISOString(),
      startDate: today,
      deadline: null,
      target: 78,
      rangeMin: null,
      rangeMax: null,
      status: 'active',
      notes: '',
    }),
  );
  await applyOk(
    h,
    member,
    operation(member, 'goal.save', goalId, 1, {
      name: 'MB-7 goal, edited',
      type: 'loss',
      metric: 'weight',
      exerciseId: null,
      exerciseVersion: null,
      loadBasis: null,
      fixedLoadKg: null,
      baseline: 82,
      baselineSetId: null,
      baselineCutoff: new Date().toISOString(),
      startDate: today,
      deadline: null,
      target: 77,
      rangeMin: null,
      rangeMax: null,
      status: 'active',
      notes: '',
    }),
  );
  const assetId = randomUUID();
  const asset = await h.call('/rest/v1/assets', {
    method: 'POST',
    admin: true,
    headers: { Prefer: 'return=minimal' },
    body: {
      id: assetId,
      owner_id: member.id,
      object_path: `${member.id}/${assetId}`,
      purpose: 'progress_photo',
      variant: 'original',
      content_type: 'image/jpeg',
      reserved_bytes: JPEG.length,
      bytes: JPEG.length,
      status: 'active',
      operation_id: randomUUID(),
      request_hash: 'mb7-seed',
      expires_at: new Date().toISOString(),
      finalized_at: new Date().toISOString(),
    },
  });
  assert.equal(asset.ok, true, `asset: ${brief(asset)}`);
  const photoId = randomUUID();
  const photo = await h.call('/rest/v1/progress_photos', {
    method: 'POST',
    admin: true,
    headers: { Prefer: 'return=minimal' },
    body: { id: photoId, owner_id: member.id, asset_id: assetId, taken_on: today, view: 'front' },
  });
  assert.equal(photo.ok, true, `photo: ${brief(photo)}`);
  const upload = await fetch(
    `${target.apiUrl}/storage/v1/object/personal-images/${member.id}/${assetId}`,
    {
      method: 'POST',
      headers: {
        apikey: target.secretKey,
        Authorization: `Bearer ${target.secretKey}`,
        'Content-Type': 'image/jpeg',
      },
      body: JPEG,
    },
  );
  assert.equal(upload.ok, true, `upload: ${upload.status} ${await upload.text()}`);
  return {
    exerciseId,
    programmeId: plan.programmeId,
    sessionId,
    foodId,
    recipeId,
    targetId,
    bodyId,
    goalId,
    assetId,
    photoId,
  };
}

export const sqlstate = (result) => result.data?.code ?? result.data?.error_code;
/** An RPC as the service role (the worker's credential). */
export const serviceRpc = (h, name, body) =>
  h.call(`/rest/v1/rpc/${name}`, { method: 'POST', body, admin: true });
export function okData(result, what) {
  assert.equal(result.ok, true, `${what}: ${brief(result)}`);
  return result.data;
}
export function refused(result, status, code, what) {
  assert.equal(result.status, status, `${what}: ${brief(result)}`);
  if (code) assert.equal(sqlstate(result), code, `${what}: ${brief(result)}`);
}
