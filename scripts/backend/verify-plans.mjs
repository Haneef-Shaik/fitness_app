import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  adminRows,
  apply,
  applyOk,
  applyRefused,
  buildProgramme,
  code,
  exerciseDraft,
  GLOBAL_BENCH,
  message,
  operation,
  prescriptionDraft,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-2 box 1 and the RLS half of box 4 (PRD 4.1, 6.1, 6.2): custom exercise versions and programme, day and prescription
// create, edit, order and archive, each with a base revision; archived items stay findable; and no member, anonymous caller
// or gym staff account reads or writes another member's plans. Every account is synthetic and removed afterwards.

export async function suite({ h, check, ids, gyms }) {
  const own = (member, table, query = '') =>
    h.call(`/rest/v1/${table}?${query}`, { token: member?.token });
  const a = await activeMember(h, 'plans-a', ids);
  const b = await activeMember(h, 'plans-b', ids);
  const search = (member, args = {}) => h.rpc('search_exercises_v1', args, member.token);
  const programmes = (member, args = {}) => h.rpc('list_programmes_v1', args, member.token);
  const exerciseRows = async (member, id) =>
    (await own(member, 'exercises', `id=eq.${id}&order=version`)).data;
  const programmeRow = async (member, id) =>
    (await own(member, 'programmes', `id=eq.${id}`)).data[0];

  // ---------------------------------------------------------------- exercises
  const exerciseId = randomUUID();
  let exerciseRevision = 0;
  await check('a custom exercise is created as version 1, private to its owner', async () => {
    const op = operation(a, 'exercise.save', exerciseId, 0, {
      exercise: exerciseDraft(exerciseId),
    });
    const out = await applyOk(h, a, op);
    assert.deepEqual(out, { id: exerciseId, revision: 1 });
    exerciseRevision = out.revision;
    const rows = await exerciseRows(a, exerciseId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].owner_id, a.id);
    assert.equal(rows[0].version, 1);
    assert.deepEqual(rows[0].primary_muscles, ['Chest']);
    assert.deepEqual(await exerciseRows(b, exerciseId), [], 'another member reads nothing');
  });
  await check(
    'replaying a create returns the original outcome and a changed replay is refused',
    async () => {
      const id = randomUUID();
      const op = operation(a, 'exercise.save', id, 0, {
        exercise: exerciseDraft(id, { name: 'Replay press' }),
      });
      const first = await applyOk(h, a, op);
      assert.deepEqual(await applyOk(h, a, op), first);
      assert.equal((await exerciseRows(a, id)).length, 1, 'one row, not two');
      const changed = {
        ...op,
        payload: { exercise: exerciseDraft(id, { name: 'Different input' }) },
      };
      await applyRefused(h, a, changed, '22023', 'a reused operation id with other input');
    },
  );
  await check(
    'an edit creates the next version and leaves the older version untouched',
    async () => {
      const out = await applyOk(
        h,
        a,
        operation(a, 'exercise.save', exerciseId, exerciseRevision, {
          exercise: exerciseDraft(exerciseId, {
            name: 'MB-2 custom press (renamed)',
            primaryMuscles: ['Shoulders'],
          }),
        }),
      );
      assert.deepEqual(out, { id: exerciseId, revision: 2 });
      exerciseRevision = 2;
      const rows = await exerciseRows(a, exerciseId);
      assert.deepEqual(
        rows.map((row) => [row.version, row.name, row.primary_muscles[0]]),
        [
          [1, 'MB-2 custom press', 'Chest'],
          [2, 'MB-2 custom press (renamed)', 'Shoulders'],
        ],
      );
    },
  );
  await check(
    'a stale base revision on an exercise edit conflicts and creates nothing',
    async () => {
      await applyRefused(
        h,
        a,
        operation(a, 'exercise.save', exerciseId, 1, {
          exercise: exerciseDraft(exerciseId, { name: 'Stale' }),
        }),
        '40001',
        'exercise.save with a stale base',
      );
      assert.equal((await exerciseRows(a, exerciseId)).length, 2);
      await applyRefused(
        h,
        a,
        operation(a, 'exercise.save', exerciseId, 5, { exercise: exerciseDraft(exerciseId) }),
        '40001',
        'exercise.save with a base ahead of the latest version',
      );
    },
  );
  await check(
    'changing the logging basis is a new version too, and earlier versions keep theirs',
    async () => {
      const out = await applyOk(
        h,
        a,
        operation(a, 'exercise.save', exerciseId, exerciseRevision, {
          exercise: exerciseDraft(exerciseId, { type: 'timed', loadBasis: 'none', multiplier: 1 }),
        }),
      );
      assert.equal(out.revision, 3);
      exerciseRevision = 3;
      const rows = await exerciseRows(a, exerciseId);
      assert.deepEqual(
        rows.map((row) => [row.version, row.logging_type, row.load_basis]),
        [
          [1, 'resistance', 'total'],
          [2, 'resistance', 'total'],
          [3, 'timed', 'none'],
        ],
      );
    },
  );
  await check('invalid exercise data is refused and writes nothing', async () => {
    const bad = [
      ['empty name', { name: '   ' }],
      ['no primary muscle', { primaryMuscles: [] }],
      ['multiplier 3', { multiplier: 3 }],
      ['unknown type', { type: 'swimming' }],
      ['unknown load basis', { loadBasis: 'heavy' }],
      ['empty equipment', { equipment: '' }],
      ['name over 100 characters', { name: 'x'.repeat(101) }],
      ['instructions over 2000 characters', { instructions: 'x'.repeat(2001) }],
    ];
    for (const [why, patch] of bad) {
      const id = randomUUID();
      await applyRefused(
        h,
        a,
        operation(a, 'exercise.save', id, 0, { exercise: exerciseDraft(id, patch) }),
        '22023',
        why,
      );
      assert.deepEqual(await exerciseRows(a, id), [], `${why} wrote a row`);
    }
    const id = randomUUID();
    const mismatch = operation(a, 'exercise.save', id, 0, {
      exercise: exerciseDraft(randomUUID()),
    });
    await applyRefused(h, a, mismatch, '22023', 'an entity id that differs from the exercise id');
  });
  await check(
    'a new exercise cannot reuse a catalogue id or another member exercise id',
    async () => {
      for (const taken of [GLOBAL_BENCH, exerciseId]) {
        const out = await applyRefused(
          h,
          b,
          operation(b, 'exercise.save', taken, 0, { exercise: exerciseDraft(taken) }),
          '40001',
          `creating an exercise with the existing id ${taken}`,
        );
        assert.match(message(out), /already exists/i);
      }
      assert.equal((await exerciseRows(a, exerciseId)).length, 3, "A's versions are unchanged");
    },
  );
  await check(
    'catalogue exercises are read-only and a foreign exercise looks missing',
    async () => {
      const edit = (member, id, base) =>
        operation(member, 'exercise.save', id, base, { exercise: exerciseDraft(id) });
      await applyRefused(h, a, edit(a, GLOBAL_BENCH, 1), '42501', 'editing a catalogue exercise');
      const foreign = await applyRefused(
        h,
        b,
        edit(b, exerciseId, 3),
        '42501',
        "editing A's exercise as B",
      );
      assert.match(message(foreign), /not found/i);
      await applyRefused(
        h,
        a,
        operation(a, 'exercise.archive', GLOBAL_BENCH, 1, { archived: true }),
        '42501',
        'archiving a catalogue exercise',
      );
      await applyRefused(
        h,
        b,
        operation(b, 'exercise.archive', exerciseId, 3, { archived: true }),
        '42501',
        "archiving A's exercise as B",
      );
      assert.equal((await exerciseRows(a, exerciseId)).length, 3);
      assert.ok((await exerciseRows(a, exerciseId)).every((row) => row.archived === false));
    },
  );
  await check(
    'the direct insert path cannot add a version to an exercise id that is not the caller own',
    async () => {
      const row = (id, version, owner = b.id) => ({
        id,
        version,
        owner_id: owner,
        name: 'Direct',
        logging_type: 'resistance',
        load_basis: 'total',
        multiplier: 1,
        equipment: 'Barbell',
        primary_muscles: ['Chest'],
        instructions: 'x',
      });
      const insert = (member, body) =>
        h.call('/rest/v1/exercises', { method: 'POST', token: member.token, body });
      assert.equal(
        (await insert(b, row(exerciseId, 4))).ok,
        false,
        "B adds a version to A's exercise",
      );
      assert.equal(
        (await insert(b, row(GLOBAL_BENCH, 2))).ok,
        false,
        'B adds a version to a catalogue exercise',
      );
      assert.equal(
        (await insert(b, row(randomUUID(), 1, a.id))).ok,
        false,
        'B inserts a row owned by A',
      );
      assert.equal(
        (await insert(b, row(randomUUID(), 3))).ok,
        false,
        'a first version must be version 1',
      );
      const direct = randomUUID();
      assert.equal(
        (await insert(b, row(direct, 1))).ok,
        true,
        'the screen path still creates version 1',
      );
      assert.equal((await insert(b, row(direct, 3))).ok, false, 'a version cannot skip ahead');
      assert.equal((await insert(b, row(direct, 2))).ok, true, 'the next version is accepted');
      assert.equal((await exerciseRows(a, exerciseId)).length, 3, "A's versions are unchanged");
      assert.equal((await exerciseRows(a, GLOBAL_BENCH)).length, 1, 'the catalogue is unchanged');
    },
  );
  await check(
    'archived exercises are not offered by default but stay findable and readable',
    async () => {
      await applyOk(
        h,
        a,
        operation(a, 'exercise.archive', exerciseId, exerciseRevision, { archived: true }),
      );
      const rows = await exerciseRows(a, exerciseId);
      assert.ok(
        rows.every((row) => row.archived === true),
        'every version is archived',
      );
      const names = (out) => out.data.map((row) => row.id);
      assert.equal(names(await search(a, { p_query: 'mb2 press' })).includes(exerciseId), false);
      assert.equal(
        names(await search(a, { p_query: 'mb2 press', p_archived: 'include' })).includes(
          exerciseId,
        ),
        true,
      );
      const only = await search(a, { p_archived: 'only' });
      assert.ok(only.data.length >= 1 && only.data.every((row) => row.archived === true));
      assert.ok(names(only).includes(exerciseId));
      assert.equal(names(await search(b, { p_archived: 'include' })).includes(exerciseId), false);
    },
  );
  await check(
    'an archived exercise cannot be edited until restored, and a stale archive conflicts',
    async () => {
      await applyRefused(
        h,
        a,
        operation(a, 'exercise.save', exerciseId, exerciseRevision, {
          exercise: exerciseDraft(exerciseId),
        }),
        '22023',
        'editing an archived exercise',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'exercise.archive', exerciseId, exerciseRevision - 1, { archived: false }),
        '40001',
        'restoring with a stale base',
      );
      await applyOk(
        h,
        a,
        operation(a, 'exercise.archive', exerciseId, exerciseRevision, { archived: false }),
      );
      assert.ok((await exerciseRows(a, exerciseId)).every((row) => row.archived === false));
      const edited = await applyOk(
        h,
        a,
        operation(a, 'exercise.save', exerciseId, exerciseRevision, {
          exercise: exerciseDraft(exerciseId, { name: 'Restored press' }),
        }),
      );
      assert.equal(edited.revision, 4);
      exerciseRevision = 4;
    },
  );
  await check(
    'direct archive writes are closed: archiving goes through the command with its base revision',
    async () => {
      const out = await h.call(`/rest/v1/exercises?id=eq.${exerciseId}`, {
        method: 'PATCH',
        token: a.token,
        body: { archived: true },
      });
      assert.ok([401, 403].includes(out.status), brief(out));
      assert.ok((await exerciseRows(a, exerciseId)).every((row) => row.archived === false));
    },
  );
  await check(
    'search matches names and aliases case-insensitively and combines filters with AND',
    async () => {
      const ids = (out) => out.data.map((row) => row.id);
      assert.equal(ids(await search(a, { p_query: 'BARBELL BENCH' })).includes(GLOBAL_BENCH), true);
      assert.equal(
        ids(await search(a, { p_query: 'mB2 pReSs' })).includes(exerciseId),
        true,
        'alias match',
      );
      const both = await search(a, { p_equipment: 'Barbell', p_muscle: 'Chest' });
      assert.ok(both.data.length >= 1);
      assert.ok(
        both.data.every(
          (row) => row.equipment === 'Barbell' && row.primaryMuscles.includes('Chest'),
        ),
      );
      assert.equal(
        ids(
          await search(a, { p_query: 'press', p_equipment: 'Cable machine', p_muscle: 'Chest' }),
        ).includes(GLOBAL_BENCH),
        false,
      );
      assert.equal(
        (await search(a, { p_query: '%' })).data.length,
        0,
        'a percent sign is a literal character',
      );
      assert.equal(
        (await search(a, { p_query: '_' })).data.length,
        0,
        'an underscore is a literal character',
      );
      const mine = await search(a, { p_scope: 'mine' });
      assert.ok(mine.data.every((row) => row.ownerId === a.id) && mine.data.length >= 1);
      const catalogue = await search(a, { p_scope: 'catalogue' });
      assert.ok(catalogue.data.every((row) => row.ownerId === null) && catalogue.data.length >= 10);
      const latest = (await search(a, { p_query: 'restored press' })).data;
      assert.equal(latest.length, 1);
      assert.equal(latest[0].version, 4, 'only the latest version of an exercise is listed');
      assert.equal(
        (await search(a, { p_query: 'x'.repeat(101) })).ok,
        false,
        'search text is at most 100 characters',
      );
      assert.equal((await search(a, { p_archived: 'sometimes' })).ok, false);
      assert.equal((await search(a, { p_limit: 0 })).ok, false);
      assert.ok((await search(a, { p_limit: 2 })).data.length <= 2);
    },
  );

  // --------------------------------------------------------------- programmes
  const programmeId = randomUUID();
  const dayId = randomUUID();
  const day2Id = randomUUID();
  const rx1 = randomUUID();
  const rx2 = randomUUID();
  const rx3 = randomUUID();
  const forgedId = randomUUID();
  let rev = 0;
  const edit = (kind, payload, base = rev, member = a, entity = programmeId) =>
    operation(member, kind, entity, base, payload);
  const step = async (kind, payload) => {
    const out = await applyOk(h, a, edit(kind, payload));
    assert.equal(out.id, programmeId);
    assert.equal(out.revision, rev + 1, `${kind} advances the revision by one`);
    rev = out.revision;
    return out;
  };
  const current = async () =>
    (await programmeRow(a, programmeId)) ?? assert.fail('programme missing');
  const days = async () => (await current()).days;

  await check(
    'a programme is created as a draft at revision 1 and replays to the same outcome',
    async () => {
      const op = edit(
        'programme.create',
        { programme: { id: programmeId, name: 'MB-2 Push', description: 'Plan' } },
        0,
      );
      const first = await applyOk(h, a, op);
      assert.deepEqual(first, { id: programmeId, revision: 1 });
      assert.deepEqual(await applyOk(h, a, op), first);
      rev = 1;
      const row = await current();
      assert.deepEqual([row.version, row.days, row.archived, row.current], [1, [], false, false]);
      await applyRefused(
        h,
        a,
        edit(
          'programme.create',
          { programme: { id: programmeId, name: 'Again', description: '' } },
          0,
        ),
        '40001',
        'creating a programme id that exists',
      );
      await applyRefused(
        h,
        a,
        edit(
          'programme.create',
          { programme: { id: randomUUID(), name: '  ', description: '' } },
          0,
        ),
        '22023',
        'an empty programme name',
      );
    },
  );
  await check(
    'a day is added, edited and ordered, and each change advances the revision',
    async () => {
      await step('day.save', {
        day: { id: dayId, name: 'Chest day', notes: 'Heavy', weekdays: [1, 4] },
      });
      await step('day.save', {
        day: { id: day2Id, name: 'Back day', notes: '', weekdays: [2] },
        position: 0,
      });
      assert.deepEqual(
        (await days()).map((d) => d.name),
        ['Back day', 'Chest day'],
      );
      await step('day.save', {
        day: { id: dayId, name: 'Chest day (heavy)', notes: 'Heavy', weekdays: [1] },
      });
      assert.deepEqual(
        (await days()).map((d) => [d.name, d.weekdays]),
        [
          ['Back day', [2]],
          ['Chest day (heavy)', [1]],
        ],
      );
      await step('day.move', { dayId, position: 0 });
      assert.deepEqual(
        (await days()).map((d) => d.id),
        [dayId, day2Id],
      );
      await applyRefused(
        h,
        a,
        edit('day.move', { dayId, position: 2 }),
        '22023',
        'a day position past the end',
      );
      await applyRefused(
        h,
        a,
        edit('day.move', { dayId: randomUUID(), position: 0 }),
        '22023',
        'moving an unknown day',
      );
    },
  );
  await check('invalid days are refused and change nothing', async () => {
    const before = await current();
    const day = (patch) => ({
      day: { id: randomUUID(), name: 'Bad', notes: '', weekdays: [], ...patch },
    });
    for (const [why, patch] of [
      ['empty name', { name: '' }],
      ['weekday 7', { weekdays: [7] }],
      ['weekday -1', { weekdays: [-1] }],
      ['duplicate weekdays', { weekdays: [1, 1] }],
      ['non-integer weekday', { weekdays: [1.5] }],
      ['notes over 2000 characters', { notes: 'x'.repeat(2001) }],
    ])
      await applyRefused(h, a, edit('day.save', day(patch)), '22023', why);
    const after = await current();
    assert.equal(after.version, before.version);
    assert.deepEqual(after.days, before.days);
  });
  await check(
    'a prescription snapshots the exercise on the server and can repeat an exercise in one day',
    async () => {
      await step('prescription.save', {
        dayId,
        prescription: prescriptionDraft(rx1, GLOBAL_BENCH),
      });
      await step('prescription.save', {
        dayId,
        prescription: prescriptionDraft(rx2, exerciseId, 4, {
          sets: 4,
          repsMin: 5,
          repsMax: 5,
          loadKg: 20,
        }),
      });
      await step('prescription.save', {
        dayId,
        prescription: prescriptionDraft(rx3, GLOBAL_BENCH, 1, { sets: 2 }),
      });
      const day = (await days()).find((d) => d.id === dayId);
      assert.deepEqual(
        day.exercises.map((p) => p.id),
        [rx1, rx2, rx3],
      );
      assert.equal(day.exercises[0].exercise.id, GLOBAL_BENCH);
      assert.equal(day.exercises[2].exercise.id, GLOBAL_BENCH, 'the same exercise twice');
      const own4 = day.exercises[1].exercise;
      assert.deepEqual(
        [own4.id, own4.version, own4.name, own4.primaryMuscles, own4.ownerId],
        [exerciseId, 4, 'Restored press', ['Chest'], a.id],
      );
      const forged = await applyOk(
        h,
        a,
        edit('prescription.save', {
          dayId,
          prescription: {
            ...prescriptionDraft(forgedId, GLOBAL_BENCH),
            exercise: { id: GLOBAL_BENCH, version: 1, primaryMuscles: ['Forged'] },
          },
        }),
      );
      rev = forged.revision;
      const stored = (await days()).find((d) => d.id === dayId).exercises.at(-1).exercise;
      assert.deepEqual(
        stored.primaryMuscles,
        ['Chest'],
        'a client-supplied exercise snapshot is ignored',
      );
    },
  );
  await check(
    'a prescription must name an exercise the member can use, and cannot add an archived one',
    async () => {
      const add = (member, exercise, version) =>
        edit('prescription.save', {
          dayId,
          prescription: prescriptionDraft(randomUUID(), exercise, version),
        });
      await applyRefused(h, a, add(a, randomUUID(), 1), '22023', 'an unknown exercise');
      await applyRefused(h, a, add(a, GLOBAL_BENCH, 9), '22023', 'an unknown exercise version');
      const bId = randomUUID();
      await applyOk(h, b, operation(b, 'exercise.save', bId, 0, { exercise: exerciseDraft(bId) }));
      await applyRefused(h, a, add(a, bId, 1), '22023', "another member's private exercise");
      const archived = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'exercise.save', archived, 0, { exercise: exerciseDraft(archived) }),
      );
      await applyOk(h, a, operation(a, 'exercise.archive', archived, 1, { archived: true }));
      await applyRefused(h, a, add(a, archived, 1), '22023', 'adding an archived exercise');
    },
  );
  await check('prescription ranges are enforced', async () => {
    const bad = [
      ['0 sets', { sets: 0 }],
      ['51 sets', { sets: 51 }],
      ['0 reps minimum', { repsMin: 0 }],
      ['reps minimum above maximum', { repsMin: 12, repsMax: 8 }],
      ['reps over 1000', { repsMax: 1001 }],
      ['rest over 3600', { restSeconds: 3601 }],
      ['negative rest', { restSeconds: -1 }],
      ['negative load', { loadKg: -1 }],
      ['load over 2000', { loadKg: 2001 }],
      ['zero distance', { distanceMetres: 0 }],
    ];
    for (const [why, patch] of bad)
      await applyRefused(
        h,
        a,
        edit('prescription.save', {
          dayId,
          prescription: prescriptionDraft(randomUUID(), GLOBAL_BENCH, 1, patch),
        }),
        '22023',
        why,
      );
    const edges = prescriptionDraft(randomUUID(), GLOBAL_BENCH, 1, {
      sets: 50,
      repsMin: 1,
      repsMax: 1000,
      restSeconds: 3600,
      loadKg: 2000,
    });
    const out = await applyOk(h, a, edit('prescription.save', { dayId, prescription: edges }));
    rev = out.revision;
    await step('prescription.remove', { dayId, prescriptionId: edges.id });
  });
  await check('a prescription is edited in place, ordered, and removed', async () => {
    await step('prescription.save', {
      dayId,
      prescription: prescriptionDraft(rx1, GLOBAL_BENCH, 1, {
        sets: 5,
        repsMin: 3,
        repsMax: 5,
        loadKg: 100,
      }),
    });
    const first = (await days()).find((d) => d.id === dayId).exercises[0];
    assert.deepEqual(
      [first.id, first.sets, first.repsMin, first.repsMax, first.loadKg],
      [rx1, 5, 3, 5, 100],
    );
    await step('prescription.move', { dayId, prescriptionId: rx3, position: 0 });
    assert.deepEqual(
      (await days()).find((d) => d.id === dayId).exercises.map((p) => p.id),
      [rx3, rx1, rx2, forgedId],
    );
    await applyRefused(
      h,
      a,
      edit('prescription.move', { dayId, prescriptionId: rx3, position: 4 }),
      '22023',
      'a position past the end',
    );
    await applyRefused(
      h,
      a,
      edit('prescription.move', { dayId, prescriptionId: randomUUID(), position: 0 }),
      '22023',
      'an unknown prescription',
    );
    await step('prescription.remove', { dayId, prescriptionId: rx3 });
    assert.deepEqual(
      (await days()).find((d) => d.id === dayId).exercises.map((p) => p.id),
      [rx1, rx2, forgedId],
    );
    await applyRefused(
      h,
      a,
      edit('prescription.remove', { dayId, prescriptionId: rx3 }),
      '22023',
      'removing it twice',
    );
  });
  await check(
    'every programme command refuses a stale base revision and leaves the programme as it was',
    async () => {
      const before = await current();
      const stale = before.version - 1;
      const commands = [
        ['programme.update', { name: 'Stale rename' }],
        ['day.save', { day: { id: randomUUID(), name: 'Stale', notes: '', weekdays: [] } }],
        ['day.move', { dayId, position: 1 }],
        ['day.remove', { dayId: day2Id }],
        [
          'prescription.save',
          { dayId, prescription: prescriptionDraft(randomUUID(), GLOBAL_BENCH) },
        ],
        ['prescription.move', { dayId, prescriptionId: rx2, position: 0 }],
        ['prescription.remove', { dayId, prescriptionId: rx2 }],
        ['programme.archive', {}],
        ['programme.restore', {}],
      ];
      for (const [kind, payload] of commands)
        await applyRefused(h, a, edit(kind, payload, stale), '40001', `${kind} with a stale base`);
      const after = await current();
      assert.equal(after.version, before.version);
      assert.deepEqual(after.days, before.days);
      assert.equal(after.name, before.name);
    },
  );
  await check(
    'a base revision ahead of the programme is refused as well, and so is a create with a base',
    async () => {
      const before = await current();
      const ahead = before.version + 1;
      for (const [kind, payload] of [
        ['programme.update', { name: 'Ahead rename' }],
        ['day.move', { dayId, position: 1 }],
        ['prescription.remove', { dayId, prescriptionId: rx2 }],
        ['programme.archive', {}],
      ])
        await applyRefused(h, a, edit(kind, payload, ahead), '40001', `${kind} with a base ahead`);
      const fresh = randomUUID();
      await applyRefused(
        h,
        a,
        edit(
          'programme.create',
          { programme: { id: fresh, name: 'With a base', description: '' } },
          1,
          a,
          fresh,
        ),
        '22023',
        'programme.create with a base revision',
      );
      assert.deepEqual((await own(a, 'programmes', `id=eq.${fresh}`)).data, []);
      assert.equal((await current()).version, before.version);
    },
  );
  await check(
    'replaying an applied edit returns its outcome, another member cannot replay it, and a prescription id is used once',
    async () => {
      const newDay = randomUUID();
      const op = edit('day.save', {
        day: { id: newDay, name: 'Replay day', notes: '', weekdays: [] },
      });
      const first = await applyOk(h, a, op);
      rev = first.revision;
      assert.deepEqual(await applyOk(h, a, op), first, 'the second send returns the first outcome');
      assert.equal((await current()).version, first.revision, 'and does not edit again');
      const foreign = { ...operation(b, 'day.save', programmeId, first.revision - 1, op.payload) };
      const stolen = await applyRefused(
        h,
        b,
        { ...foreign, id: op.id },
        '22023',
        "replaying A's operation id",
      );
      assert.doesNotMatch(JSON.stringify(stolen.data ?? {}), new RegExp(newDay));
      await step('day.remove', { dayId: newDay });
      const reused = await applyRefused(
        h,
        a,
        edit('prescription.save', {
          dayId: day2Id,
          prescription: prescriptionDraft(rx1, GLOBAL_BENCH),
        }),
        '22023',
        'a prescription id used in another day',
      );
      assert.match(message(reused), /already used/i);
    },
  );
  await check(
    'a prescription whose exercise was archived later can still be edited in place',
    async () => {
      const id = randomUUID();
      await applyOk(h, a, operation(a, 'exercise.save', id, 0, { exercise: exerciseDraft(id) }));
      const rxId = randomUUID();
      await step('prescription.save', { dayId, prescription: prescriptionDraft(rxId, id, 1) });
      await applyOk(h, a, operation(a, 'exercise.archive', id, 1, { archived: true }));
      await step('prescription.save', {
        dayId,
        prescription: prescriptionDraft(rxId, id, 1, { sets: 7 }),
      });
      const stored = (await days())
        .find((d) => d.id === dayId)
        .exercises.find((p) => p.id === rxId);
      assert.equal(stored.sets, 7);
      await step('prescription.remove', { dayId, prescriptionId: rxId });
    },
  );
  await check(
    'another member cannot read or change a programme, whatever the base revision',
    async () => {
      const attempts = [
        ['programme.update', { name: 'Stolen' }],
        ['day.save', { day: { id: randomUUID(), name: 'Injected', notes: '', weekdays: [] } }],
        ['day.move', { dayId, position: 1 }],
        ['day.remove', { dayId }],
        [
          'prescription.save',
          { dayId, prescription: prescriptionDraft(randomUUID(), GLOBAL_BENCH) },
        ],
        ['prescription.move', { dayId, prescriptionId: rx1, position: 1 }],
        ['prescription.remove', { dayId, prescriptionId: rx1 }],
        ['programme.archive', {}],
      ];
      const before = await current();
      for (const [kind, payload] of attempts) {
        const out = await applyRefused(
          h,
          b,
          edit(kind, payload, rev, b),
          '42501',
          `${kind} as another member`,
        );
        assert.match(message(out), /not found/i);
      }
      const stolen = await applyRefused(
        h,
        b,
        edit(
          'programme.create',
          { programme: { id: programmeId, name: 'Mine now', description: '' } },
          0,
          b,
        ),
        '40001',
        "creating a programme with A's id",
      );
      assert.match(message(stolen), /already exists/i);
      const after = await current();
      assert.equal(after.version, before.version);
      assert.deepEqual(after.days, before.days);
      assert.equal(after.name, before.name);
      assert.deepEqual((await own(b, 'programmes', `id=eq.${programmeId}`)).data, []);
    },
  );
  await check(
    'days can be removed, and the removed day stays in the programme history',
    async () => {
      const before = await current();
      await step('day.remove', { dayId: day2Id });
      assert.deepEqual(
        (await days()).map((d) => d.id),
        [dayId],
      );
      await applyRefused(
        h,
        a,
        edit('day.remove', { dayId: day2Id }),
        '22023',
        'removing a day twice',
      );
      const history = await own(
        a,
        'programme_revisions',
        `programme_id=eq.${programmeId}&order=version`,
      );
      assert.equal(history.ok, true, brief(history));
      assert.deepEqual(
        history.data.map((row) => row.version),
        Array.from({ length: rev }, (_, i) => i + 1),
        'one snapshot per revision',
      );
      const old = history.data.find((row) => row.version === before.version);
      assert.deepEqual(
        old.snapshot.days.map((d) => d.id).sort(),
        [dayId, day2Id].sort(),
        'the removed day is findable',
      );
      assert.deepEqual(
        (await own(b, 'programme_revisions', `programme_id=eq.${programmeId}`)).data,
        [],
      );
      const write = await h.call('/rest/v1/programme_revisions', {
        method: 'POST',
        token: a.token,
        body: { owner_id: a.id, programme_id: programmeId, version: 99, snapshot: {} },
      });
      assert.equal(write.ok, false, 'revisions are written by the server only');
    },
  );
  await check(
    'programme details and the current programme are set with the base revision',
    async () => {
      await step('programme.update', { name: 'MB-2 Push (v2)', description: 'Updated' });
      const row = await current();
      assert.deepEqual(
        [row.name, row.description, row.current],
        ['MB-2 Push (v2)', 'Updated', false],
      );
      await step('programme.update', { current: true });
      assert.equal((await current()).current, true);
      const other = await buildProgramme(h, a, { name: 'MB-2 other' });
      await applyOk(
        h,
        a,
        operation(a, 'programme.update', other.programmeId, other.revision, { current: true }),
      );
      assert.equal((await current()).current, false, 'one current programme at a time');
      assert.equal((await programmeRow(a, other.programmeId)).current, true);
      await applyRefused(h, a, edit('programme.update', { name: '' }), '22023', 'an empty name');
      await applyRefused(
        h,
        a,
        edit('programme.update', { name: 'x'.repeat(101) }),
        '22023',
        'a name over 100 characters',
      );
    },
  );
  await check(
    'archiving keeps the programme findable, blocks edits, and restoring makes it editable, not current',
    async () => {
      await step('programme.update', { current: true });
      await step('programme.archive', {});
      const row = await current();
      assert.deepEqual([row.archived, row.current], [true, false]);
      const listed = (out) => out.data.map((p) => p.id);
      assert.equal(listed(await programmes(a)).includes(programmeId), false, 'hidden by default');
      assert.equal(
        listed(await programmes(a, { p_archived: 'include' })).includes(programmeId),
        true,
      );
      const only = await programmes(a, { p_archived: 'only' });
      assert.ok(only.data.length >= 1 && only.data.every((p) => p.archived));
      assert.equal(listed(only).includes(programmeId), true);
      assert.equal(
        listed(await programmes(b, { p_archived: 'include' })).includes(programmeId),
        false,
      );
      assert.equal((await programmes(a, { p_archived: 'sometimes' })).ok, false);
      for (const [kind, payload] of [
        ['programme.update', { name: 'Edit while archived' }],
        ['day.save', { day: { id: randomUUID(), name: 'Late', notes: '', weekdays: [] } }],
        [
          'prescription.save',
          { dayId, prescription: prescriptionDraft(randomUUID(), GLOBAL_BENCH) },
        ],
        ['programme.archive', {}],
      ])
        await applyRefused(h, a, edit(kind, payload), '22023', `${kind} on an archived programme`);
      await step('programme.restore', {});
      const restored = await current();
      assert.deepEqual([restored.archived, restored.current], [false, false]);
      await applyRefused(
        h,
        a,
        edit('programme.restore', {}),
        '22023',
        'restoring a programme that is not archived',
      );
      await step('day.save', {
        day: { id: randomUUID(), name: 'After restore', notes: '', weekdays: [] },
      });
    },
  );
  await check(
    'programme.save still saves a whole programme but cannot archive or restore one',
    async () => {
      const id = randomUUID();
      const day = { id: randomUUID(), name: 'Whole', notes: '', exercises: [], weekdays: [] };
      const saved = await applyOk(
        h,
        a,
        operation(a, 'programme.save', id, 0, {
          programme: {
            id,
            name: 'Whole save',
            description: '',
            days: [day],
            archived: false,
            current: false,
            createdAt: new Date().toISOString(),
          },
        }),
      );
      assert.deepEqual(saved, { id, revision: 1 });
      const withArchive = (archived) =>
        operation(a, 'programme.save', id, 1, {
          programme: {
            id,
            name: 'Whole save',
            description: '',
            days: [day],
            archived,
            current: false,
            createdAt: new Date().toISOString(),
          },
        });
      await applyRefused(h, a, withArchive(true), '22023', 'archiving through programme.save');
      assert.equal((await programmeRow(a, id)).archived, false);
      const created = operation(a, 'programme.save', randomUUID(), 0, {});
      created.payload = {
        programme: {
          id: created.entityId,
          name: 'Born archived',
          description: '',
          days: [],
          archived: true,
          current: false,
          createdAt: new Date().toISOString(),
        },
      };
      await applyRefused(
        h,
        a,
        created,
        '22023',
        'creating an archived programme through programme.save',
      );
      const ok = await applyOk(h, a, withArchive(false));
      assert.equal(ok.revision, 2);
    },
  );
  await check('unknown operation kinds and malformed envelopes are refused', async () => {
    await applyRefused(h, a, edit('programme.explode', {}), '22023', 'an unknown kind');
    const noBase = { ...edit('day.move', { dayId, position: 0 }), baseRevision: null };
    assert.equal((await apply(h, a, noBase)).ok, false);
    const wrongOwner = { ...edit('day.move', { dayId, position: 0 }), ownerId: b.id };
    assert.equal((await apply(h, a, wrongOwner)).ok, false);
  });
  await check('the list RPC returns the programme with its days for its owner only', async () => {
    const mine = (await programmes(a, { p_archived: 'include' })).data.find(
      (p) => p.id === programmeId,
    );
    assert.ok(mine);
    assert.deepEqual(Object.keys(mine).sort(), [
      'archived',
      'createdAt',
      'current',
      'days',
      'description',
      'id',
      'name',
      'updatedAt',
      'version',
    ]);
    assert.equal(mine.version, rev);
    assert.equal(
      (await programmes(b, { p_archived: 'include' })).data.some((p) => p.id === programmeId),
      false,
    );
    assert.ok(
      [401, 403].includes((await h.rpc('list_programmes_v1', {}, undefined)).status),
      'anonymous callers are refused',
    );
  });

  // ------------------------------------------------------- cross-user and staff
  await check('another member and an anonymous caller read none of the plan tables', async () => {
    for (const table of [
      'exercises',
      'programmes',
      'programme_schedules',
      'schedule_occurrences',
      'programme_revisions',
      'mutation_outcomes',
    ]) {
      const query = `owner_id=eq.${a.id}`;
      const asB = await own(b, table, query);
      assert.deepEqual(asB.data, [], `B reads ${table}`);
      const anon = await own(undefined, table, query);
      assert.ok(
        [401, 403].includes(anon.status) || (anon.status === 200 && anon.data.length === 0),
        `anon reads ${table}: ${brief(anon)}`,
      );
    }
    assert.ok(
      (await own(a, 'exercises', `owner_id=eq.${a.id}`)).data.length >= 1,
      'the owner reads their own rows',
    );
    assert.ok((await own(a, 'mutation_outcomes', `owner_id=eq.${a.id}`)).data.length >= 1);
  });
  await check(
    'direct writes to programmes, revisions, schedules and outcomes are closed to members',
    async () => {
      const write = (table, method, body, query = '') =>
        h.call(`/rest/v1/${table}${query}`, { method, token: a.token, body });
      assert.equal(
        (await write('programmes', 'POST', { id: randomUUID(), owner_id: a.id, name: 'Direct' }))
          .ok,
        false,
      );
      assert.equal(
        (await write('programmes', 'PATCH', { name: 'Direct edit' }, `?id=eq.${programmeId}`)).ok,
        false,
      );
      assert.equal(
        (await write('programmes', 'DELETE', undefined, `?id=eq.${programmeId}`)).ok,
        false,
      );
      // Complete rows, so a refusal can only come from the missing grant, never from a NOT NULL column.
      for (const [table, row] of [
        [
          'schedule_occurrences',
          {
            id: randomUUID(),
            owner_id: a.id,
            programme_id: programmeId,
            day_id: dayId,
            local_date: '2027-01-04',
            timezone: 'Asia/Kolkata',
          },
        ],
        [
          'programme_schedules',
          {
            programme_id: programmeId,
            owner_id: a.id,
            effective_date: '2027-01-04',
            timezone: 'Asia/Kolkata',
            programme_version: 1,
          },
        ],
        [
          'mutation_outcomes',
          {
            id: randomUUID(),
            owner_id: a.id,
            entity_id: programmeId,
            kind: 'day.move',
            result: {},
          },
        ],
      ]) {
        const out = await write(table, 'POST', row);
        assert.ok(
          [401, 403].includes(out.status) && code(out) === '42501',
          `a member inserts into ${table}: ${brief(out)}`,
        );
      }
      assert.equal((await programmeRow(a, programmeId)).name, 'MB-2 Push (v2)');
    },
  );
  await check(
    'a stored exercise version and a programme revision cannot be changed, even by the service role',
    async () => {
      const [version1] = await exerciseRows(a, exerciseId);
      const tamper = await h.call(`/rest/v1/exercises?id=eq.${exerciseId}&version=eq.1`, {
        method: 'PATCH',
        admin: true,
        body: { name: 'Tampered history' },
      });
      assert.equal(code(tamper), '42501', brief(tamper));
      assert.match(message(tamper), /immutable/i);
      assert.equal((await exerciseRows(a, exerciseId))[0].name, version1.name);
      const revisions = await adminRows(h, 'programme_revisions', `programme_id=eq.${programmeId}`);
      assert.ok(revisions.length >= 1);
      const rewrite = await h.call(`/rest/v1/programme_revisions?id=eq.${revisions[0].id}`, {
        method: 'PATCH',
        admin: true,
        body: { snapshot: {} },
      });
      assert.equal(code(rewrite), '42501', brief(rewrite));
      assert.match(message(rewrite), /append-only/i);
    },
  );
  await check(
    're-running the catalogue seed (insert ... on conflict do nothing) still skips an existing exercise',
    async () => {
      const [bench] = await adminRows(h, 'exercises', `id=eq.${GLOBAL_BENCH}&version=eq.1`);
      assert.ok(bench, 'the catalogue holds the bench press');
      const again = await h.call('/rest/v1/exercises?on_conflict=id,version', {
        method: 'POST',
        admin: true,
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: bench,
      });
      assert.ok(again.ok, brief(again));
      assert.equal(
        (await adminRows(h, 'exercises', `id=eq.${GLOBAL_BENCH}`)).length,
        1,
        'still one row',
      );
    },
  );
  await check(
    'gym staff, even of a gym the member is linked to, read none of the plan tables or exercises',
    async () => {
      const owner = await activeMember(h, 'plans-gym-owner', ids);
      const desk = await activeMember(h, 'plans-gym-desk', ids);
      const manager = await activeMember(h, 'plans-gym-manager', ids);
      const gid = randomUUID();
      gyms.push(gid);
      const created = await h.rpc(
        'gym_command_v1',
        {
          p_command: {
            id: randomUUID(),
            gymId: gid,
            ownerId: owner.id,
            kind: 'gym.create',
            payload: {
              code: `M${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
              name: 'MB-2 disposable gym',
              timezone: 'Asia/Kolkata',
            },
          },
        },
        owner.token,
      );
      assert.equal(created.ok, true, brief(created));
      for (const [user, role] of [
        [desk, 'front_desk'],
        [manager, 'manager'],
      ]) {
        const out = await h.call('/rest/v1/gym_roles', {
          method: 'POST',
          admin: true,
          body: { gym_id: gid, user_id: user.id, role },
        });
        assert.equal(out.ok, true, brief(out));
      }
      const memberId = randomUUID();
      const saved = await h.rpc(
        'gym_command_v1',
        {
          p_command: {
            id: randomUUID(),
            gymId: gid,
            ownerId: owner.id,
            kind: 'member.save',
            payload: {
              memberId,
              name: 'Linked plan member',
              ageStatus: 'adult',
              joinedOn: '2026-10-01',
              noticeVersion: 'dev',
            },
          },
        },
        owner.token,
      );
      assert.equal(saved.ok, true, brief(saved));
      const link = await h.call(`/rest/v1/gym_members?id=eq.${memberId}`, {
        method: 'PATCH',
        admin: true,
        body: { linked_user_id: a.id },
      });
      assert.equal(link.ok, true, brief(link));
      for (const staff of [owner, manager, desk]) {
        for (const table of [
          'exercises',
          'programmes',
          'programme_schedules',
          'schedule_occurrences',
          'programme_revisions',
          'mutation_outcomes',
        ]) {
          assert.deepEqual(
            (await own(staff, table, `owner_id=eq.${a.id}`)).data,
            [],
            `${staff.email} reads ${table}`,
          );
        }
        assert.equal(
          (await programmes(staff, { p_archived: 'include' })).data.some(
            (p) => p.id === programmeId,
          ),
          false,
        );
        assert.deepEqual(
          (await h.rpc('schedule_v1', { p_from: '2026-01-01', p_to: '2027-01-01' }, staff.token))
            .data,
          [],
          `${staff.email} reads the schedule`,
        );
        assert.deepEqual(
          (await h.rpc('occurrence_options_v1', {}, staff.token)).data,
          [],
          `${staff.email} reads the start options`,
        );
        assert.deepEqual(
          (await search(staff, { p_scope: 'mine' })).data,
          [],
          `${staff.email} finds no custom exercise of the member`,
        );
        for (const table of ['workout_sessions', 'performed_sets', 'workout_revisions'])
          assert.deepEqual(
            (await own(staff, table, `owner_id=eq.${a.id}`)).data,
            [],
            `${staff.email} reads ${table}`,
          );
        const stolen = await applyRefused(
          h,
          staff,
          edit('programme.update', { name: 'Staff edit' }, rev, staff),
          '42501',
          'a staff edit',
        );
        assert.match(message(stolen), /not found/i);
        const staffExercise = await applyRefused(
          h,
          staff,
          operation(staff, 'exercise.save', exerciseId, exerciseRevision, {
            exercise: exerciseDraft(exerciseId, { name: 'Staff takeover' }),
          }),
          '42501',
          "a staff edit of the member's exercise",
        );
        assert.match(message(staffExercise), /not found/i);
      }
      assert.equal((await programmeRow(a, programmeId)).name, 'MB-2 Push (v2)');
    },
  );
}

export const main = (options) => runPlanSuite('plans', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
