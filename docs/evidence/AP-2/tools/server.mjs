// AP-2 evidence: the server side of the phone journey, on the AP-2 replay only (http://127.0.0.1:62421). The helpers are the
// AP-1 ones (docs/evidence/AP-1/tools/server.mjs); the seed and the reads are AP-2's.
//   node server.mjs member <replay dir> <creds file>   a synthetic onboarded member with one finished workout from three days ago:
//        "Journey chest day", bench 100 x 5, 90 x 10 (the strongest, e1RM 120) and 80 x 8, started 3 days and 1 hour ago, 30 minutes
//        long. Writes the creds file (0600) with the workout id.
//   node server.mjs state <replay dir> <creds file>     JSON: the workout row (times, local date, pauses, status, revision), its
//        sets, and the member's bench records and summary as the server computes them now
// There is no cleanup command: the replay is stopped with `replay.mjs stop`, which removes its containers and volumes.
// Every account is synthetic (@example.invalid); nothing leaves the machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const API = 'http://127.0.0.1:62421';
const BENCH = '20000000-0000-4000-8000-000000000001';
const ZONE = 'Asia/Kolkata';

const [command, dir, credsFile, flavour = 'bare'] = process.argv.slice(2);
const arg = flavour;
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_ap2_replay"') || !config.includes('port = 62421'))
  throw new Error('Not the AP-2 replay; refusing');
const status = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json', '--workdir', resolve(dir)], {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
if (status.API_URL !== API) throw new Error(`replay API is ${status.API_URL}`);

async function call(path, { token, admin, body, method } = {}) {
  const key = admin ? status.SECRET_KEY : status.PUBLISHABLE_KEY;
  const res = await fetch(`${API}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      apikey: key,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text}`);
  return data;
}
const signIn = async ({ email, password }) =>
  (
    await call('/auth/v1/token?grant_type=password', {
      body: { email, password },
    })
  ).access_token;
const localDate = (at) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);

function operation(ownerId, kind, entityId, baseRevision, payload) {
  return { id: randomUUID(), ownerId, entityId, kind, baseRevision, payload, dependencies: [] };
}
const apply = (token, op) =>
  call('/rest/v1/rpc/apply_operation_v1', { token, body: { p_operation: op } });

async function activeSession(creds) {
  const rows = await call(
    `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&status=eq.in_progress&deleted_at=is.null&select=id,revision,instances`,
    { admin: true },
  );
  if (rows.length !== 1) throw new Error(`expected one active workout, found ${rows.length}`);
  return rows[0];
}

const dow = (at) =>
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(
    new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short' }).format(at),
  );
const DAY = 86_400_000;

async function benchExercise(token) {
  const row = (await call(`/rest/v1/exercises?id=eq.${BENCH}&select=*`, { token }))[0];
  return {
    id: BENCH,
    version: row?.version ?? 1,
    name: row?.name ?? 'Bench press',
    type: 'resistance',
    loadBasis: 'total',
    multiplier: 1,
    equipment: 'Barbell',
    primaryMuscles: ['Chest'],
    secondaryMuscles: [],
    instructions: '',
    aliases: [],
    ownerId: null,
    archived: false,
  };
}

// A workout made through the same commands the app sends: create, one commit per set, then (when `finish`) finish.
async function workout(
  creds,
  token,
  {
    name,
    daysAgo,
    sets,
    finish,
    link,
    occurrenceId = null,
    occurrenceRevision = null,
    exercise = null,
  },
) {
  const startedAt = new Date(Date.now() - daysAgo * DAY - 3_600_000);
  const id = randomUUID();
  const instanceId = randomUUID();
  const session = {
    id,
    ownerId: creds.id,
    name,
    programmeId: link?.programmeId ?? null,
    dayId: link?.dayId ?? null,
    occurrenceId,
    status: 'in_progress',
    startedAt: startedAt.toISOString(),
    localDate: localDate(startedAt),
    timezone: ZONE,
    sets: [],
    instances: [
      {
        id: instanceId,
        exercise: exercise ?? (await benchExercise(token)),
        prescription: link
          ? {
              id: link.prescription.id,
              exercise: await benchExercise(token),
              sets: link.prescription.sets,
              repsMin: link.prescription.repsMin,
              repsMax: link.prescription.repsMax,
              loadKg: link.prescription.loadKg,
              durationSeconds: null,
              distanceMetres: null,
              restSeconds: link.prescription.restSeconds,
              supersetId: null,
            }
          : null,
        skipped: false,
      },
    ],
    pauses: [],
  };
  let revision = (
    await apply(
      token,
      operation(
        creds.id,
        'session.create',
        id,
        0,
        occurrenceId ? { session, occurrenceRevision } : { session },
      ),
    )
  ).revision;
  for (const [index, [loadKg, reps]] of sets.entries()) {
    const op = operation(creds.id, 'set.commit', id, revision, {});
    op.payload = {
      set: {
        id: randomUUID(),
        mutationId: op.id,
        instanceId,
        reps,
        loadKg,
        durationSeconds: null,
        distanceMetres: null,
        rpe: null,
        rir: null,
        type: 'working',
        notes: '',
        performedAt: new Date(startedAt.getTime() + (index + 1) * 120_000).toISOString(),
        deletedAt: null,
      },
    };
    revision = (await apply(token, op)).revision;
  }
  if (finish)
    await apply(
      token,
      operation(creds.id, 'session.finish', id, revision, {
        status: 'completed',
        endedAt: new Date(startedAt.getTime() + 1_800_000).toISOString(),
        notes: '',
      }),
    );
  return id;
}

const commands = {
  async member() {
    const email = `ap2-${randomUUID().slice(0, 8)}@example.invalid`;
    const password = `${randomUUID()}aA1!`;
    const user = await call('/auth/v1/admin/users', {
      admin: true,
      body: { email, password, email_confirm: true },
    });
    const token = await signIn({ email, password });
    const notices = await call(
      '/rest/v1/notice_versions?select=notice,version,published_at&order=published_at.desc,version.desc',
      { token },
    );
    const version = (n) => notices.find((row) => row.notice === n).version;
    await call('/rest/v1/rpc/complete_onboarding_v1', {
      token,
      body: {
        p_name: 'Journey',
        p_dob: '1990-05-01',
        p_timezone: ZONE,
        p_locale: 'en',
        p_terms: version('terms'),
        p_privacy: version('privacy'),
      },
    });
    const creds = { email, password, id: user.id, token };
    const workoutId = await workout(creds, token, {
      name: 'Journey chest day',
      daysAgo: 3,
      sets: [
        [100, 5],
        [90, 10],
        [80, 8],
      ],
      finish: true,
    });
    writeFileSync(credsFile, JSON.stringify({ email, password, id: user.id, workoutId }), {
      mode: 0o600,
    });
    process.stdout.write(`${JSON.stringify({ email, id: user.id, workoutId })}\n`);
  },
  async state(creds) {
    const [row] = await call(
      `/rest/v1/workout_sessions?id=eq.${creds.workoutId}&select=status,started_at,ended_at,local_date,pauses,revision,deleted_at`,
      { admin: true },
    );
    const sets = await call(
      `/rest/v1/performed_sets?session_id=eq.${creds.workoutId}&select=reps,load_kg,deleted_at,revision,performed_at&order=performed_at`,
      { admin: true },
    );
    const token = await signIn(creds);
    const records = await call('/rest/v1/rpc/training_records_v1', {
      token,
      body: { p_exercise_id: BENCH },
    });
    const minutes = Math.round((Date.parse(row.ended_at) - Date.parse(row.started_at)) / 60000);
    const out = {
      workout: { ...row, minutes },
      sets: sets.map((s) => ({
        reps: s.reps,
        loadKg: Number(s.load_kg),
        deleted: s.deleted_at !== null,
        revision: s.revision,
      })),
      bestE1rm: records[0]?.e1rm?.e1rmKg ?? null,
    };
    process.stdout.write(`${JSON.stringify(out)}\n`);
  },
};

if (!commands[command] || !credsFile) {
  process.stderr.write('usage: see the header of server.mjs\n');
  process.exitCode = 2;
} else {
  const creds = command === 'member' ? null : JSON.parse(readFileSync(credsFile, 'utf8'));
  await commands[command](creds, arg);
}
