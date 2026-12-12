// SC-3 evidence: the server side of the emulator journeys, on the SC-3 replay only (http://127.0.0.1:60121).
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
// Attempt 2 (AC42 edge cases, AC03 adherence, I-05 photos, B-04 inbox):
//   node server.mjs a42 <replay dir> <creds file>             SC-3 seed: finished Bench workouts on earlier days: 95 x 3 seven
//                                                             days ago (heavier, before the baseline), 80 x 8 five days ago
//                                                             (the baseline), Dumbbell bench 55 x 3 per hand three days ago
//                                                             (another load basis), 100 x 3 yesterday (after the seeded goal's
//                                                             deadline). Already seeded workouts are skipped.
//   node server.mjs deadline-goal <replay dir> <creds file>   SC-3 seed: a strength goal (max load, baseline the 80 x 8 set,
//                                                             start 10 days ago, deadline 2 days ago, target 100)
//   node server.mjs schedule <replay dir> <creds file>        SC-3 seed: the member's programme day on every weekday, scheduled
//                                                             from today (schedule_programme_v1 refuses a past date)
//   node server.mjs notice <replay dir> <creds file>          SC-3 seed: one export_ready notice (written as MB-7's worker
//                                                             does, through the replay database)
//   node server.mjs notifications <replay dir> <creds file>   JSON: the member's notices as stored
//   node server.mjs photos <replay dir> <creds file>          JSON: the member's photo rows, and for each live one the stored
//                                                             object's size, whether it starts as a JPEG and whether 'Exif',
//                                                             'GPS' or 'Photoshop' bytes remain in it
//   node server.mjs dup-put <replay dir> <creds file>         JSON: Storage's answers when one signed upload URL is PUT twice
//                                                             (the reservation is purged afterwards)
// Every account is synthetic (@example.invalid); nothing leaves the machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// SC-3.exif: what a stored JPEG says about itself, read independently of the app: the size in its start-of-frame segment
// (an upright portrait is taller than wide) and the marker of every segment before the scan (0xe1 would be Exif or XMP).
function jpegFacts(bytes) {
  const markers = [];
  let at = 2;
  let size = null;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    markers.push(marker.toString(16));
    if (marker === 0xda) break;
    if (!size && marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      size = { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return { size, markers };
}

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const API = 'http://127.0.0.1:60121';
const BENCH = '20000000-0000-4000-8000-000000000001';
const DB_BENCH = '20000000-0000-4000-8000-000000000009';
const ZONE = 'Asia/Kolkata';

const [command, dir, credsFile] = process.argv.slice(2);
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_sc3exif_replay"') || !config.includes('port = 60121'))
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

async function finishedWorkout(creds, name, sets, { daysAgo = 0, exerciseId = BENCH } = {}) {
  const token = await signIn(creds);
  const exercise = (await call(`/rest/v1/exercises?id=eq.${exerciseId}&select=*`, { token }))[0];
  const loadBasis = exercise.load_basis;
  const start = new Date(Date.now() - daysAgo * 86_400_000 - (sets.length + 1) * 120_000);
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
              id: exerciseId,
              version: exercise.version,
              name: exercise.name,
              type: 'resistance',
              loadBasis,
              multiplier: exercise.multiplier,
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
      endedAt: new Date(start.getTime() + (sets.length + 1) * 120_000).toISOString(),
      notes: '',
    }),
  );
  process.stdout.write(
    `${JSON.stringify({ sessionId: id, sets: sets.length, daysAgo, loadBasis })}\n`,
  );
}

const DB = 'supabase_db_fitlog_sc3exif_replay';
const sql = (text) =>
  execFileSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'],
    {
      input: text,
      encoding: 'utf8',
    },
  );
const daysBack = (n) => localDate(new Date(Date.now() - n * 86_400_000));

const commands = {
  async a42(creds) {
    const have = await call(`/rest/v1/workout_sessions?owner_id=eq.${creds.id}&select=name`, {
      admin: true,
    });
    const once = (name, ...args) =>
      have.some((h) => h.name === name) ? null : finishedWorkout(creds, name, ...args);
    await once('Old heavy bench', [[3, 95, 'working']], { daysAgo: 7 });
    await once('Baseline bench', [[8, 80, 'working']], { daysAgo: 5 });
    // The server refuses a Bench set logged per hand (its snapshot must keep the exercise's basis), so the wrong-basis set
    // is a per-hand exercise of the same movement: 55 kg per hand, which a total-basis goal must never count as 110.
    await once('Per-hand bench', [[3, 55, 'working']], { daysAgo: 3, exerciseId: DB_BENCH });
    await once('Late bench', [[3, 100, 'working']], { daysAgo: 1 });
  },
  async 'deadline-goal'(creds) {
    const token = await signIn(creds);
    const sessions = await call(
      `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&name=eq.Baseline%20bench&select=id`,
      { admin: true },
    );
    const set = (
      await call(
        `/rest/v1/performed_sets?session_id=eq.${sessions[0].id}&select=id,performed_at,load_kg`,
        { admin: true },
      )
    )[0];
    const id = randomUUID();
    const goal = {
      name: 'Bench by deadline',
      type: 'strength',
      metric: 'max_load',
      exerciseId: BENCH,
      exerciseVersion: 1,
      loadBasis: 'total',
      fixedLoadKg: null,
      baseline: Number(set.load_kg),
      baselineSetId: set.id,
      baselineCutoff: set.performed_at,
      startDate: daysBack(10),
      deadline: daysBack(2),
      target: 100,
      rangeMin: null,
      rangeMax: null,
      status: 'active',
      notes: '',
    };
    process.stdout.write(
      `${JSON.stringify(await apply(token, operation(creds.id, 'goal.save', id, 0, goal)))}\n`,
    );
  },
  async schedule(creds) {
    const token = await signIn(creds);
    const programme = (
      await call(
        `/rest/v1/programmes?owner_id=eq.${creds.id}&select=id,version,days&order=version.desc&limit=1`,
        {
          admin: true,
        },
      )
    )[0];
    const day = programme.days[0];
    const saved = programme.days[0].weekdays.length
      ? 'weekdays already set'
      : await apply(
          token,
          operation(creds.id, 'day.save', programme.id, programme.version, {
            day: {
              id: day.id,
              name: day.name,
              notes: day.notes ?? '',
              weekdays: [0, 1, 2, 3, 4, 5, 6],
            },
          }),
        );
    const fresh = (
      await call(
        `/rest/v1/programmes?id=eq.${programme.id}&select=version&order=version.desc&limit=1`,
        {
          admin: true,
        },
      )
    )[0];
    await call('/rest/v1/rpc/schedule_programme_v1', {
      token,
      body: {
        p_id: programme.id,
        p_version: fresh.version,
        p_effective: daysBack(0),
        p_timezone: ZONE,
      },
    });
    process.stdout.write(
      `${JSON.stringify({ programme: programme.id, saved, from: daysBack(0) })}\n`,
    );
  },
  async notice(creds) {
    const id = randomUUID();
    const exportId = randomUUID();
    if (!/^[0-9a-f-]{36}$/.test(creds.id)) throw new Error('bad id');
    process.stdout.write(
      sql(
        `insert into public.notifications(id, owner_id, kind, destination, params, dedupe_key) values ('${id}', '${creds.id}', 'export_ready', 'account/export/${exportId}', '{}', 'sc3-journey:${id}') returning id;`,
      ),
    );
  },
  async notifications(creds) {
    const rows = await call(
      `/rest/v1/notifications?owner_id=eq.${creds.id}&select=id,kind,read_at,revision`,
      { admin: true },
    );
    process.stdout.write(`${JSON.stringify(rows)}\n`);
  },
  // What Storage answers when the same signed upload URL is sent twice (a retry after a PUT whose reply was lost). The
  // reservation is purged afterwards, so it holds no space.
  async 'dup-put'(creds) {
    const token = await signIn(creds);
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const reserved = await call('/rest/v1/rpc/upload_intent_v1', {
      token,
      body: {
        p_operation_id: randomUUID(),
        p_bytes: bytes.length,
        p_content_type: 'image/jpeg',
        p_purpose: 'progress_photo',
        p_variant: 'original',
      },
    });
    const edge = (action) =>
      call('/functions/v1/personal-image-url-v1', {
        token,
        body: { action, assetId: reserved.assetId },
      });
    const { signedPath } = await edge('upload');
    const answers = [];
    for (const attempt of [1, 2]) {
      const res = await fetch(`${API}${signedPath}`, {
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg' },
        body: bytes,
      });
      answers.push({ attempt, status: res.status, body: (await res.text()).slice(0, 200) });
    }
    await edge('purge');
    process.stdout.write(`${JSON.stringify(answers, null, 2)}\n`);
  },
  // SC-3.exif: write one stored object to a file so its pixels can be read back: object <dir> <creds> <object_path> <out file>
  async object(creds) {
    const [path, out] = [process.argv[5], process.argv[6]];
    if (!path?.startsWith(`${creds.id}/`) || !out)
      throw new Error('object: an own object path and an out file are required');
    const res = await fetch(`${API}/storage/v1/object/personal-images/${path}`, {
      headers: {
        apikey: status.SERVICE_ROLE_KEY,
        Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
      },
    });
    if (!res.ok) throw new Error(`object: storage answered ${res.status}`);
    writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  },
  async photos(creds) {
    const rows = await call(
      `/rest/v1/progress_photos?owner_id=eq.${creds.id}&select=id,asset_id,taken_on,view,caption,deleted_at,assets!progress_photos_asset_id_fkey(object_path,status,bytes)`,
      { admin: true },
    );
    const out = [];
    for (const r of rows) {
      const res = await fetch(`${API}/storage/v1/object/personal-images/${r.assets.object_path}`, {
        headers: {
          apikey: status.SERVICE_ROLE_KEY,
          Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
        },
      });
      const bytes = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      out.push({
        ...r,
        stored: bytes
          ? {
              size: bytes.length,
              jpeg: bytes[0] === 0xff && bytes[1] === 0xd8,
              exif: bytes.includes('Exif'),
              gps: bytes.includes('GPS'),
              photoshop: bytes.includes('Photoshop'),
              ...jpegFacts(bytes),
            }
          : { status: res.status },
      });
    }
    process.stdout.write(`${JSON.stringify(out)}\n`);
  },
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
