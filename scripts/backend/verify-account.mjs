import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  database,
  exec,
  execError,
  okData,
  refused,
  rows,
  scalar,
  seedMember,
  serviceRpc,
} from './account-harness.mjs';
import { runAccountJobs, storageApi } from './account-worker.mjs';
import { runFoodSuite } from './food-harness.mjs';
import { createGym } from './gym-fixtures.mjs';
import { invokedDirectly, LOCAL_API_URL } from './local-stack.mjs';
import { activeMember } from './plans-harness.mjs';

// MB-7, the deletion graph (003 3.3) and the personal export (PRD 22.3; AC30, AC05 export part). Runs only on a disposable
// replay (pnpm backend:test:replay:account): its gap probe alters a table inside a rolled-back transaction and its gym-claim
// probe leases queued gym jobs, neither of which may touch the shared stack. Every account is synthetic and removed afterwards.

/** Foreign keys from tables other than the member's own to profiles: only the gym link and the offboarding marker remain. */
const PROFILE_REFERENCES_KEPT = [
  'gym_members.linked_user_id',
  'private.gym_lifecycle_state.offboarded_by',
];

async function graph({ h, check, ids, gyms, db }) {
  await check('every profile has a member actor row, and onboarding creates one', async () => {
    const member = await activeMember(h, 'actor', ids);
    assert.deepEqual(
      rows(db, `select kind, erased_at from private.actors where id = '${member.id}'`),
      [{ kind: 'member', erased_at: null }],
    );
    assert.equal(
      scalar(
        db,
        `select count(*) from public.profiles p where not exists (select 1 from private.actors a where a.id = p.id and a.kind = 'member')`,
      ),
      0,
    );
  });

  await check(
    'actor references on gym and job records point at private.actors with RESTRICT; only the gym link and the offboarding marker still reference profiles',
    async () => {
      const kept = rows(
        db,
        `select c.conrelid::regclass::text || '.' || a.attname as ref, c.confdeltype as action
           from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
          where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.conrelid::regclass::text not in (
            select unnest(array['exercises','programmes','workout_sessions','foods','meal_items','nutrition_targets','body_entries',
              'goals','mutation_outcomes','workout_revisions','consent_events','programme_revisions','food_revisions','recipes',
              'recipe_revisions','food_favourites','body_entry_revisions','goal_revisions','assets','progress_photos',
              'notifications','private.push_outbox','private.account_exports','private.account_job_operations',
              'private.gym_programme_copies',
              'private.push_tokens','private.push_deliveries',
              'private.ai_analyses','private.ai_outputs','private.ai_proposals','private.ai_confirmations',
              'private.pro_grants','private.store_purchases','private.ai_allowance_events'])) order by 1`,
      );
      assert.deepEqual(
        kept.map((row) => row.ref),
        PROFILE_REFERENCES_KEPT,
      );
      assert.ok(
        kept.every((row) => row.action === 'n'),
        'both are SET NULL',
      );
      const actorRefs = rows(
        db,
        `select c.conrelid::regclass::text as tbl, c.confdeltype as action from pg_constraint c
          where c.contype = 'f' and c.confrelid = 'private.actors'::regclass`,
      );
      assert.equal(
        actorRefs.length,
        53,
        "the 40 actor references already on main (MB-7's 27, 11 added by G18.api and G19.api, 2 by G20.api), plus five G21.api offer references (template and version authors, offer recipient and sender, event actor), six G22.api ones (challenge creator and closer, opt-in events, referral recorder and corrections, member command replays) and two G18.join ones (the requester and the deciding staff of a join request)",
      );
      assert.ok(
        actorRefs.every((row) => row.action === 'r'),
        'every actor reference is RESTRICT',
      );
      for (const table of [
        'gym_audit',
        'gym_commands',
        'gym_roles',
        'gym_payments',
        'private.jobs',
        'private.account_erasures',
        'private.account_export_downloads',
      ])
        assert.ok(
          actorRefs.some((row) => row.tbl === table),
          `${table} references private.actors`,
        );
    },
  );

  await check(
    'an erased actor is never active and can never onboard again, whatever a stale profile says',
    async () => {
      const member = await activeMember(h, 'erased', ids);
      const before = await h.call('/rest/v1/profiles?select=id', { token: member.token });
      assert.deepEqual(before.data, [{ id: member.id }]);
      exec(db, `update private.actors set erased_at = now() where id = '${member.id}'`);
      const read = await h.call('/rest/v1/profiles?select=id', { token: member.token });
      assert.deepEqual(
        read.data,
        [],
        'member_active is false once erased_at is set, so RLS hides the profile',
      );
      // A fresh account whose id is already erased (a restore bringing the auth user back) cannot activate.
      const fresh = await h.confirmedAccount('erased-fresh');
      ids.push(fresh.id);
      exec(
        db,
        `insert into private.actors(id, kind, erased_at) values ('${fresh.id}', 'member', now())`,
      );
      const token = await h.token(fresh);
      const notices = await h.call('/rest/v1/notice_versions?select=notice,version');
      const version = (notice) => notices.data.find((row) => row.notice === notice).version;
      const done = await h.rpc(
        'complete_onboarding_v1',
        {
          p_name: 'MB-7 erased',
          p_dob: '1990-05-01',
          p_timezone: 'Asia/Kolkata',
          p_locale: 'en',
          p_terms: version('terms'),
          p_privacy: version('privacy'),
        },
        token,
      );
      assert.equal(done.status, 403, JSON.stringify(done.data));
      assert.equal(done.data.code, '42501');
      assert.match(String(done.data.message), /Account unavailable/);
      assert.equal(scalar(db, `select count(*) from public.profiles where id = '${fresh.id}'`), 0);
      // Test cleanup only: these two accounts are removed by the harness, which needs them unerased.
      exec(
        db,
        `update private.actors set erased_at = null where id in ('${member.id}', '${fresh.id}')`,
      );
    },
  );

  await check(
    'a gym owner with audit, command and role rows can lose their profile; the gym records keep the actor id',
    async () => {
      const owner = await activeMember(h, 'gym-owner', ids);
      const gymId = await createGym(h, owner, gyms);
      const audits = scalar(
        db,
        `select count(*) from public.gym_audit where gym_id = '${gymId}' and actor_id = '${owner.id}'`,
      );
      assert.ok(audits > 0, 'the gym fixture wrote audit rows');
      // Inside a rolled-back transaction: the profile delete is not blocked by any gym or job reference.
      const out = execError(
        db,
        `begin; update public.gym_roles set revoked_at = now(), revoked_by = user_id where false;
         delete from public.consent_events where false;
         delete from public.profiles where id = '${owner.id}';
         do $$ begin if (select count(*) from public.gym_audit where gym_id = '${gymId}' and actor_id = '${owner.id}') <> ${audits}
           then raise exception 'audit rows changed'; end if; end $$;
         rollback;`,
      );
      assert.equal(out, null, out ?? '');
    },
  );
}

/**
 * PRD 22.3's export list and the personal entities of PRD 21.2, each mapped to the registry entities that hold it today.
 * FoodAnalysis/Candidate/Correction (raw AI analysis) has no table until AI-3; the catalogue sweep (gaps) catches it then.
 */
const PRD_EXPORT_LIST = {
  'User/Identity': ['account', 'identities'],
  'Profile/Preferences': ['profile'],
  'consent events': ['consent_events'],
  'Exercise/ExerciseVersion (custom)': ['exercises'],
  'plans: Programme/PlanDay/Prescription': [
    'programmes',
    'programme_revisions',
    'programme_schedules',
  ],
  ScheduleOccurrence: ['schedule_occurrences'],
  'sets and history: Session/SessionExercise, Set/SetRevision': [
    'workout_sessions',
    'performed_sets',
    'workout_revisions',
  ],
  'Food/FoodSource/Serving (custom)': ['foods', 'food_revisions', 'food_favourites'],
  'Recipe/RecipeVersion/Ingredient': ['recipes', 'recipe_revisions'],
  'confirmed meals: Meal/MealItem': ['meal_items'],
  'NutritionTarget/Version': ['nutrition_targets'],
  'body: BodyField/BodyEntry/Photo': ['body_entries', 'body_entry_revisions', 'progress_photos'],
  'goals: Goal/GoalRevision': ['goals', 'goal_revisions'],
  'Asset (private assets)': ['assets'],
  'notification inbox': ['notifications'],
  // G21.api: where each accepted gym programme came from (the copy itself is in programmes). The member's own record, so exported.
  'gym programme provenance': ['gym_programme_copies'],
  // AI-3: the member's own AI food requests, what the model answered, the proposals with their corrections and what was added.
  'AI food records': ['ai_analyses', 'ai_outputs', 'ai_proposals', 'ai_confirmations'],
  // G15.api: the member's own Pro access, their subscription as the store last reported it, and the daily AI counts.
  'Pro access and AI allowance': ['pro_grants', 'store_purchases', 'ai_allowance_events'],
};
const WORKER = 'mb7-verify-worker';

function aiRecordSql(memberId) {
  const [job, analysis, dispatch, candidate] = [1, 2, 3, 4].map(() => randomUUID());
  return `insert into private.jobs(id, kind, scope, user_id, requested_by, status)
      values ('${job}', 'ai.food_analysis', 'user', '${memberId}', '${memberId}', 'succeeded');
    insert into private.ai_analyses(id, owner_id, job_id, operation_id, request_hash, kind, input_text, meal_date, category, timezone, status, usage_day, dispatch_id, allowance, deadline)
      values ('${analysis}', '${memberId}', '${job}', '${randomUUID()}', 'export-test', 'text', 'export test meal', current_date, 'lunch', 'Asia/Kolkata', 'ready', current_date, '${dispatch}', 'consumed', now());
    insert into private.ai_outputs(analysis_id, owner_id, dispatch_id, raw, model, prompt_version)
      values ('${analysis}', '${memberId}', '${dispatch}', '{}', 'test', 'test');
    insert into private.ai_proposals(analysis_id, version, owner_id, origin, candidates)
      values ('${analysis}', 1, '${memberId}', 'model', '[]');
    insert into private.ai_confirmations(analysis_id, candidate_id, owner_id, meal_item_id, corrected, operation_id)
      values ('${analysis}', '${candidate}', '${memberId}', '${randomUUID()}', false, '${randomUUID()}');`;
}

/** G15.api: a Pro grant, a store subscription and one analysis's allowance, as the operator, the store and AI-3 would leave. */
function proRecordSql(memberId) {
  const analysis = randomUUID();
  return `insert into private.pro_grants(user_id, action, expires_at, reason, operator_label)
      values ('${memberId}', 'grant', now() + interval '1 day', 'export fixture', 'verify');
    insert into private.store_purchases(provider, purchase_id, owner_id, state, expires_at, as_of)
      values ('standin', 'export-${analysis}', '${memberId}', 'active', now() + interval '1 day', now());
    insert into private.ai_allowance_events(owner_id, analysis_id, kind, usage_day, event)
      values ('${memberId}', '${analysis}', 'text', current_date, 'reserve');`;
}

async function exportChecks({ h, check, ids, db, target }) {
  const a = await activeMember(h, 'export-a', ids);
  const b = await activeMember(h, 'export-b', ids);
  const seeded = await seedMember(h, a, target);
  const theirs = await seedMember(h, b, target);
  // G21.api: one provenance row for each seeded programme, as accepting a gym offer would leave (the copy itself is the programme).
  for (const [member, ids] of [
    [a, seeded],
    [b, theirs],
  ])
    assert.equal(
      db.psql([
        '-c',
        `insert into private.gym_programme_copies(offer_id, owner_id, programme_id, gym_id, gym_name, template_id, template_name, template_version) values ('${randomUUID()}', '${member.id}', '${ids.programmeId}', '${randomUUID()}', 'Export test gym', '${randomUUID()}', 'Export test template', 1)`,
      ]).status,
      0,
      'a provenance row is seeded',
    );
  for (const member of [a, b])
    assert.equal(
      db.psql(['-v', 'ON_ERROR_STOP=1', '-c', proRecordSql(member.id)]).status,
      0,
      'the Pro records are seeded',
    );
  // AI-3: one finished analysis each, with its raw answer, proposal and confirmation, as a confirmed meal would leave.
  for (const member of [a, b])
    assert.equal(
      db.psql(['-v', 'ON_ERROR_STOP=1', '-c', aiRecordSql(member.id)]).status,
      0,
      'the AI records are seeded',
    );
  const run = () => runAccountJobs(h.call, { worker: WORKER, kinds: ['account.export'] });
  let exportId;
  let job;

  await check(
    'the registry classifies every table that refers to an account (catalogue sweep)',
    async () => {
      const gaps = okData(await serviceRpc(h, 'personal_entity_gaps_v1', {}), 'gaps');
      assert.deepEqual(gaps, []);
      const registry = rows(
        db,
        'select entity, disposition, erase, owner_column from private.personal_entities',
      );
      const exported = registry.filter((e) => e.disposition === 'export').map((e) => e.entity);
      for (const [what, entities] of Object.entries(PRD_EXPORT_LIST))
        for (const entity of entities)
          assert.ok(exported.includes(entity), `${what}: ${entity} is exported`);
      assert.deepEqual(
        exported.filter((e) => !Object.values(PRD_EXPORT_LIST).flat().includes(e)),
        [],
        'every exported entity is on the list',
      );
      // Every relation a member's erasure must empty is either exported or excluded with a reason.
      assert.ok(
        registry.every((e) => e.erase === 'keep' || e.erase === 'set_null' || e.owner_column),
        'owner column',
      );
      // The sweep can fail: inside one rolled-back transaction, a new table that refers to profiles is reported, and so is a
      // registered owner column that no longer exists.
      const probe = db.psql(
        ['-qAt'],
        `begin;
       create table public.mb7_gap_probe(id uuid primary key, owner_id uuid references public.profiles(id));
       alter table public.goals rename column owner_id to owner_id_gone;
       select relation || ' | ' || why from private.personal_entity_gaps();
       rollback;`,
      );
      assert.equal(probe.status, 0, probe.stderr);
      assert.match(probe.stdout, /^public\.mb7_gap_probe \| .*references public\.profiles/m);
      assert.match(probe.stdout, /^public\.goals \| registered owner column owner_id is missing$/m);
      assert.deepEqual(
        okData(await serviceRpc(h, 'personal_entity_gaps_v1', {}), 'gaps after rollback'),
        [],
      );
    },
  );

  await check(
    'an export request queues one job due within 24 hours; a repeat or a second request returns it; another kind of operation ID is refused',
    async () => {
      const op = randomUUID();
      job = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: op }, a.token),
        'request',
      );
      assert.equal(job.status, 'queued');
      const due = Date.parse(job.dueBy) - Date.parse(job.requestedAt);
      assert.equal(due, 24 * 3_600_000, 'due exactly 24 hours after the request');
      assert.equal(
        okData(await h.rpc('account_export_request_v1', { p_operation_id: op }, a.token), 'replay')
          .jobId,
        job.jobId,
      );
      const secondOp = randomUUID();
      assert.equal(
        okData(
          await h.rpc('account_export_request_v1', { p_operation_id: secondOp }, a.token),
          'second',
        ).jobId,
        job.jobId,
        'one active export per account',
      );
      // The second request's ID is kept with the job, so replaying it later never queues another export.
      assert.equal(
        scalar(
          db,
          `select job_id from private.account_job_operations where operation_id = '${secondOp}'`,
        ),
        job.jobId,
      );
      refused(
        await h.rpc('account_export_request_v1', { p_operation_id: secondOp }, b.token),
        409,
        'PT409',
        "b reuses a's second id",
      );
      refused(
        await h.rpc('account_export_request_v1', { p_operation_id: op }, b.token),
        409,
        'PT409',
        "b reuses a's operation id",
      );
      refused(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }),
        401,
        null,
        'anon',
      );
    },
  );

  await check(
    'the worker builds the bundle before the deadline; the manifest lists every exported registry entity with row counts that equal the database',
    async () => {
      const results = await run();
      const mine = results.find((r) => r.jobId === job.jobId);
      assert.equal(mine?.status, 'succeeded', JSON.stringify(results));
      exportId = mine.exportId;
      const list = okData(await h.rpc('account_exports_v1', {}, a.token), 'list');
      const view = list.find((x) => x.jobId === job.jobId);
      assert.equal(view.status, 'succeeded');
      assert.equal(view.exportId, exportId);
      assert.ok(Date.parse(view.updatedAt) <= Date.parse(view.dueBy), 'ready within 24 hours');
      const got = okData(
        await h.rpc('account_export_get_v1', { p_export: exportId }, a.token),
        'get',
      );
      const { manifest } = got;
      const registry = rows(
        db,
        `select entity, relation, owner_column from private.personal_entities where disposition = 'export' order by entity`,
      );
      assert.deepEqual(
        manifest.entities.map((e) => e.entity),
        registry.map((e) => e.entity),
      );
      for (const e of registry) {
        // The export-ready notice is written after the bundle, so the bundle holds the notices before it.
        const before = e.entity === 'notifications' ? ` and created_at < '${got.createdAt}'` : '';
        const count = scalar(
          db,
          `select count(*) from ${e.relation} where ${e.owner_column} = '${a.id}'${before}`,
        );
        const listed = manifest.entities.find((x) => x.entity === e.entity);
        assert.equal(listed.rows, Number(count), `${e.entity} rows`);
      }
      for (const entity of Object.values(PRD_EXPORT_LIST)
        .flat()
        .filter(
          (e) =>
            ![
              'schedule_occurrences',
              'programme_schedules',
              'workout_revisions',
              'notifications',
            ].includes(e),
        ))
        assert.ok(
          manifest.entities.find((x) => x.entity === entity).rows > 0,
          `${entity} was seeded and exported`,
        );
      assert.equal(manifest.schemaVersion, 1);
      assert.equal(manifest.timezone, a.timezone);
      assert.equal(manifest.units.stored.mass, 'kg');
      assert.ok(
        manifest.excluded.every((x) => x.reason.length >= 10),
        'every exclusion has a reason',
      );
      assert.deepEqual(
        manifest.assets.map((x) => x.assetId),
        [seeded.assetId],
      );
      assert.equal(
        Date.parse(got.expiresAt) - Date.parse(got.createdAt),
        48 * 3_600_000,
        'link lasts 48 hours',
      );
    },
  );

  await check(
    "every file downloads with its manifest checksum, carries only the member's own rows, and never another member's ids",
    async () => {
      const got = okData(
        await h.rpc('account_export_get_v1', { p_export: exportId }, a.token),
        'get',
      );
      const theirIds = Object.values(theirs).concat([b.id]);
      for (const listed of got.manifest.entities) {
        const file = okData(
          await h.rpc(
            'account_export_file_v1',
            { p_export: exportId, p_file: listed.file },
            a.token,
          ),
          listed.file,
        );
        assert.equal(file.sha256, listed.sha256, `${listed.file} checksum`);
        const text = JSON.stringify(file.content);
        for (const id of theirIds)
          assert.ok(!text.includes(id), `${listed.file} holds none of b's ids`);
        if (listed.file === 'assets.json')
          for (const key of ['operation_id', 'request_hash', 'object_path'])
            assert.ok(!text.includes(`"${key}"`), key);
        // The sign-in records carry exactly the listed columns: no password hash, token or provider data.
        const keys = {
          'account.json': [
            'created_at',
            'email',
            'email_confirmed_at',
            'id',
            'last_sign_in_at',
            'phone',
            'phone_confirmed_at',
          ],
          'identities.json': ['created_at', 'last_sign_in_at', 'provider', 'updated_at'],
        }[listed.file];
        if (keys) {
          assert.ok(file.content.length > 0, listed.file);
          for (const row of file.content)
            assert.deepEqual(Object.keys(row).sort(), keys, listed.file);
        }
      }
      // The rows the member made are in the files, found by the ids the seeding returned (not through the registry).
      const files = {};
      for (const name of [
        'exercises.json',
        'workout_sessions.json',
        'foods.json',
        'recipes.json',
        'body_entries.json',
        'goals.json',
        'progress_photos.json',
        'nutrition_targets.json',
      ])
        files[name] = JSON.stringify(
          okData(
            await h.rpc('account_export_file_v1', { p_export: exportId, p_file: name }, a.token),
            name,
          ).content,
        );
      for (const [name, id] of [
        ['exercises.json', seeded.exerciseId],
        ['workout_sessions.json', seeded.sessionId],
        ['foods.json', seeded.foodId],
        ['recipes.json', seeded.recipeId],
        ['body_entries.json', seeded.bodyId],
        ['goals.json', seeded.goalId],
        ['progress_photos.json', seeded.photoId],
        ['nutrition_targets.json', seeded.targetId],
      ])
        assert.ok(files[name].includes(id), `${name} holds ${id}`);
      const manifest = okData(
        await h.rpc(
          'account_export_file_v1',
          { p_export: exportId, p_file: 'manifest.json' },
          a.token,
        ),
        'manifest',
      );
      assert.equal(manifest.content.accountId, a.id);
      assert.ok(
        scalar(
          db,
          `select count(*) from private.account_export_downloads where export_id = '${exportId}' and owner_id = '${a.id}'`,
        ) >=
          got.manifest.entities.length + 1,
        'every download is audited',
      );
      refused(
        await h.rpc('account_export_file_v1', { p_export: exportId, p_file: '../x' }, a.token),
        404,
        'PT404',
        'unknown file',
      );
    },
  );

  await check(
    'another member and anon get nothing; the member gets an export-ready notice that points at the export',
    async () => {
      refused(
        await h.rpc('account_export_get_v1', { p_export: exportId }, b.token),
        404,
        'PT404',
        'b get',
      );
      refused(
        await h.rpc(
          'account_export_file_v1',
          { p_export: exportId, p_file: 'profile.json' },
          b.token,
        ),
        404,
        'PT404',
        'b file',
      );
      assert.equal(
        (await h.rpc('account_export_get_v1', { p_export: exportId })).ok,
        false,
        'anon',
      );
      const inbox = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox');
      assert.deepEqual(
        inbox.items.map((n) => [n.kind, n.destination]),
        [['export_ready', `account/export/${exportId}`]],
      );
      assert.equal(okData(await h.rpc('notifications_v1', {}, b.token), 'b inbox').items.length, 0);
    },
  );

  await check(
    'after 48 hours the link is gone (410) and a new export can be requested and built',
    async () => {
      exec(
        db,
        `update private.account_exports set created_at = created_at - interval '49 hours', expires_at = expires_at - interval '49 hours' where id = '${exportId}'`,
      );
      refused(
        await h.rpc(
          'account_export_file_v1',
          { p_export: exportId, p_file: 'profile.json' },
          a.token,
        ),
        410,
        'PT410',
        'expired',
      );
      assert.equal(
        okData(await h.rpc('account_export_get_v1', { p_export: exportId }, a.token), 'get').status,
        'expired',
      );
      // The next claim drops the expired bundle's files.
      await run();
      assert.equal(
        scalar(db, `select files::text from private.account_exports where id = '${exportId}'`),
        '{}',
      );
      const again = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, a.token),
        'regenerate',
      );
      assert.notEqual(again.jobId, job.jobId);
      const results = await run();
      const fresh = results.find((r) => r.jobId === again.jobId);
      assert.equal(fresh?.status, 'succeeded');
      // The expired bundle keeps its manifest for the audit but no longer holds any personal file.
      assert.equal(
        scalar(db, `select files::text from private.account_exports where id = '${exportId}'`),
        '{}',
      );
      assert.notEqual(
        scalar(db, `select manifest::text from private.account_exports where id = '${exportId}'`),
        '{}',
      );
      // The new bundle carries the first export's notice, without its internal dedupe key.
      const notices = okData(
        await h.rpc(
          'account_export_file_v1',
          { p_export: fresh.exportId, p_file: 'notifications.json' },
          a.token,
        ),
        'notices',
      );
      assert.equal(notices.content.length, 1);
      assert.ok(!('dedupe_key' in notices.content[0]));
    },
  );

  await check(
    'an export queued for an account that has since asked for deletion builds nothing and is cancelled',
    async () => {
      const d = await activeMember(h, 'export-unavailable', ids);
      const queued = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, d.token),
        'request',
      );
      exec(db, `update public.profiles set status = 'deletion_pending' where id = '${d.id}'`);
      try {
        const results = await run();
        assert.deepEqual(
          results.find((r) => r.jobId === queued.jobId),
          { jobId: queued.jobId, status: 'cancelled' },
        );
        assert.deepEqual(
          rows(
            db,
            `select status, last_error_code from private.jobs where id = '${queued.jobId}'`,
          )[0],
          {
            status: 'cancelled',
            last_error_code: 'ACCOUNT_UNAVAILABLE',
          },
        );
        assert.equal(
          scalar(db, `select count(*) from private.account_exports where owner_id = '${d.id}'`),
          0,
        );
        assert.equal(
          scalar(db, `select count(*) from public.notifications where owner_id = '${d.id}'`),
          0,
        );
      } finally {
        exec(db, `update public.profiles set status = 'active' where id = '${d.id}'`);
      }
    },
  );

  await check(
    'an export that keeps failing ends failed, tells the member, and a missed 24-hour deadline raises one operator alert',
    async () => {
      const c = await activeMember(h, 'export-fail', ids);
      const queued = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, c.token),
        'request',
      );
      // First in line for the claim below, whatever else is queued on the replay.
      exec(
        db,
        `update private.jobs set max_attempts = 1, run_after = now() - interval '1 day' where id = '${queued.jobId}'`,
      );
      const [claimed] = okData(
        await serviceRpc(h, 'account_job_claim_v1', {
          p_worker: WORKER,
          p_kinds: ['account.export'],
          p_limit: 1,
        }),
        'claim',
      );
      assert.equal(claimed.id, queued.jobId);
      okData(
        await serviceRpc(h, 'account_job_failed_v1', {
          p_job: claimed.id,
          p_worker: WORKER,
          p_error_code: 'BUILD_FAILED',
        }),
        'fail',
      );
      assert.equal(
        scalar(db, `select status from private.jobs where id = '${queued.jobId}'`),
        'failed',
      );
      const inbox = okData(await h.rpc('notifications_v1', {}, c.token), 'inbox');
      // The failed notice opens the export list (there is no bundle to open).
      assert.deepEqual(
        inbox.items.map((n) => [n.kind, n.destination]),
        [['export_failed', 'account/exports']],
      );
      exec(
        db,
        `update private.jobs set deadline = now() - interval '1 minute' where id = '${queued.jobId}'`,
      );
      const late = okData(await serviceRpc(h, 'account_lifecycle_overdue_v1', {}), 'overdue');
      assert.ok(late.some((x) => x.jobId === queued.jobId));
      okData(await serviceRpc(h, 'account_lifecycle_overdue_v1', {}), 'overdue again');
      assert.equal(
        scalar(
          db,
          `select count(*) from private.ops_alerts where job_id = '${queued.jobId}' and kind = 'deadline_missed'`,
        ),
        1,
      );
      for (const name of [
        'account_job_claim_v1',
        'account_export_run_v1',
        'account_lifecycle_overdue_v1',
        'personal_entity_gaps_v1',
      ])
        assert.equal((await h.rpc(name, {}, c.token)).ok, false, `${name} is not a member's`);
    },
  );

  // Both claims are kind-filtered: the gym claim never leases, expires or fails an account job, and the account claim never
  // takes a gym job. None of ours is left behind.
  await check(
    'the gym claim never takes an account job, and the account claim never takes a gym job',
    async () => {
      const e = await activeMember(h, 'export-gym-claim', ids);
      const queued = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, e.token),
        'request',
      );
      exec(
        db,
        `update private.jobs set deadline = now() - interval '1 minute' where id = '${queued.jobId}'`,
      );
      const gymClaim = okData(
        await serviceRpc(h, 'job_claim_v1', {
          p_worker: 'mb7-gym-probe',
          p_limit: 50,
          p_lease_seconds: 5,
        }),
        'gym claim',
      );
      assert.ok(
        gymClaim.every((j) => !j.kind.startsWith('account.')),
        JSON.stringify(gymClaim.map((j) => j.kind)),
      );
      assert.equal(
        scalar(db, `select status from private.jobs where id = '${queued.jobId}'`),
        'queued',
        'not failed by the gym deadline sweep',
      );
      exec(
        db,
        `update private.jobs set deadline = now() + interval '1 day' where id = '${queued.jobId}'`,
      );
      const first = (await run()).find((r) => r.jobId === queued.jobId);
      assert.equal(first?.status, 'succeeded');
      // A newer bundle replaces the older one's files at once, even before the older one expires.
      const second = okData(
        await h.rpc('account_export_request_v1', { p_operation_id: randomUUID() }, e.token),
        'second request',
      );
      assert.equal((await run()).find((r) => r.jobId === second.jobId)?.status, 'succeeded');
      assert.equal(
        scalar(
          db,
          `select files::text from private.account_exports where id = '${first.exportId}'`,
        ),
        '{}',
      );
      assert.notEqual(
        scalar(
          db,
          `select files::text from private.account_exports where job_id = '${second.jobId}'`,
        ),
        '{}',
      );
      refused(
        await serviceRpc(h, 'account_job_claim_v1', {
          p_worker: WORKER,
          p_kinds: ['gym.export'],
          p_limit: 1,
        }),
        400,
        '22023',
        'gym kind',
      );
      assert.equal(
        scalar(
          db,
          `select count(*) from private.jobs where kind like 'account.%' and status in ('queued', 'running') and user_id in ('${a.id}', '${b.id}')`,
        ),
        0,
      );
    },
  );
  await storageApi(h.call).deletePrefix('personal-images', a.id);
  await storageApi(h.call).deletePrefix('personal-images', b.id);
}

async function suite(context) {
  const db = database(context.options, context.target);
  if (db.apiUrl === LOCAL_API_URL)
    throw new Error(
      'verify-account probes the catalogue and the gym claim, so it runs only on a disposable replay: pnpm backend:test:replay:account',
    );
  await graph({ ...context, db });
  await exportChecks({ ...context, db });
}

export const main = (options) => runFoodSuite('account', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
