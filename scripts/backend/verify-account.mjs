import assert from 'node:assert/strict';
import { createGym } from './gym-fixtures.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { activeMember, runPlanSuite } from './plans-harness.mjs';
import { database, exec, execError, rows, scalar } from './account-harness.mjs';

// MB-7, the deletion graph (003 3.3) and the personal export (PRD 22.3; AC30, AC05 export part). Runs on a disposable
// replay. Every account is synthetic and removed afterwards.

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
              'notifications','private.account_exports','private.account_export_downloads','feedback'])) order by 1`,
      );
      assert.deepEqual(
        kept.map((row) => row.ref),
        PROFILE_REFERENCES_KEPT,
      );
      assert.ok(kept.every((row) => row.action === 'n'), 'both are SET NULL');
      const actorRefs = rows(
        db,
        `select c.conrelid::regclass::text as tbl, c.confdeltype as action from pg_constraint c
          where c.contype = 'f' and c.confrelid = 'private.actors'::regclass`,
      );
      assert.equal(actorRefs.length, 25, 'the 25 actor references of 003 3.3 and later goals');
      assert.ok(actorRefs.every((row) => row.action === 'r'), 'every actor reference is RESTRICT');
      for (const table of ['gym_audit', 'gym_commands', 'gym_roles', 'gym_payments', 'private.jobs'])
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
      assert.deepEqual(read.data, [], 'member_active is false once erased_at is set, so RLS hides the profile');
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

async function suite(context) {
  const db = database(context.options, context.target);
  await graph({ ...context, db });
}

export const main = (options) => runPlanSuite('account', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
