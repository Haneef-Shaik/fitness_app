// SC-3 evidence: the server side of the emulator journeys, on the SC-3 replay only (http://127.0.0.1:58921).
//   node server.mjs member <replay dir> <creds file>          a synthetic onboarded member with one programme
//                                                             (Bench 3 x 8 at 60 kg, rest 90 s); writes the creds file (0600)
//   node server.mjs other-start <replay dir> <creds file>     "another device" starts a workout for the member
//   node server.mjs other-set <replay dir> <creds file>       "another device" logs a set into the member's active workout
//   node server.mjs other-finish <replay dir> <creds file>    "another device" finishes the member's active workout
//   node server.mjs sets <replay dir> <creds file>            JSON: every workout of the member with its live set count
//   node server.mjs ac03 <replay dir> <creds file>            SC-3 seed: a finished "Push day" with a 40 x 10 warm-up and
//                                                             three 80 x 8 bench working sets (the AC03 fixture)
//   node server.mjs later <replay dir> <creds file> <kg> <reps>  SC-3 seed: a later finished workout with one working set
//   node server.mjs delete-baseline <replay dir> <creds file>  SC-3: delete the set the member's strength goal took its
//                                                             baseline from (AC42 baseline review)
//   node server.mjs goals <replay dir> <creds file>           JSON: the member's goals as stored
// Every account is synthetic (@example.invalid); nothing leaves the machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const API = 'http://127.0.0.1:58921';
const BENCH = '20000000-0000-4000-8000-000000000001';
const ZONE = 'Asia/Kolkata';

const [command, dir, credsFile] = process.argv.slice(2);
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_sc3_replay"') || !config.includes('port = 58921'))
  throw new Error('Not the SC-3 replay; refusing');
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

async function finishedWorkout(creds, name, sets) {
  const token = await signIn(creds);
  const exercise = (await call(`/rest/v1/exercises?id=eq.${BENCH}&select=*`, { token }))[0];
  const start = new Date(Date.now() - (sets.length + 1) * 120_000);
  const id = randomUUID();
  const instanceId = randomUUID();
  await apply(
    token,
    operation(creds.id, 'session.create', id, 0, {
      session: {
        id,
        ownerId: creds.id,
        name,
        programmeId: null,
        dayId: null,
        occurrenceId: null,
        status: 'in_progress',
        startedAt: start.toISOString(),
        localDate: localDate(start),
        timezone: ZONE,
        sets: [],
        instances: [
          {
            id: instanceId,
            exercise: {
              id: BENCH,
              version: exercise.version,
              name: exercise.name,
              type: 'resistance',
              loadBasis: 'total',
              multiplier: 1,
              equipment: exercise.equipment ?? 'Barbell',
              primaryMuscles: exercise.primary_muscles ?? ['Chest'],
              secondaryMuscles: [],
              instructions: '',
              aliases: [],
              ownerId: null,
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
  for (const [i, [reps, loadKg, type]] of sets.entries()) {
    const s = await activeSession(creds);
    const op = operation(creds.id, 'set.commit', s.id, s.revision, {});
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
        type,
        notes: '',
        performedAt: new Date(start.getTime() + (i + 1) * 120_000).toISOString(),
        deletedAt: null,
      },
    };
    await apply(token, op);
  }
  const s = await activeSession(creds);
  await apply(
    token,
    operation(creds.id, 'session.finish', s.id, s.revision, {
      status: 'completed',
      endedAt: new Date().toISOString(),
      notes: '',
    }),
  );
  process.stdout.write(`${JSON.stringify({ sessionId: id, sets: sets.length })}\n`);
}

const commands = {
  ac03: (creds) =>
    finishedWorkout(creds, 'Push day', [
      [10, 40, 'warmup'],
      [8, 80, 'working'],
      [8, 80, 'working'],
      [8, 80, 'working'],
    ]),
  later: (creds) =>
    finishedWorkout(creds, 'Bench top set', [
      [Number(process.argv[6]), Number(process.argv[5]), 'working'],
    ]),
  async goals(creds) {
    const rows = await call(`/rest/v1/goals?owner_id=eq.${creds.id}&select=*`, { admin: true });
    process.stdout.write(`${JSON.stringify(rows)}\n`);
  },
  async 'delete-baseline'(creds) {
    const token = await signIn(creds);
    const goals = await call(
      `/rest/v1/goals?owner_id=eq.${creds.id}&goal_type=eq.strength&deleted_at=is.null&select=*`,
      { admin: true },
    );
    const setId = goals[0]?.baseline_set_id;
    if (!setId) throw new Error('no strength goal with a baseline set');
    const set = (
      await call(`/rest/v1/performed_sets?id=eq.${setId}&select=id,revision,session_id`, {
        admin: true,
      })
    )[0];
    const session = (
      await call(`/rest/v1/workout_sessions?id=eq.${set.session_id}&select=id,revision`, {
        admin: true,
      })
    )[0];
    const op = operation(creds.id, 'set.delete', session.id, session.revision, {
      setId,
      setRevision: set.revision,
    });
    process.stdout.write(`${JSON.stringify(await apply(token, op))}\n`);
  },
  async member() {
    const email = `sc3-${randomUUID().slice(0, 8)}@example.invalid`;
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
    const programmeId = randomUUID();
    const dayId = randomUUID();
    let revision = (
      await apply(
        token,
        operation(user.id, 'programme.create', programmeId, 0, {
          programme: { id: programmeId, name: 'Journey push', description: '' },
        }),
      )
    ).revision;
    revision = (
      await apply(
        token,
        operation(user.id, 'day.save', programmeId, revision, {
          day: { id: dayId, name: 'Push day', notes: '', weekdays: [] },
        }),
      )
    ).revision;
    await apply(
      token,
      operation(user.id, 'prescription.save', programmeId, revision, {
        dayId,
        prescription: {
          id: randomUUID(),
          exerciseId: BENCH,
          exerciseVersion: 1,
          sets: 3,
          repsMin: 8,
          repsMax: 8,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          restSeconds: 90,
          supersetId: null,
        },
      }),
    );
    writeFileSync(credsFile, JSON.stringify({ email, password, id: user.id }), { mode: 0o600 });
    process.stdout.write(`${JSON.stringify({ email, id: user.id, programmeId })}\n`);
  },
  async 'other-start'(creds) {
    const token = await signIn(creds);
    const exercise = (await call(`/rest/v1/exercises?id=eq.${BENCH}&select=*`, { token }))[0];
    const at = new Date();
    const id = randomUUID();
    const session = {
      id,
      ownerId: creds.id,
      name: 'Other device workout',
      programmeId: null,
      dayId: null,
      occurrenceId: null,
      status: 'in_progress',
      startedAt: at.toISOString(),
      localDate: localDate(at),
      timezone: ZONE,
      sets: [],
      instances: [
        {
          id: randomUUID(),
          exercise: {
            id: BENCH,
            version: exercise?.version ?? 1,
            name: exercise?.name ?? 'Bench press',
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
          },
          prescription: null,
          skipped: false,
        },
      ],
      pauses: [],
    };
    process.stdout.write(
      `${JSON.stringify(await apply(token, operation(creds.id, 'session.create', id, 0, { session })))}\n`,
    );
  },
  async 'other-set'(creds) {
    const token = await signIn(creds);
    const s = await activeSession(creds);
    const op = operation(creds.id, 'set.commit', s.id, s.revision, {});
    op.payload = {
      set: {
        id: randomUUID(),
        mutationId: op.id,
        instanceId: s.instances[0].id,
        reps: 5,
        loadKg: 70,
        durationSeconds: null,
        distanceMetres: null,
        rpe: null,
        rir: null,
        type: 'working',
        notes: '',
        performedAt: new Date().toISOString(),
        deletedAt: null,
      },
    };
    process.stdout.write(`${JSON.stringify(await apply(token, op))}\n`);
  },
  async 'other-finish'(creds) {
    const token = await signIn(creds);
    const s = await activeSession(creds);
    const op = operation(creds.id, 'session.finish', s.id, s.revision, {
      status: 'completed',
      endedAt: new Date().toISOString(),
      notes: '',
    });
    process.stdout.write(`${JSON.stringify(await apply(token, op))}\n`);
  },
  async sets(creds) {
    const sessions = await call(
      `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&select=id,name,status,revision,deleted_at&order=started_at`,
      { admin: true },
    );
    const sets = await call(
      `/rest/v1/performed_sets?owner_id=eq.${creds.id}&deleted_at=is.null&select=session_id,mutation_id,reps,load_kg`,
      { admin: true },
    );
    const out = sessions.map((s) => ({
      ...s,
      sets: sets.filter((x) => x.session_id === s.id).length,
      distinctMutations: new Set(
        sets.filter((x) => x.session_id === s.id).map((x) => x.mutation_id),
      ).size,
    }));
    process.stdout.write(`${JSON.stringify(out)}\n`);
  },
};

if (!commands[command] || !credsFile) {
  process.stderr.write('usage: see the header of server.mjs\n');
  process.exitCode = 2;
} else {
  const creds = command === 'member' ? null : JSON.parse(readFileSync(credsFile, 'utf8'));
  await commands[command](creds);
}
