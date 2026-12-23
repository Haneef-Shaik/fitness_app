import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import {
  activeMember,
  apply,
  applyOk,
  applyRefused,
  buildProgramme,
  code,
  GLOBAL_BENCH,
  localDate,
  operation,
  prescriptionDraft,
  runPlanSuite,
} from './plans-harness.mjs';

// AP-3 (PRD 24.1): the progression rules on the server. The shared vectors run through private.progression_next, a
// prescription keeps its rule through both ways of saving it, and accepting a target changes the workout's own exercises
// only: never a performed set, never the plan, once however often it is sent.

const VECTORS = join(REPO_ROOT, 'packages/domain/fixtures/progression.v1.json');
const RULE = {
  kind: 'linear',
  version: 1,
  increment: 2.5,
  step: 2.5,
  incrementUnit: 'kg',
  threshold: null,
  maxSeconds: null,
};

export async function suite({ h, check, ids, options }) {
  const db = localDatabase(
    options.projectDir
      ? { projectDir: options.projectDir, expectedApiUrl: options.expectedApiUrl }
      : {},
  );
  const sql = (text) => {
    const out = db.psql(['-At', '-f', '-'], text);
    if (out.status !== 0) throw new Error(psqlFailure(out));
    return out.stdout.trim();
  };

  const vectors = JSON.parse(readFileSync(VECTORS, 'utf8'));
  const quoted = JSON.stringify(vectors.cases);
  assert.ok(!quoted.includes('$vectors$'));
  const results = JSON.parse(
    sql(
      `select jsonb_agg(private.progression_next(c.value -> 'input') order by c.ord) ` +
        `from jsonb_array_elements($vectors$${quoted}$vectors$::jsonb) with ordinality as c(value, ord);`,
    ),
  );
  await check('progression SQL: every shared vector is answered', async () =>
    assert.equal(results.length, vectors.cases.length),
  );
  for (const [i, c] of vectors.cases.entries())
    await check(`progression SQL: ${c.name}`, async () =>
      assert.deepStrictEqual(results[i], c.expected),
    );

  await check('progression: the functions are private to the database', async () => {
    const open = sql(
      `select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       cross join unnest(array['anon','authenticated']) as r(role)
       where n.nspname = 'private' and p.proname like 'progression\\_%' and has_function_privilege(r.role, p.oid, 'execute');`,
    );
    assert.equal(open, '0');
    const total = sql(
      `select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname like 'progression\\_%';`,
    );
    assert.equal(total, '4');
  });

  const a = await activeMember(h, 'progression-a', ids);
  const b = await activeMember(h, 'progression-b', ids);
  const read = (path) => h.call(path, { token: a.token });
  const programme = async (id) => (await read(`/rest/v1/programmes?id=eq.${id}`)).data[0];

  const rxId = randomUUID();
  const plan = await buildProgramme(h, a, {
    prescriptions: [
      prescriptionDraft(rxId, GLOBAL_BENCH, 1, {
        sets: 2,
        repsMin: 5,
        repsMax: 5,
        loadKg: 60,
        progression: RULE,
      }),
    ],
  });
  const planned = await programme(plan.programmeId);
  const stored = () => planned.days[0].exercises[0];

  await check('progression: prescription.save keeps the rule', async () =>
    assert.deepStrictEqual(stored().progression, RULE),
  );

  await check('progression: a prescription with no rule is stored without the field', async () => {
    const other = await buildProgramme(h, a, {
      name: 'No rule',
      prescriptions: [prescriptionDraft(randomUUID(), GLOBAL_BENCH, 1, { progression: null })],
    });
    const row = await programme(other.programmeId);
    assert.equal('progression' in row.days[0].exercises[0], false);
  });

  let revision = plan.revision;
  for (const [why, bad] of [
    ['an unknown field', { ...RULE, extra: 1 }],
    ['an unknown kind', { ...RULE, kind: 'wave' }],
    ['another rule version', { ...RULE, version: 2 }],
    ['a zero step', { ...RULE, step: 0 }],
    ['a missing step field', (({ step: _step, ...rest }) => rest)(RULE)],
  ])
    await check(`progression: a rule with ${why} is refused`, async () => {
      await applyRefused(
        h,
        a,
        operation(a, 'prescription.save', plan.programmeId, revision, {
          dayId: plan.dayId,
          prescription: prescriptionDraft(rxId, GLOBAL_BENCH, 1, { progression: bad }),
        }),
        '22023',
        why,
      );
      assert.deepStrictEqual((await programme(plan.programmeId)).days, planned.days);
    });

  await check('progression: programme.save, the path the app uses, keeps the rule', async () => {
    const id = randomUUID();
    const rows = (await read(`/rest/v1/programmes?id=eq.${plan.programmeId}`)).data;
    const now = new Date().toISOString();
    const day = rows[0].days[0];
    const save = operation(a, 'programme.save', id, 0, {
      programme: {
        id,
        name: 'Saved whole',
        description: '',
        version: 1,
        days: [{ ...day, id: randomUUID() }],
        archived: false,
        current: false,
        createdAt: now,
        updatedAt: now,
      },
    });
    await applyOk(h, a, save);
    assert.deepStrictEqual((await programme(id)).days[0].exercises[0].progression, RULE);
    const broken = structuredClone(save);
    broken.id = randomUUID();
    broken.baseRevision = 1;
    broken.payload.programme.days[0].exercises[0].progression = { ...RULE, kind: 'wave' };
    await applyRefused(h, a, broken, '22023');
  });

  // A workout with what it was told, one logged set, and then the member's answer.
  const zone = 'Asia/Kolkata';
  const sessionId = randomUUID();
  const instanceId = randomUUID();
  const startedAt = new Date(Date.now() - 3_600_000);
  const state = {
    ruleVersion: 1,
    action: 'increase',
    reason: 'met_all',
    proposed: { loadKg: 62.5, reps: 5, durationSeconds: null },
    base: { loadKg: 60, reps: 5, durationSeconds: null },
    decision: 'pending',
    evidenceSessionIds: [randomUUID()],
    evidenceSetIds: [randomUUID()],
    amrapSetId: null,
  };
  const instance = {
    id: instanceId,
    exercise: stored().exercise,
    prescription: stored(),
    skipped: false,
    progression: state,
  };
  const workout = {
    id: sessionId,
    ownerId: a.id,
    name: 'Chest day',
    programmeId: plan.programmeId,
    dayId: plan.dayId,
    occurrenceId: null,
    status: 'in_progress',
    startedAt: startedAt.toISOString(),
    localDate: localDate(zone, startedAt),
    timezone: zone,
    sets: [],
    instances: [instance],
    pauses: [],
    notes: '',
  };
  await applyOk(h, a, operation(a, 'session.create', sessionId, 0, { session: workout }));
  const session = async () => (await read(`/rest/v1/workout_sessions?id=eq.${sessionId}`)).data[0];
  const sets = async () =>
    (await read(`/rest/v1/performed_sets?session_id=eq.${sessionId}&order=id`)).data;

  await check('progression: a workout keeps what it was told', async () =>
    assert.deepStrictEqual((await session()).instances[0].progression, state),
  );

  const commit = operation(a, 'set.commit', sessionId, (await session()).revision, {});
  commit.payload = {
    set: {
      id: randomUUID(),
      mutationId: commit.id,
      instanceId,
      reps: 4,
      loadKg: 60,
      durationSeconds: null,
      distanceMetres: null,
      rpe: null,
      rir: null,
      type: 'working',
      notes: '',
      performedAt: new Date(startedAt.getTime() + 60_000).toISOString(),
      deletedAt: null,
    },
  };
  await applyOk(h, a, commit);

  const performed = await sets();
  const accepted = {
    ...workout,
    instances: [{ ...instance, progression: { ...state, decision: 'accepted' } }],
  };
  revision = (await session()).revision;
  const accept = operation(a, 'session.update', sessionId, revision, { session: accepted });

  await check('progression: a decision with an unknown value is refused', async () => {
    const bad = operation(a, 'session.update', sessionId, revision, {
      session: {
        ...workout,
        instances: [{ ...instance, progression: { ...state, decision: 'applied' } }],
      },
    });
    await applyRefused(h, a, bad, '22023');
    assert.deepStrictEqual((await session()).instances[0].progression, state);
  });

  await check('progression: accepting writes the decision and no set and no plan', async () => {
    revision = (await applyOk(h, a, accept)).revision;
    assert.equal((await session()).instances[0].progression.decision, 'accepted');
    assert.deepStrictEqual(await sets(), performed);
    assert.deepStrictEqual((await programme(plan.programmeId)).days, planned.days);
  });

  await check('progression: the same accept sent twice applies once', async () => {
    const again = await apply(h, a, accept);
    assert.equal(again.ok, true);
    assert.equal(again.data.revision, revision);
    assert.equal((await session()).revision, revision);
    assert.deepStrictEqual(await sets(), performed);
  });

  await check('progression: an answer against a stale workout is refused', async () => {
    const stale = operation(a, 'session.update', sessionId, revision - 1, {
      session: {
        ...workout,
        instances: [{ ...instance, progression: { ...state, decision: 'overridden' } }],
      },
    });
    await applyRefused(h, a, stale, '40001');
    assert.equal((await session()).instances[0].progression.decision, 'accepted');
  });

  await check('progression: two different answers sent at once, exactly one wins', async () => {
    const answer = (decision) =>
      operation(a, 'session.update', sessionId, revision, {
        session: {
          ...workout,
          instances: [{ ...instance, progression: { ...state, decision } }],
        },
      });
    const both = await Promise.all([
      apply(h, a, answer('overridden')),
      apply(h, a, answer('accepted')),
    ]);
    assert.equal(both.filter((out) => out.ok).length, 1);
    assert.equal(code(both.find((out) => !out.ok)), '40001');
    revision += 1;
    assert.equal((await session()).revision, revision);
    assert.deepStrictEqual(await sets(), performed);
  });

  await check('progression: another member cannot answer for this one', async () => {
    const theirs = operation(b, 'session.update', sessionId, revision, { session: accepted });
    const out = await apply(h, b, theirs);
    assert.equal(out.ok, false);
    assert.equal((await session()).revision, revision);
    assert.deepStrictEqual(await sets(), performed);
  });
}

export const main = (options = {}) => runPlanSuite('progression', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
