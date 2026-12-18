// AP-1 evidence: the server side of the emulator journeys, on the AP-1 replay only (http://127.0.0.1:61821). Derived from
// docs/evidence/SC-2/tools/server.mjs (same helpers), with the AP-1 seed.
//   node server.mjs member <replay dir> <creds file>   a synthetic onboarded member: programmes "Journey push" (a finished workout was
//        started from it, two days), "Spare plan" (uses the custom exercise "Journey row") and "Throwaway plan" (unused); custom
//        exercises "Journey cable fly" (unused) and "Journey row"; custom foods "Journey dal" (unused), "Journey sabzi" (in a meal)
//        and "Journey old paneer" (archived). Writes the creds file (0600).
//   node server.mjs programmes|exercises|foods <replay dir> <creds file>   JSON of what the server holds now
//   node server.mjs cleanup <replay dir> <creds file>    deletes the synthetic member and reads back that nothing is left
// Every account is synthetic (@example.invalid); nothing leaves the machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const API = 'http://127.0.0.1:61821';
const BENCH = '20000000-0000-4000-8000-000000000001';
const ZONE = 'Asia/Kolkata';

const [command, dir, credsFile, flavour = 'bare'] = process.argv.slice(2);
const arg = flavour;
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_ap1_replay"') || !config.includes('port = 61821'))
  throw new Error('Not the AP-1 replay; refusing');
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

const mkProgramme = async (
  token,
  userId,
  name,
  dayName,
  exerciseId = BENCH,
  exerciseVersion = 1,
  extraDay = null,
) => {
  const programmeId = randomUUID();
  let revision = (
    await apply(
      token,
      operation(userId, 'programme.create', programmeId, 0, {
        programme: { id: programmeId, name, description: '' },
      }),
    )
  ).revision;
  const days = [
    [dayName, exerciseId, exerciseVersion],
    ...(extraDay ? [[extraDay, BENCH, 1]] : []),
  ];
  const made = [];
  for (const [label, exId, exVersion] of days) {
    const dayId = randomUUID();
    revision = (
      await apply(
        token,
        operation(userId, 'day.save', programmeId, revision, {
          day: { id: dayId, name: label, notes: '', weekdays: [] },
        }),
      )
    ).revision;
    const prescription = {
      id: randomUUID(),
      exerciseId: exId,
      exerciseVersion: exVersion,
      sets: 3,
      repsMin: 8,
      repsMax: 8,
      loadKg: 60,
      durationSeconds: null,
      distanceMetres: null,
      restSeconds: 90,
      supersetId: null,
    };
    revision = (
      await apply(
        token,
        operation(userId, 'prescription.save', programmeId, revision, { dayId, prescription }),
      )
    ).revision;
    made.push({ programmeId, dayId, prescription });
  }
  return made;
};

const exerciseDraft = (id, name) => ({
  id,
  name,
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Cable machine',
  primaryMuscles: ['Chest'],
  secondaryMuscles: [],
  instructions: '',
  aliases: [],
});
const foodDraft = (id, name) => ({
  id,
  name,
  aliases: [],
  brand: '',
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: { kcal: 120, protein: 6, carbs: 20, fat: 2, fibre: null },
  servings: [{ name: 'katori', quantity: 150, unit: 'g' }],
  source: 'AP-1 journey',
});

const commands = {
  async member() {
    const email = `ap1-${randomUUID().slice(0, 8)}@example.invalid`;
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
    const rowId = randomUUID();
    const flyId = randomUUID();
    await apply(
      token,
      operation(user.id, 'exercise.save', rowId, 0, {
        exercise: exerciseDraft(rowId, 'Journey row'),
      }),
    );
    await apply(
      token,
      operation(user.id, 'exercise.save', flyId, 0, {
        exercise: exerciseDraft(flyId, 'Journey cable fly'),
      }),
    );
    const [push] = await mkProgramme(
      token,
      user.id,
      'Journey push',
      'Push day',
      BENCH,
      1,
      'Pull day',
    );
    await mkProgramme(token, user.id, 'Spare plan', 'Spare day', rowId, 1);
    await mkProgramme(token, user.id, 'Throwaway plan', 'Throwaway day');
    await workout(creds, token, {
      name: 'Journey push session',
      daysAgo: 3,
      sets: [
        [60, 8],
        [60, 8],
      ],
      finish: true,
      link: push,
    });
    const dalId = randomUUID();
    const sabziId = randomUUID();
    const paneerId = randomUUID();
    for (const [id, name] of [
      [dalId, 'Journey dal'],
      [sabziId, 'Journey sabzi'],
      [paneerId, 'Journey old paneer'],
    ])
      await apply(token, operation(user.id, 'food.save', id, 0, { food: foodDraft(id, name) }));
    await apply(token, operation(user.id, 'food.archive', paneerId, 1, { archived: true }));
    const meal = {
      id: randomUUID(),
      category: 'lunch',
      consumedAt: `${localDate(new Date())}T12:00:00+05:30`,
      localDate: localDate(new Date()),
      timezone: ZONE,
      source: 'food',
      foodId: sabziId,
      foodVersion: null,
      amount: { kind: 'reference', quantity: 150, unit: 'g' },
    };
    await apply(token, operation(user.id, 'meal.log', meal.id, 0, { meal }));
    writeFileSync(credsFile, JSON.stringify({ email, password, id: user.id }), { mode: 0o600 });
    process.stdout.write(`${JSON.stringify({ email, id: user.id })}\n`);
  },
  async programmes(creds) {
    const rows = await call(
      `/rest/v1/programmes?owner_id=eq.${creds.id}&select=name,version,archived,days&order=name`,
      { admin: true },
    );
    process.stdout.write(
      `${JSON.stringify(rows.map((p) => ({ name: p.name, version: p.version, archived: p.archived, days: p.days.map((d) => ({ name: d.name, archived: d.archived === true })) })))}\n`,
    );
  },
  async exercises(creds) {
    const rows = await call(
      `/rest/v1/exercises?owner_id=eq.${creds.id}&select=name,version,archived&order=name,version`,
      { admin: true },
    );
    process.stdout.write(`${JSON.stringify(rows)}\n`);
  },
  async foods(creds) {
    const rows = await call(
      `/rest/v1/foods?owner_id=eq.${creds.id}&select=name,version,archived&order=name`,
      { admin: true },
    );
    process.stdout.write(`${JSON.stringify(rows)}\n`);
  },
  async cleanup(creds) {
    await call(`/auth/v1/admin/users/${creds.id}`, { admin: true, method: 'DELETE' });
    const left = await call(`/rest/v1/programmes?owner_id=eq.${creds.id}&select=id`, {
      admin: true,
    });
    const users = await call(`/auth/v1/admin/users?per_page=200`, { admin: true });
    const still = (users.users ?? []).some((u) => u.id === creds.id);
    process.stdout.write(
      `${JSON.stringify({ programmesLeft: left.length, userStillThere: still })}\n`,
    );
    if (left.length || still) process.exitCode = 1;
  },
};

if (!commands[command] || !credsFile) {
  process.stderr.write('usage: see the header of server.mjs\n');
  process.exitCode = 2;
} else {
  const creds = command === 'member' ? null : JSON.parse(readFileSync(credsFile, 'utf8'));
  await commands[command](creds, arg);
}
