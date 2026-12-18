// SC-2 evidence: the server side of the emulator journeys, on the SC-2 replay only (http://127.0.0.1:60921).
//   node server.mjs member <replay dir> <creds file> [flavour]  a synthetic onboarded member with one programme
//                                                             (Bench 3 x 8 at 60 kg, rest 90 s); writes the creds file (0600).
//                                                             flavour: bare (default) | ac02 (two completed chest sessions at
//                                                             -9 d and -3 d, plus a draft workout holding 100 x 1) | ac15 (one
//                                                             completed session from the programme) | ac38 (Journey push is
//                                                             planned for today, Push day also planned and missed yesterday)
//   node server.mjs occurrences <replay dir> <creds file>     JSON: every schedule occurrence with its status and session
//   node server.mjs programme <replay dir> <creds file>       JSON: the programme with its version, archived flag and loads
//   node server.mjs other-start <replay dir> <creds file>     "another device" starts a workout for the member
//   node server.mjs other-set <replay dir> <creds file>       "another device" logs a set into the member's active workout
//   node server.mjs other-finish <replay dir> <creds file>    "another device" finishes the member's active workout
//   node server.mjs sets <replay dir> <creds file>            JSON: every workout of the member with its live set count
// Every account is synthetic (@example.invalid); nothing leaves the machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const API = 'http://127.0.0.1:60921';
const BENCH = '20000000-0000-4000-8000-000000000001';
const ZONE = 'Asia/Kolkata';

const [command, dir, credsFile, flavour = 'bare'] = process.argv.slice(2);
const arg = flavour;
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_sc2_replay"') || !config.includes('port = 60921'))
  throw new Error('Not the SC-2 replay; refusing');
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

async function seed(creds, kind, programme) {
  const token = await signIn(creds);
  if (kind === 'ac02') {
    await workout(creds, token, {
      name: 'Chest day A',
      daysAgo: 9,
      sets: [
        [55, 8],
        [55, 8],
      ],
      finish: true,
    });
    await workout(creds, token, {
      name: 'Chest day B',
      daysAgo: 3,
      sets: [
        [60, 8],
        [62.5, 6],
      ],
      finish: true,
    });
    await workout(creds, token, {
      name: 'Draft chest',
      daysAgo: 0,
      sets: [[100, 1]],
      finish: false,
    });
  }
  if (kind === 'ac15x') {
    const id = randomUUID();
    const draft = {
      id,
      name: 'Journey cable fly',
      type: 'resistance',
      loadBasis: 'total',
      multiplier: 1,
      equipment: 'Cable machine',
      primaryMuscles: ['Chest'],
      secondaryMuscles: [],
      instructions: '',
      aliases: [],
    };
    await apply(token, operation(creds.id, 'exercise.save', id, 0, { exercise: draft }));
    const snapshot = { ...draft, version: 1, ownerId: creds.id, archived: false };
    await workout(creds, token, {
      name: 'Fly day',
      daysAgo: 3,
      sets: [
        [20, 12],
        [20, 10],
      ],
      finish: true,
      exercise: snapshot,
    });
  }
  if (kind === 'ac15')
    await workout(creds, token, {
      name: 'Journey push',
      daysAgo: 3,
      sets: [
        [60, 8],
        [60, 8],
      ],
      finish: true,
      link: programme,
    });
  if (kind === 'ac38') {
    const [row] = await call(`/rest/v1/programmes?id=eq.${programme.programmeId}&select=version`, {
      admin: true,
    });
    const today = localDate(new Date());
    await call('/rest/v1/rpc/schedule_programme_v1', {
      token,
      body: {
        p_id: programme.programmeId,
        p_version: row.version,
        p_effective: today,
        p_timezone: ZONE,
      },
    });
    await call('/rest/v1/schedule_occurrences', {
      admin: true,
      body: {
        id: randomUUID(),
        owner_id: creds.id,
        programme_id: programme.programmeId,
        day_id: programme.dayId,
        local_date: localDate(new Date(Date.now() - DAY)),
        timezone: ZONE,
        status: 'missed',
      },
    });
  }
}

const commands = {
  async member() {
    const email = `sc2-${randomUUID().slice(0, 8)}@example.invalid`;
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
          day: {
            id: dayId,
            name: 'Push day',
            notes: '',
            weekdays: flavour === 'ac38' ? [dow(new Date())] : [],
          },
        }),
      )
    ).revision;
    const prescription = {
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
    };
    await apply(
      token,
      operation(user.id, 'prescription.save', programmeId, revision, { dayId, prescription }),
    );
    const creds = { email, password, id: user.id, token };
    await seed(creds, flavour, { programmeId, dayId, prescription });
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
  // "Another device" finishes the missed occurrence first: a workout linked to it, one set, finished.
  async 'other-link-finish'(creds) {
    const token = await signIn(creds);
    const [o] = await call(
      `/rest/v1/schedule_occurrences?owner_id=eq.${creds.id}&status=eq.missed&order=local_date.desc&limit=1&select=id,programme_id,day_id,revision`,
      { admin: true },
    );
    if (!o) throw new Error('no missed occurrence');
    const [p] = await call(`/rest/v1/programmes?id=eq.${o.programme_id}&select=days`, {
      admin: true,
    });
    const rx = p.days.find((d) => d.id === o.day_id).exercises[0];
    const id = await workout(creds, token, {
      name: 'Other device workout',
      daysAgo: 0,
      sets: [[60, 8]],
      finish: true,
      occurrenceId: o.id,
      occurrenceRevision: o.revision,
      link: { programmeId: o.programme_id, dayId: o.day_id, prescription: rx },
    });
    process.stdout.write(`${JSON.stringify({ sessionId: id, occurrenceId: o.id })}\n`);
  },
  // "Another device" deletes the workout that holds the occurrence (whoever's it is), as the app's own delete command does.
  async 'other-delete'(creds, which) {
    const token = await signIn(creds);
    const [s] = await call(
      `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&name=eq.${encodeURIComponent(which)}&deleted_at=is.null&select=id,revision`,
      { admin: true },
    );
    if (!s) throw new Error(`no workout named ${which}`);
    process.stdout.write(
      `${JSON.stringify(await apply(token, operation(creds.id, 'session.delete', s.id, s.revision, {})))}\n`,
    );
  },
  async exercises(creds) {
    const rows = await call(
      `/rest/v1/exercises?owner_id=eq.${creds.id}&select=name,version,archived,equipment&order=version`,
      { admin: true },
    );
    const [snap] = await call(
      `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&name=eq.Fly%20day&select=instances`,
      { admin: true },
    );
    process.stdout.write(
      `${JSON.stringify({ rows, snapshot: snap?.instances?.[0]?.exercise?.name, snapshotVersion: snap?.instances?.[0]?.exercise?.version })}\n`,
    );
  },
  async occurrences(creds) {
    const rows = await call(
      `/rest/v1/schedule_occurrences?owner_id=eq.${creds.id}&select=local_date,status,session_id,revision&order=local_date&limit=10`,
      { admin: true },
    );
    process.stdout.write(`${JSON.stringify(rows)}\n`);
  },
  async programme(creds) {
    const rows = await call(
      `/rest/v1/programmes?owner_id=eq.${creds.id}&select=id,name,version,archived,days`,
      { admin: true },
    );
    process.stdout.write(`${JSON.stringify(rows)}\n`);
  },
  async sets(creds) {
    const sessions = await call(
      `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&select=id,name,status,revision,deleted_at,occurrence_id,instances&order=started_at`,
      { admin: true },
    );
    const sets = await call(
      `/rest/v1/performed_sets?owner_id=eq.${creds.id}&deleted_at=is.null&select=session_id,mutation_id,reps,load_kg`,
      { admin: true },
    );
    const out = sessions.map(({ instances, ...s }) => ({
      ...s,
      // the planned load each exercise of the workout was started with (a snapshot of the programme at the time)
      rx: (instances ?? []).map((i) => i.prescription?.loadKg ?? null).join(' '),
      sets: sets.filter((x) => x.session_id === s.id).length,
      distinctMutations: new Set(
        sets.filter((x) => x.session_id === s.id).map((x) => x.mutation_id),
      ).size,
      // load x reps of every set, sorted, so a journey can check the values that were typed
      loads: sets
        .filter((x) => x.session_id === s.id)
        .map((x) => `${Number(x.load_kg)}x${x.reps}`)
        .sort()
        .join(' '),
    }));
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
