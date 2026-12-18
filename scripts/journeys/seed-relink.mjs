import { randomUUID } from 'node:crypto';
import { seeder } from './seed.mjs';

// AP-2.relink journey (AC38): what the member has before the phone is touched. One programme with one day ("Chest day"), two planned
// days on the replay, and one finished workout that counts toward the later of them:
//   - the workout "Journey chest day" started two days ago and finished, linked to its planned day (`held`);
//   - a free planned day three days before it, Missed (`target`), inside the PRD 6.3 window (the date of the workout or up to 7 days before).
// Everything is made through the same commands the app sends (programme.create, day.save, prescription.save, session.create, set.commit,
// session.finish), except the two planned days, which the service role inserts: there is no command that plans a past day.

const ZONE = 'Asia/Kolkata';
const BENCH = '20000000-0000-4000-8000-000000000001';
const DAY = 86_400_000;
export const WORKOUT_NAME = 'Journey chest day';

const localDate = (at) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

const envelope = (ownerId, kind, entityId, baseRevision, payload) => ({
  id: randomUUID(),
  ownerId,
  entityId,
  kind,
  baseRevision,
  payload,
  dependencies: [],
});

/**
 * Seeds the relink member on the journey replay. `account` is what `seeder().adult` returned. Returns the ids and the two planned days'
 * dates, so a run's log shows what was seeded; the server check reads the rows again and does not trust these.
 */
export async function seedRelink(
  keys,
  account,
  { now = new Date(), send = globalThis.fetch } = {},
) {
  const { call } = seeder(keys, send);
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  const token = login.access_token;
  const apply = (op) =>
    call('/rest/v1/rpc/apply_operation_v1', { method: 'POST', token, body: { p_operation: op } });

  const programmeId = randomUUID();
  const dayId = randomUUID();
  const prescriptionId = randomUUID();
  let { revision } = await apply(
    envelope(account.id, 'programme.create', programmeId, 0, {
      programme: { id: programmeId, name: 'Journey plan', description: '' },
    }),
  );
  ({ revision } = await apply(
    envelope(account.id, 'day.save', programmeId, revision, {
      day: { id: dayId, name: 'Chest day', notes: '', weekdays: [] },
    }),
  ));
  await apply(
    envelope(account.id, 'prescription.save', programmeId, revision, {
      dayId,
      prescription: {
        id: prescriptionId,
        exerciseId: BENCH,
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
    }),
  );
  const [programme] = await call(`/rest/v1/programmes?id=eq.${programmeId}&select=days`, {
    admin: true,
  });
  const prescription = programme.days.find((d) => d.id === dayId).exercises[0];

  const startedAt = new Date(now.getTime() - 2 * DAY - 3_600_000);
  const heldDate = localDate(startedAt);
  const targetDate = addDays(heldDate, -3);
  const plan = async (date) => {
    const id = randomUUID();
    await call('/rest/v1/schedule_occurrences', {
      method: 'POST',
      admin: true,
      body: {
        id,
        owner_id: account.id,
        programme_id: programmeId,
        day_id: dayId,
        local_date: date,
        timezone: ZONE,
        status: 'missed',
      },
    });
    return id;
  };
  const held = await plan(heldDate);
  const target = await plan(targetDate);
  const [{ revision: occurrenceRevision }] = await call(
    `/rest/v1/schedule_occurrences?id=eq.${held}&select=revision`,
    {
      admin: true,
    },
  );

  const workoutId = randomUUID();
  const instanceId = randomUUID();
  const created = await apply(
    envelope(account.id, 'session.create', workoutId, 0, {
      occurrenceRevision,
      session: {
        id: workoutId,
        ownerId: account.id,
        name: WORKOUT_NAME,
        programmeId,
        dayId,
        occurrenceId: held,
        status: 'in_progress',
        startedAt: startedAt.toISOString(),
        localDate: heldDate,
        timezone: ZONE,
        sets: [],
        instances: [
          {
            id: instanceId,
            exercise: prescription.exercise,
            prescription,
            skipped: false,
          },
        ],
        pauses: [],
      },
    }),
  );
  const commit = envelope(account.id, 'set.commit', workoutId, created.revision, {});
  commit.payload = {
    set: {
      id: randomUUID(),
      mutationId: commit.id,
      instanceId,
      reps: 8,
      loadKg: 60,
      durationSeconds: null,
      distanceMetres: null,
      rpe: null,
      rir: null,
      type: 'working',
      notes: '',
      performedAt: new Date(startedAt.getTime() + 300_000).toISOString(),
      deletedAt: null,
    },
  };
  const committed = await apply(commit);
  await apply(
    envelope(account.id, 'session.finish', workoutId, committed.revision, {
      status: 'completed',
      endedAt: new Date(startedAt.getTime() + 1_800_000).toISOString(),
      notes: '',
    }),
  );
  return { programmeId, workoutId, held, target, heldDate, targetDate };
}
