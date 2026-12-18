// SC-1 evidence: the server side of the emulator journeys, on the SC-1 replay only (http://127.0.0.1:60821).
//   node server.mjs member <replay dir> <creds file>          a synthetic onboarded member with one programme
//                                                             (Bench 3 x 8 at 60 kg, rest 90 s); writes the creds file (0600)
//   node server.mjs other-start <replay dir> <creds file>     "another device" starts a workout for the member
//   node server.mjs other-set <replay dir> <creds file>       "another device" logs a set into the member's active workout
//   node server.mjs other-finish <replay dir> <creds file>    "another device" finishes the member's active workout
//   node server.mjs other-edit <replay dir> <creds file>      (SC-1.review) "another device" edits the first live set of the member's
//                                                             newest workout (reps become 9): a true same-set change that moves the
//                                                             workout's and the set's revisions
//   node server.mjs sets <replay dir> <creds file>            JSON: every workout of the member with its live set count
// Every account is synthetic (@example.invalid); nothing leaves the machine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const API = 'http://127.0.0.1:60821';
const BENCH = '20000000-0000-4000-8000-000000000001';
const ZONE = 'Asia/Kolkata';

const [command, dir, credsFile] = process.argv.slice(2);
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_sc1r_replay"') || !config.includes('port = 60821'))
  throw new Error('Not the SC-1 replay; refusing');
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

const commands = {
  async member() {
    const email = `sc1-${randomUUID().slice(0, 8)}@example.invalid`;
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
  async 'other-edit'(creds) {
    const token = await signIn(creds);
    const [w] = await call(
      `/rest/v1/workout_sessions?owner_id=eq.${creds.id}&deleted_at=is.null&select=id,revision&order=started_at.desc&limit=1`,
      { admin: true },
    );
    const [row] = await call(
      `/rest/v1/performed_sets?session_id=eq.${w.id}&deleted_at=is.null&select=*&order=performed_at&limit=1`,
      { admin: true },
    );
    const op = operation(creds.id, 'set.edit', w.id, w.revision, {});
    op.payload = {
      set: {
        id: row.id,
        mutationId: row.mutation_id,
        instanceId: row.instance_id,
        reps: 9,
        loadKg: Number(row.load_kg),
        durationSeconds: row.duration_seconds,
        distanceMetres: row.distance_metres,
        rpe: row.rpe === null ? null : Number(row.rpe),
        rir: row.rir,
        type: row.set_type,
        notes: row.notes,
        performedAt: new Date(row.performed_at).toISOString(),
        deletedAt: null,
        revision: row.revision + 1,
      },
      setRevision: row.revision,
    };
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
  await commands[command](creds);
}
