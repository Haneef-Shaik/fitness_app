// QA-3.rest, AC29 on two devices: the second client. There is no second phone and no emulator, so "device B" is this script: the same member,
// signed in with their own password on the same replay, sending the same commands the app's outbox sends (apply_operation_v1), straight to
// the replay (not through the fault proxy, so it stays online while the phone is offline). It is the member's own session and the
// member's own RPC: nothing here uses a service credential to write.
//
// Actions (`args.action`):
//   edit-set  { shape: '5x100', reps }   B edits the one set of the member's oldest workout that was logged as `shape` (reps x kg) to `reps`
import { randomUUID } from 'node:crypto';
import { seeder } from '../seed.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHAPE = /^(\d{1,3})x(\d{1,4})$/;

/** The set row as the commit payload spells it (the camel-case shape the app and the server's set.edit use). */
export function setPayload(row, overrides = {}) {
  return {
    id: row.id,
    mutationId: row.mutation_id,
    instanceId: row.instance_id,
    reps: row.reps,
    loadKg: row.load_kg === null ? null : Number(row.load_kg),
    durationSeconds: row.duration_seconds,
    distanceMetres: row.distance_metres,
    rpe: row.rpe,
    rir: row.rir,
    type: row.set_type,
    notes: row.notes,
    performedAt: row.performed_at,
    deletedAt: row.deleted_at,
    ...overrides,
  };
}

export async function run({ account, keys, args = {} }) {
  if (!UUID.test(account.id)) throw new Error('not a member id');
  if (args.action !== 'edit-set') throw new Error(`unknown action: ${args.action}`);
  const match = SHAPE.exec(args.shape ?? '');
  if (!match) throw new Error('shape must look like 5x100');
  const [reps, loadKg] = [Number(match[1]), Number(match[2])];
  if (!Number.isInteger(args.reps) || args.reps < 1) throw new Error('reps must be a whole number');
  const { call } = seeder(keys);
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  const sessions = await call(
    `/rest/v1/workout_sessions?owner_id=eq.${account.id}&status=eq.completed&deleted_at=is.null&order=started_at.asc&limit=1`,
    { admin: true },
  );
  const session = sessions?.[0];
  if (!session) throw new Error('the member has no finished workout');
  const sets = await call(
    `/rest/v1/performed_sets?session_id=eq.${session.id}&reps=eq.${reps}&load_kg=eq.${loadKg}&deleted_at=is.null`,
    { admin: true },
  );
  if (sets?.length !== 1)
    throw new Error(`expected one ${args.shape} set, found ${sets?.length ?? 0}`);
  const row = sets[0];
  const out = await call('/rest/v1/rpc/apply_operation_v1', {
    method: 'POST',
    token: login.access_token,
    body: {
      p_operation: {
        id: randomUUID(),
        ownerId: account.id,
        entityId: session.id,
        kind: 'set.edit',
        baseRevision: session.revision,
        payload: {
          set: setPayload(row, { reps: args.reps, revision: row.revision + 1 }),
          setRevision: row.revision,
        },
        dependencies: [],
      },
    },
  });
  return {
    problems: [],
    events: [
      {
        action: 'edit-set',
        session: session.id,
        set: row.id,
        from: args.shape,
        reps: args.reps,
        revision: out?.revision ?? null,
      },
    ],
  };
}
