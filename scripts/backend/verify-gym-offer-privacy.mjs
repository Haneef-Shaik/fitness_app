import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  adminCmd,
  createGym,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  revision,
} from './gym-fixtures.mjs';
import { adminPhoneAccount, sqlOn } from './g18-fixtures.mjs';
import { applyOk, localDate, operation } from './plans-harness.mjs';
import { setOp, startOp } from './logging-harness.mjs';
import { tablesHolding } from './g19-fixtures.mjs';
import {
  accept,
  decline,
  dayDraft,
  linkedAdult,
  memberOp,
  myOffer,
  myOffers,
  MEMBER_OFFER_DETAIL_KEYS,
  MEMBER_OFFER_KEYS,
  offerPreview,
  offersOf,
  progCmd,
  programmesOf,
  rxDraft,
  saveTemplate,
  sendOffer,
  SOURCE_KEYS,
  sources,
  STAFF_OFFER_KEYS,
  templateOf,
  templates,
  tablesWithRows,
} from './g21-fixtures.mjs';

// G21.api privacy: the heart of the goal (PRD 16.1, 16.2; AC09, AC26). A gym sees an offer's STATUS and nothing the member does with the copy;
// staff never read or write personal sessions, goals or measurements; the trainer role is invalid; and a linked member never reads staff-only
// or staff-typed text except through a definer function with pinned keys. Every sentinel below is planted on purpose and searched for.

const STAFF_ROUTES = [
  'gym_programme_templates_v1',
  'gym_programme_template_v1',
  'gym_offers_v1',
  'gym_offer_preview_staff_v1',
  'gym_programme_command_v1',
];
const MEMBER_ROUTES = [
  'my_gym_offers_v1',
  'my_gym_offer_v1',
  'gym_offer_accept_v1',
  'gym_offer_decline_v1',
  'my_programme_sources_v1',
];
/** The arguments of each member route: a call with another route's arguments only finds no function. */
const memberArgs = (name, offerId) =>
  name === 'my_programme_sources_v1'
    ? {}
    : name === 'my_gym_offers_v1'
      ? { p_gym: null }
      : { p_offer: offerId };

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  const run = randomUUID().slice(0, 8);
  const S = {
    note: `STAFFONLY-NOTE-${run}`,
    edit: `SENTINEL-EDIT-${run}`,
    day: `SENTINEL-DAY-${run}`,
    session: `SENTINEL-SESSION-${run}`,
    setNote: `SENTINEL-SETNOTE-${run}`,
    goal: `SENTINEL-GOAL-${run}`,
    v2: `V2ONLY-${run}`,
    other: `OTHERTEMPLATE-${run}`,
    weight: '77.7123',
  };
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger, otherOwner] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger', 'other-owner'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const gymB = await createGym(h, otherOwner, gyms);
    const staff = { owner, manager, desk };
    const outsiders = { stranger, otherOwner };
    const asMember = (user) => ({ ...user, timezone: 'Asia/Kolkata' });
    const adult = (name) => linkedAdult(h, sql, owner, gym, notices, name);
    const count = (table, where) => Number(sql(`select count(*) from ${table} where ${where}`));

    // ---------------------------------------------------------------- the member, a template with a staff-only note, an offer, an accepted copy
    const tpl = await saveTemplate(h, owner, gym, {
      name: 'Privacy template',
      description: 'Public to the offered member.',
      staffNote: S.note,
    });
    const unoffered = await saveTemplate(h, owner, gym, { name: S.other, staffNote: S.note });
    const mem0 = await adult('Privacy member');
    const mem = asMember(mem0.user);
    const mem2raw = await adult('Second privacy member');
    const mem2 = asMember(mem2raw.user);
    const offerId = await sendOffer(h, owner, gym, mem0.memberId, tpl.templateId, 1);
    // v2 is edited after the offer; its text must never reach the member of the v1 offer
    ok(
      await progCmd(h, owner, gym, 'template.save', {
        ...tpl.body,
        baseVersion: 1,
        name: `${S.v2} name`,
        description: `${S.v2} description`,
        days: [dayDraft(`${S.v2} day`)],
      }),
      'v2',
    );
    const staffViewBefore = JSON.stringify(
      ok(await offersOf(h, owner, gym, mem0.memberId), 'list'),
    );
    const accepted = ok(await accept(h, mem, offerId), 'accept');
    const copyId = accepted.programmeId;
    const statusAfterAccept = JSON.stringify(
      ok(await offersOf(h, owner, gym, mem0.memberId), 'list'),
    );

    // The member edits the copy and does things the gym must never learn.
    const copy = (await programmesOf(h, mem)).find((p) => p.id === copyId);
    ok(
      await memberOp(h, mem, 'programme.update', copyId, copy.version, { name: S.edit }),
      'rename',
    );
    const newDay = randomUUID();
    ok(
      await memberOp(h, mem, 'day.save', copyId, copy.version + 1, {
        day: { id: newDay, name: S.day, notes: '', weekdays: [] },
      }),
      'day',
    );
    const started = startOp(mem);
    started.op.payload.session.programmeId = copyId;
    started.op.payload.session.name = S.session;
    await applyOk(h, mem, started.op);
    const committed = setOp(mem, started.id, started.instanceId, 1, {
      notes: S.setNote,
      loadKg: 77.7123,
    });
    await applyOk(h, mem, committed);
    const goalId = randomUUID();
    sql(
      `set session_replication_role=replica; insert into public.body_entries(id,owner_id,measured_at,local_date,timezone,weight_kg) values(gen_random_uuid(),'${mem.id}',now(),current_date,'Asia/Kolkata',${S.weight});
       insert into public.goals(id,owner_id,name,goal_type,metric,baseline,baseline_cutoff,start_date,target) values('${goalId}','${mem.id}','${S.goal}','loss','weight',80,now(),current_date,75);`,
    );

    await check(
      'AC26 gym sees status only: after the member edits the copy and logs a workout, the gym reads exactly the same offer entry (same keys, status and times)',
      async () => {
        const after = ok(await offersOf(h, owner, gym, mem0.memberId), 'list after edits');
        assert.equal(JSON.stringify(after), statusAfterAccept);
        assert.equal(after.length, 1);
        assert.deepEqual(Object.keys(after[0]).sort(), STAFF_OFFER_KEYS);
        assert.equal(after[0].status, 'accepted');
        assert.notEqual(
          statusAfterAccept,
          staffViewBefore,
          'control: the entry did change at acceptance',
        );
        for (const user of [owner, manager]) {
          const again = ok(await offersOf(h, user, gym, null, 'accepted'), 'accepted filter');
          assert.equal(JSON.stringify(again).includes(copyId), false);
        }
      },
    );
    await check(
      'control: the member reads the edited copy, the session, the set, the body entry and the goal; the service role sees them too',
      async () => {
        const own = await tablesWithRows(h, mem.token, mem.id);
        for (const table of [
          'programmes',
          'programme_revisions',
          'workout_sessions',
          'performed_sets',
          'body_entries',
          'goals',
        ])
          assert.ok(own.includes(table), `${table} is readable by its owner`);
        assert.equal(
          (await programmesOf(h, mem)).find((p) => p.id === copyId).name,
          S.edit,
          "the rename is the member's",
        );
        for (const [table, needle] of [
          ['programmes', S.edit],
          ['workout_sessions', S.session],
          ['performed_sets', S.setNote],
          ['goals', S.goal],
          ['body_entries', S.weight],
        ])
          assert.ok(tablesHolding(sql, needle).includes(table), `${table} holds its sentinel`);
      },
    );
    await check(
      "every staff role, a stranger and another gym's owner read none of the member's rows, filtered or not",
      async () => {
        const personas = { ...staff, ...outsiders };
        for (const [who, user] of Object.entries(personas)) {
          assert.deepEqual(await tablesWithRows(h, user.token, mem.id), [], `${who} by owner id`);
          for (const [table, needle] of [
            ['programmes', copyId],
            ['workout_sessions', started.id],
            ['programme_revisions', copyId],
            ['performed_sets', started.id],
          ]) {
            const col =
              table === 'programmes'
                ? 'id'
                : table === 'programme_revisions'
                  ? 'programme_id'
                  : table === 'workout_sessions'
                    ? 'id'
                    : 'session_id';
            const out = await h.call(`/rest/v1/${table}?${col}=eq.${needle}&select=*`, {
              token: user.token,
            });
            assert.deepEqual(out.data, [], `${who} reads ${table} by id`);
          }
          const all = await h.call('/rest/v1/programmes?select=id,name', { token: user.token });
          assert.equal(JSON.stringify(all.data).includes(S.edit), false, `${who} listing`);
          assert.equal(
            JSON.stringify((await programmesOf(h, user)).map((p) => p.id)).includes(copyId),
            false,
            `${who} list_programmes_v1`,
          );
        }
        // writes: a staff role cannot rename, archive or delete the member's copy
        for (const [who, user] of Object.entries(personas)) {
          const patch = await h.call(`/rest/v1/programmes?id=eq.${copyId}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: `HIJACK-${who}` },
          });
          assert.deepEqual(patch.ok ? patch.data : [], [], `${who} patch`);
          const del = await h.call(`/rest/v1/programmes?id=eq.${copyId}`, {
            method: 'DELETE',
            token: user.token,
          });
          assert.deepEqual(del.ok ? del.data : [], [], `${who} delete`);
          const edit = await memberOp(
            h,
            { ...user, timezone: 'x' },
            'programme.update',
            copyId,
            3,
            {
              name: `HIJACK-${who}`,
            },
          );
          assert.equal(edit.ok, false, `${who} programme.update by id`);
          const forged = await h.rpc(
            'apply_operation_v1',
            {
              p_operation: operation({ id: mem.id }, 'programme.update', copyId, 3, { name: 'x' }),
            },
            user.token,
          );
          assert.equal(forged.status, 403, `${who} forged owner id: ${brief(forged)}`);
        }
        assert.equal(
          (await programmesOf(h, mem)).find((p) => p.id === copyId).name,
          S.edit,
          'the copy is untouched',
        );
      },
    );
    await check(
      'no staff route, no gym audit row and no gym command row carries a sentinel, the copy id or any member performance',
      async () => {
        const needles = [S.edit, S.day, S.session, S.setNote, S.goal, S.weight, copyId, started.id];
        const calls = [
          ['gym_programme_templates_v1', { p_gym: gym, p_archived: 'include' }],
          ['gym_programme_template_v1', { p_gym: gym, p_template: tpl.templateId }],
          ['gym_programme_template_v1', { p_gym: gym, p_template: tpl.templateId, p_version: 1 }],
          ['gym_offers_v1', { p_gym: gym }],
          ['gym_offers_v1', { p_gym: gym, p_member: mem0.memberId }],
          [
            'gym_offer_preview_staff_v1',
            { p_gym: gym, p_member: mem0.memberId, p_template: tpl.templateId, p_version: 1 },
          ],
          ['gym_account_v1', { p_gym: gym, p_member: mem0.memberId }],
          ['gym_dashboard_v1', { p_gym: gym }],
          ['gym_visits_v1', { p_gym: gym }],
          ['gym_invites_v1', { p_gym: gym }],
          ['gym_messages_v1', { p_gym: gym }],
          ['gym_register_v1', { p_gym: gym, p_query: {} }],
        ];
        for (const [who, user] of Object.entries({ owner, manager })) {
          for (const [name, args] of calls) {
            const out = await h.rpc(name, args, user.token);
            assert.equal(out.ok, true, `${who} ${name}: ${brief(out)}`);
            const text = JSON.stringify(out.data);
            for (const needle of needles)
              assert.equal(text.includes(needle), false, `${who} ${name} holds ${needle}`);
          }
          for (const table of ['gym_audit', 'gym_commands']) {
            const rows = await h.call(`/rest/v1/${table}?gym_id=eq.${gym}&select=*`, {
              token: user.token,
            });
            assert.equal(rows.ok, true, `${who} reads ${table}`);
            const text = JSON.stringify(rows.data);
            for (const needle of needles)
              assert.equal(text.includes(needle), false, `${who} ${table} holds ${needle}`);
          }
        }
        const owned = JSON.stringify(
          (
            await h.call(`/rest/v1/gym_commands?gym_id=eq.${gym}&select=kind`, {
              token: owner.token,
            })
          ).data,
        );
        assert.equal(
          owned.includes('offer.send'),
          true,
          'control: the audit sees the staff commands',
        );
      },
    );
    await check(
      "a catalog sweep: no gym table or offer table holds a sentinel or the copy id; only the member's own tables do",
      async () => {
        for (const needle of [S.edit, S.day, S.session, S.setNote, S.goal, copyId]) {
          const holding = tablesHolding(sql, needle);
          assert.ok(holding.length > 0, `control: something holds ${needle}`);
          for (const table of holding) {
            assert.equal(
              /^(private\.gym_programme_(offers|templates|template_versions|events)|gym_)/.test(
                table,
              ),
              false,
              `${table} holds ${needle}`,
            );
          }
        }
        const allowed = [
          'mutation_outcomes',
          'private.gym_programme_copies',
          'programme_revisions',
          'programmes',
          'workout_revisions',
          'workout_sessions',
        ];
        const holding = tablesHolding(sql, copyId);
        assert.ok(
          holding.includes('programmes') && holding.includes('private.gym_programme_copies'),
        );
        assert.deepEqual(
          holding.filter((t) => !allowed.includes(t)),
          [],
          'the copy id lives only in member-owned tables and its provenance',
        );
      },
    );
    await check(
      'AC09: staff cannot record or change measurements, goals, photos or sessions for a member, and a measurement or trainer key is refused at the gym API',
      async () => {
        const entries = () => count('public.body_entries', `owner_id='${mem.id}'`);
        const goals = () => count('public.goals', `owner_id='${mem.id}'`);
        // Positive controls: the same operations, with these exact valid payloads, succeed for the member. So the staff refusals
        // below are refusals of a good request, not of a malformed one.
        const validPayloads = {
          'body.save': {
            measuredAt: new Date().toISOString(),
            timezone: 'Asia/Kolkata',
            weightKg: 70.5,
            bodyFat: null,
            measurements: {},
            notes: '',
          },
          'goal.save': {
            name: 'Control goal',
            type: 'loss',
            metric: 'weight',
            exerciseId: null,
            exerciseVersion: null,
            loadBasis: null,
            fixedLoadKg: null,
            baseline: 82,
            baselineSetId: null,
            baselineCutoff: new Date().toISOString(),
            startDate: new Date().toISOString().slice(0, 10),
            deadline: null,
            target: 78,
            rangeMin: null,
            rangeMax: null,
            status: 'active',
            notes: '',
          },
        };
        const [bodyStart, goalsStart] = [entries(), goals()];
        for (const [kind, payload] of Object.entries(validPayloads))
          await applyOk(h, mem, operation(mem, kind, randomUUID(), 0, payload));
        const bodyBefore = entries();
        const goalsBefore = goals();
        assert.equal(bodyBefore, bodyStart + 1, 'the member recorded their own measurement');
        assert.equal(goalsBefore, goalsStart + 1, 'the member set their own goal');
        for (const [who, user] of Object.entries({ ...staff, ...outsiders })) {
          for (const kind of [
            'body.save',
            'goal.save',
            'photo.save',
            'session.create',
            'programme.update',
          ]) {
            const out = await h.rpc(
              'apply_operation_v1',
              {
                p_operation: operation(
                  { id: mem.id },
                  kind,
                  randomUUID(),
                  0,
                  validPayloads[kind] ?? {},
                ),
              },
              user.token,
            );
            assert.equal(out.status, 403, `${who} ${kind}: ${brief(out)}`);
          }
        }
        for (const [who, user] of Object.entries(staff)) {
          for (const kind of [
            'measurement.record',
            'measurement.write',
            'body.record',
            'member.measure',
            'goal.set',
            'session.edit',
            'trainer.assign',
            'programme.assign',
            'programme.edit',
            'copy.revoke',
            'offer.accept',
          ]) {
            const viaGym = await gymCmd(h, user, gym, kind, {
              memberId: mem0.memberId,
              expectedRevision: await revision(h, mem0.memberId),
            });
            assert.ok(
              [400, 403, 422].includes(viaGym.status),
              `${who} gym ${kind}: ${brief(viaGym)}`,
            );
            const viaOffers = await progCmd(h, user, gym, kind, {
              offerId,
              memberId: mem0.memberId,
            });
            if (who === 'desk') assert.equal(viaOffers.status, 403, `${who} ${kind}`);
            else
              assert.ok(
                [403, 422].includes(viaOffers.status),
                `${who} offers ${kind}: ${brief(viaOffers)}`,
              );
          }
        }
        assert.equal(entries(), bodyBefore);
        assert.equal(goals(), goalsBefore);
        assert.equal(count('workout_sessions', `owner_id='${mem.id}'`), 1);
      },
    );
    // Direct table writes over the API. The row is valid at any time of day (its date is taken in its own time zone) and complete,
    // which the service role proves by inserting it; so the only thing that can refuse a staff write is the missing permission.
    const zone = 'Asia/Kolkata';
    const now = () => new Date();
    const directRows = {
      body_entries: () => {
        const at = now();
        return {
          measured_at: at.toISOString(),
          local_date: localDate(zone, at),
          timezone: zone,
          weight_kg: 50,
        };
      },
      goals: () => {
        const at = now();
        return {
          name: 'Direct write',
          goal_type: 'loss',
          metric: 'weight',
          baseline: 82,
          baseline_cutoff: at.toISOString(),
          start_date: localDate(zone, at),
          target: 78,
        };
      },
      progress_photos: (assetId) => ({
        asset_id: assetId,
        taken_on: localDate(zone, now()),
        view: 'front',
      }),
      workout_sessions: () => {
        const at = now();
        return {
          name: 'Direct write',
          started_at: at.toISOString(),
          ended_at: at.toISOString(),
          local_date: localDate(zone, at),
          timezone: zone,
          status: 'completed',
          instances: [],
        };
      },
    };
    const insert = (table, row, auth) =>
      h.call(`/rest/v1/${table}`, {
        method: 'POST',
        ...auth,
        // Without this the API reads the row back, and a read policy that hides it fails a write that was allowed.
        headers: { Prefer: 'return=minimal' },
        body: row,
      });
    for (const [table, build] of Object.entries(directRows))
      await check(
        `AC09: staff cannot write ${table} for a member by a direct table insert: a permission refusal of a row the service role can insert`,
        async () => {
          const assetId = table === 'progress_photos' ? randomUUID() : null;
          const row = { id: randomUUID(), owner_id: mem.id, ...build(assetId) };
          const remove = () => sql(`delete from public.${table} where id='${row.id}'`);
          if (assetId) {
            const asset = await insert(
              'assets',
              {
                id: assetId,
                owner_id: mem.id,
                object_path: `${mem.id}/${assetId}`,
                purpose: 'progress_photo',
                variant: 'original',
                content_type: 'image/jpeg',
                reserved_bytes: 1,
                bytes: 1,
                status: 'active',
                operation_id: randomUUID(),
                request_hash: 'g21-direct-write',
                expires_at: now().toISOString(),
                finalized_at: now().toISOString(),
              },
              { admin: true },
            );
            assert.equal(asset.ok, true, `asset: ${brief(asset)}`);
          }
          try {
            const control = await insert(table, row, { admin: true });
            assert.equal(control.ok, true, `the service role inserts it: ${brief(control)}`);
            assert.equal(count(`public.${table}`, `id='${row.id}'`), 1);
            remove();
            for (const [who, user] of Object.entries({ ...staff, ...outsiders })) {
              const out = await insert(table, row, { token: user.token });
              assert.equal(out.status, 403, `${who} ${table}: ${brief(out)}`);
              assert.equal(out.data?.code, '42501', `${who} ${table}: ${brief(out)}`);
              assert.match(
                String(out.data?.message),
                new RegExp(`permission denied for table ${table}`),
                `${who} ${table}`,
              );
              assert.equal(count(`public.${table}`, `id='${row.id}'`), 0, `${who} wrote ${table}`);
            }
          } finally {
            remove();
            if (assetId) sql(`delete from public.assets where id='${assetId}'`);
          }
        },
      );
    // Changing and removing rows: a direct update or delete that matches nothing looks the same as a refusal over the API (the
    // member's rows are hidden from staff), so the privilege itself is asserted. Column grants count.
    await check(
      'AC09: no signed-in or anonymous caller holds a direct write privilege on the personal measurement, goal, photo or session tables',
      async () => {
        for (const table of Object.keys(directRows))
          for (const role of ['anon', 'authenticated']) {
            const held = sql(
              `select concat_ws(',', case when has_any_column_privilege('${role}','public.${table}','insert') then 'insert' end, case when has_any_column_privilege('${role}','public.${table}','update') then 'update' end, case when has_table_privilege('${role}','public.${table}','delete') then 'delete' end, case when has_table_privilege('${role}','public.${table}','truncate') then 'truncate' end)`,
            );
            assert.equal(held, '', `${role} holds a write privilege on ${table}`);
          }
      },
    );
    await check(
      'AC09: the trainer role is invalid everywhere: the staff API, the table constraint, the invite table, and no trainer, coaching or assignment function or column exists',
      async () => {
        for (const role of ['trainer', 'coach', 'platform_operator']) {
          const out = await adminCmd(h, owner, gym, 'staff.invite', {
            inviteId: randomUUID(),
            email: `trainer-${randomUUID()}@example.invalid`,
            role,
          });
          assert.equal(out.status, 422, `${role}: ${brief(out)}`);
        }
        const text = sql.fails(
          `insert into public.gym_roles(gym_id,user_id,role) values('${gym}','${stranger.id}','trainer')`,
        );
        assert.match(text, /check|violates/i);
        sql.fails(
          `insert into public.gym_staff_invites(id,gym_id,email,role,invited_by,expires_at) values(gen_random_uuid(),'${gym}','t@example.invalid','trainer','${owner.id}',now()+interval '1 day')`,
        );
        assert.equal(
          sql(
            "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname ~* '(trainer|coach|client_roster|assign_member)'",
          ),
          '0',
        );
        assert.equal(
          sql(
            "select count(*) from information_schema.columns where table_schema in ('public','private') and column_name ~* '(trainer|coach|assigned_to|assigned_by)'",
          ),
          '0',
        );
        assert.equal(
          sql(
            "select count(*) from information_schema.tables where table_schema in ('public','private') and table_name ~* '(trainer|coach|roster|assignment)'",
          ),
          '0',
        );
        assert.equal(
          sql(
            `select count(*) from public.gym_roles where role not in ('owner','manager','front_desk')`,
          ),
          '0',
        );
      },
    );

    // ---------------------------------------------------------------- H1: what a linked member can read
    await check(
      'H1: the member reads no staff-only or staff-typed text through any offer route: no staff note, no later version, no unoffered template, no actor',
      async () => {
        const list = ok(await myOffers(h, mem), 'list');
        const detail = ok(await myOffer(h, mem, offerId), 'detail');
        const src = ok(await sources(h, mem), 'sources');
        const acceptedAgain = ok(await accept(h, mem, offerId), 'accept again');
        const text = JSON.stringify([list, detail, src, acceptedAgain]);
        for (const needle of [S.note, S.v2, S.other, owner.id, manager.id, desk.id, gym])
          if (needle !== gym)
            assert.equal(text.includes(needle), false, `a member route holds ${needle}`);
        assert.deepEqual(Object.keys(list[0]).sort(), MEMBER_OFFER_KEYS);
        assert.deepEqual(Object.keys(detail).sort(), MEMBER_OFFER_DETAIL_KEYS);
        assert.deepEqual(Object.keys(src[0]).sort(), SOURCE_KEYS);
        assert.equal(
          detail.templateName,
          'Privacy template',
          'the member sees the OFFERED version',
        );
        assert.equal(detail.days.length, 2);
        const keys = [];
        const walk = (v) => {
          if (Array.isArray(v)) v.forEach(walk);
          else if (v && typeof v === 'object')
            for (const [k, x] of Object.entries(v)) {
              keys.push(k);
              walk(x);
            }
        };
        walk([list, detail, src]);
        for (const bad of [
          'staffNote',
          'staff_note',
          'offeredBy',
          'offered_by',
          'createdBy',
          'savedBy',
          'actorId',
          'recipient',
        ])
          assert.equal(keys.includes(bad), false, `a member route has the key ${bad}`);
        // control: the staff read of the same template does hold the note
        assert.equal(
          JSON.stringify(ok(await templateOf(h, owner, gym, tpl.templateId), 'staff')).includes(
            S.note,
          ),
          true,
        );
        // the copy the member owns carries the offered version, not a later one or a staff note
        const programme = (await programmesOf(h, mem)).find((p) => p.id === copyId);
        assert.equal(JSON.stringify(programme).includes(S.note), false);
        assert.equal(JSON.stringify(programme).includes(S.v2), false);
      },
    );
    await check(
      'H1: the offer tables are closed to every role: row security on, no grants, no policy, and the private schema is not reachable over the API',
      async () => {
        const rel = sql(
          "select string_agg(relname,',' order by relname) from pg_class where relnamespace='private'::regnamespace and relkind='r' and relname like 'gym_programme_%'",
        );
        assert.equal(
          rel,
          'gym_programme_copies,gym_programme_events,gym_programme_offers,gym_programme_template_versions,gym_programme_templates',
        );
        for (const table of rel.split(',')) {
          assert.equal(
            sql(`select relrowsecurity from pg_class where oid='private.${table}'::regclass`),
            't',
            table,
          );
          for (const role of ['anon', 'authenticated', 'public', 'service_role']) {
            assert.equal(
              sql(
                `select bool_or(has_table_privilege('${role}','private.${table}',p)) from unnest(array['select','insert','update','delete','truncate','references','trigger']) p`,
              ),
              'f',
              `${role} on ${table}`,
            );
          }
          assert.equal(
            sql(
              `select count(*) from pg_policies where schemaname='private' and tablename='${table}'`,
            ),
            '0',
          );
          const viaApi = await h.call(`/rest/v1/${table}?select=*`, {
            token: mem.token,
            headers: { 'Accept-Profile': 'private' },
          });
          assert.equal(viaApi.ok, false, `${table} is reachable over the API`);
          const plain = await h.call(`/rest/v1/${table}?select=*`, { token: mem.token });
          assert.equal(plain.ok, false, `${table} is reachable in public`);
        }
        // every function this goal adds is executable by signed-in callers only
        const functions = sql(
          "select string_agg(p.oid::regprocedure::text,';') from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and p.proname ~ '(gym_programme|gym_offer|my_gym_offer|my_programme_source)'",
        );
        assert.ok(functions.length > 0);
        for (const fn of functions.split(';')) {
          for (const role of ['anon', 'public'])
            assert.equal(
              sql(`select has_function_privilege('${role}','${fn}','execute')`),
              'f',
              `${role} runs ${fn}`,
            );
        }
      },
    );
    await check(
      'sweep: every new route answers each persona as intended (owner and manager yes; front desk and a linked member 403; a stranger and another gym 404; no session 401), and the member routes give others nothing',
      async () => {
        const personas = { owner, manager, desk, member: mem, stranger, otherOwner };
        const staffCalls = {
          gym_programme_templates_v1: { p_gym: gym },
          gym_programme_template_v1: { p_gym: gym, p_template: tpl.templateId },
          gym_offers_v1: { p_gym: gym },
          gym_offer_preview_staff_v1: {
            p_gym: gym,
            p_member: mem0.memberId,
            p_template: tpl.templateId,
            p_version: 1,
          },
          gym_programme_command_v1: {
            p_command: {
              id: randomUUID(),
              gymId: gym,
              kind: 'template.move',
              payload: { templateId: unoffered.templateId, position: 1 },
            },
          },
        };
        const expected = {
          owner: 200,
          manager: 200,
          desk: 403,
          member: 403,
          stranger: 404,
          otherOwner: 404,
        };
        for (const [name, args] of Object.entries(staffCalls)) {
          for (const [who, user] of Object.entries(personas)) {
            const fresh =
              name === 'gym_programme_command_v1'
                ? { p_command: { ...args.p_command, id: randomUUID() } }
                : args;
            const out = await h.rpc(name, fresh, user.token);
            assert.equal(out.status, expected[who], `${name} as ${who}: ${brief(out)}`);
          }
          assert.equal((await h.rpc(name, args)).status, 401, `${name} with no session`);
        }
        // member routes: only the addressee sees anything
        for (const [who, user] of Object.entries(personas)) {
          const list = ok(await myOffers(h, user), `${who} list`);
          const mine = who === 'member';
          assert.equal(
            list.some((o) => o.id === offerId),
            mine,
            `${who} sees the offer: ${mine}`,
          );
          assert.equal(
            JSON.stringify(ok(await sources(h, user), `${who} sources`)).includes(copyId),
            mine,
          );
          const detail = await myOffer(h, user, offerId);
          assert.equal(detail.status, mine ? 200 : 404, `${who} detail`);
        }
        for (const name of MEMBER_ROUTES) {
          const out = await h.rpc(name, memberArgs(name, offerId));
          assert.equal(out.status, 401, `${name} with no session: ${brief(out)}`);
        }
        // another linked member of the same gym answers 404 on someone else's offer and the offer does not move
        const fresh = await saveTemplate(h, owner, gym, { name: 'Sweep pending' });
        const pending = await sendOffer(h, owner, gym, mem0.memberId, fresh.templateId, 1);
        for (const user of [mem2, owner, manager, desk, stranger, otherOwner]) {
          assert.equal((await accept(h, user, pending)).status, 404);
          assert.equal((await decline(h, user, pending)).status, 404);
        }
        assert.equal(
          sql(`select status from private.gym_programme_offers where id='${pending}'`),
          'pending',
        );
        assert.equal(count('programmes', `owner_id='${mem2.id}'`), 0);
        ok(await progCmd(h, owner, gym, 'offer.withdraw', { offerId: pending }), 'withdraw');
        // staff-only routes show a linked member their own gym as 403 (not data) and the offer list stays status only
        assert.equal(
          (await offerPreview(h, mem, gym, mem0.memberId, tpl.templateId, 1)).status,
          403,
        );
        assert.equal((await offersOf(h, mem2, gym)).status, 403);
        assert.equal((await templates(h, mem2, gym)).status, 403);
        assert.deepEqual(
          Object.keys(ok(await offersOf(h, manager, gym), 'manager list')[0]).sort(),
          STAFF_OFFER_KEYS,
        );
      },
    );
    await check(
      'a person who is staff and also a linked member gets the member view on the member routes (no staff note) and the staff view on the staff routes',
      async () => {
        const dual = await linkedAdult(h, sql, owner, gym, notices, 'Dual role');
        await grantRole(h, gym, dual.user, 'manager');
        const t = await saveTemplate(h, owner, gym, { name: 'Dual template', staffNote: S.note });
        const offer = await sendOffer(h, owner, gym, dual.memberId, t.templateId, 1);
        const asDual = asMember(dual.user);
        const memberText = JSON.stringify([
          ok(await myOffers(h, asDual), 'list'),
          ok(await myOffer(h, asDual, offer), 'detail'),
        ]);
        assert.equal(memberText.includes(S.note), false);
        assert.equal(memberText.includes(owner.id), false);
        assert.equal(
          JSON.stringify(ok(await templateOf(h, asDual, gym, t.templateId), 'staff view')).includes(
            S.note,
          ),
          true,
          'control: the same person on the staff route reads the note',
        );
        const out = ok(await accept(h, asDual, offer), 'accept');
        assert.equal(
          JSON.stringify(ok(await offersOf(h, asDual, gym, dual.memberId), 'status')).includes(
            out.programmeId,
          ),
          false,
        );
        assert.deepEqual(
          Object.keys(ok(await offersOf(h, asDual, gym), 'list')[0]).sort(),
          STAFF_OFFER_KEYS,
        );
      },
    );
    await check(
      "template text typed by staff reaches a member only inside an offer to that member: another member's offer and an unoffered template give nothing",
      async () => {
        const text = JSON.stringify([
          ok(await myOffers(h, mem2), 'second list'),
          ok(await sources(h, mem2), 'second sources'),
        ]);
        for (const needle of [S.note, S.other, S.v2, 'Privacy template', copyId])
          assert.equal(text.includes(needle), false, needle);
        assert.equal((await myOffer(h, mem2, offerId)).status, 404);
        // a member who has no offer gets an empty list and not an error
        assert.deepEqual(ok(await myOffers(h, mem2), 'empty'), []);
        assert.deepEqual(ok(await sources(h, mem2), 'empty sources'), []);
      },
    );
    await check(
      'the offered content is validated like a member programme: a prescription the member could not store cannot be offered, and the copy passes the same record check',
      async () => {
        const t = await saveTemplate(h, owner, gym, {
          name: 'Valid copy',
          days: [dayDraft('A', [rxDraft(), rxDraft(undefined, { sets: 50, repsMax: 1000 })])],
        });
        const v = ok(await templateOf(h, owner, gym, t.templateId, 1), 'v1');
        assert.equal(v.days[0].exercises.length, 2);
        assert.equal(
          v.days[0].exercises[0].exercise.ownerId,
          null,
          'a catalogue exercise snapshot',
        );
        const m = await adult('Valid copy member');
        const user = asMember(m.user);
        const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        const out = ok(await accept(h, user, offer), 'accept');
        const stored = (await programmesOf(h, user)).find((p) => p.id === out.programmeId);
        assert.deepEqual(stored.days, v.days);
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym offer privacy', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
