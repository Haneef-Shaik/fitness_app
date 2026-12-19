import assert from 'node:assert/strict';
import test from 'node:test';
import { run, setPayload } from './steps/second-client.mjs';

// The second client signs in and writes to the replay, so every bad argument must stop it before it does either.
const ACCOUNT = { id: '11111111-1111-4111-8111-111111111111', email: 'a@b.c', password: 'x' };
const edit = (over = {}, account = ACCOUNT) =>
  run({
    account,
    keys: { secretKey: 'k' },
    args: { action: 'edit-set', shape: '5x100', reps: 6, ...over },
  });

test('the second client refuses an account that is not a uuid, another action, a bad shape and a bad rep count', async () => {
  await assert.rejects(edit({}, { ...ACCOUNT, id: "x'; drop table a; --" }), /not a member id/);
  await assert.rejects(edit({ action: 'delete-everything' }), /unknown action/);
  await assert.rejects(edit({ shape: '5x100; drop' }), /shape must look like/);
  await assert.rejects(edit({ shape: undefined }), /shape must look like/);
  await assert.rejects(edit({ reps: 0 }), /whole number/);
  await assert.rejects(edit({ reps: 2.5 }), /whole number/);
  await assert.rejects(edit({ reps: '6' }), /whole number/);
});

test('the set payload is spelled the way the commit expects and carries the new reps and revision', () => {
  const row = {
    id: 's1',
    mutation_id: 'm1',
    instance_id: 'i1',
    reps: 5,
    load_kg: '100.000',
    duration_seconds: null,
    distance_metres: null,
    rpe: null,
    rir: null,
    set_type: 'working',
    notes: null,
    performed_at: '2026-11-10T10:00:00Z',
    deleted_at: null,
  };
  assert.deepEqual(setPayload(row, { reps: 6, revision: 4 }), {
    id: 's1',
    mutationId: 'm1',
    instanceId: 'i1',
    reps: 6,
    loadKg: 100,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    rir: null,
    type: 'working',
    notes: null,
    performedAt: '2026-11-10T10:00:00Z',
    deletedAt: null,
    revision: 4,
  });
  assert.equal(setPayload({ ...row, load_kg: null }).loadKg, null);
});
