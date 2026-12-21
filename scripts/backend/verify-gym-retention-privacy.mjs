import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  grantRole,
  noticeVersions,
  ok,
  purgeGyms,
  today,
} from './gym-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { ageLink, daysPlan, linkedAdult, noonOn } from './g19-fixtures.mjs';
import { gymCmd } from './gym-fixtures.mjs';
import {
  addDays,
  alertCmd,
  callsOf,
  coverageOf,
  instantAt,
  lastOpenDates,
  memberWith,
  precisionOf,
  remindersOf,
  rowsOf,
  setGym,
  sweepAlerts,
  sweepRenewals,
  termOf,
} from './g20-fixtures.mjs';

// G20.api, part 3: privacy. The owner's lists and alerts are operational data (visits, membership, payments) with no training, nutrition or
// body detail; gym staff never read a member's private health data, whatever a request carries; a linked member reads none of the lists
// about them, through any table, view or function; and the new tables hold no staff-typed text (H1). Written BEFORE the migrations (red
// first): see docs/evidence/G20.api/red.txt.

const NEW_TABLES = ['gym_coverage_days', 'gym_alerts', 'gym_alert_outcomes', 'renewal_reminders'];
const USER_ROUTES = [
  'gym_alert_command_v1',
  'gym_alert_precision_v1',
  'gym_calls_v1',
  'gym_coverage_v1',
  'gym_renewal_reminders_v1',
];
const SERVICE_ROUTES = ['gym_alert_sweep_v1', 'gym_renewal_sweep_v1'];

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  const run = randomUUID().slice(0, 8);
  const SENTINELS = {
    weight: '77.7123',
    goal: `SENTINEL-GOAL-${run}`,
    workout: `SENTINEL-WORKOUT-${run}`,
    meal: `SENTINEL-MEAL-${run}`,
    notes: `SENTINEL-NOTES-${run}`,
    tag: `SENTINEL-TAG-${run}`,
    external: `SENTINEL-EXT-${run}`,
    name: `SENTINEL-NAME-${run}`,
  };
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    await setGym(h, owner, gym, sql, {
      coverageMode: 'complete',
      openingDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const plan = await daysPlan(h, owner, gym, 60);
    const numberOf = (memberId) =>
      Number(sql(`select number from public.gym_members where id='${memberId}'`));
    const visits = async (memberId, dates) =>
      ok(
        await gymCmd(h, owner, gym, 'visit.import', {
          deviceId: 'door-g20p',
          rows: dates.map((d, i) => ({
            externalEventId: `g20p-${run}-${memberId.slice(0, 8)}-${i}`,
            memberNumber: numberOf(memberId),
            occurredAt: noonOn(d),
          })),
        }),
        'visit.import',
      );

    // ---------------------------------------------------------------- the fixture: one linked member with private data, one without a link
    const L = await linkedAdult(h, sql, owner, gym, notices, SENTINELS.name);
    ageLink(sql, L.memberId, 60);
    await termOf(h, owner, gym, L.memberId, plan, today(-40));
    await visits(L.memberId, [today(-12), today(-10)]);
    const U = await memberWith(h, owner, gym, { name: 'Unlinked privacy fixture' });
    await termOf(h, owner, gym, U.memberId, plan, today(-40));
    await visits(U.memberId, [today(-12), today(-10)]);
    // A term valid through seven days from today, so its D-7 reminder is due today at 10:00 gym time: the member row also carries staff-typed text that must never travel.
    const R = await memberWith(h, owner, gym, { name: 'Reminder privacy fixture' });
    const RT = await termOf(h, owner, gym, R.memberId, plan, addDays(today(0), -52));
    sql(
      `update public.gym_members set notes='${SENTINELS.notes}', tags=array['${SENTINELS.tag}'] where id in ('${L.memberId}','${U.memberId}','${R.memberId}');
       update public.gym_members set external_id='${SENTINELS.external}' where id='${L.memberId}'`,
    );
    sql(
      `set session_replication_role=replica;
       insert into public.body_entries(id,owner_id,measured_at,local_date,timezone,weight_kg) values(gen_random_uuid(),'${L.user.id}',now(),current_date,'Asia/Kolkata',${SENTINELS.weight});
       insert into public.goals(id,owner_id,name,goal_type,metric,baseline,baseline_cutoff,start_date,target) values(gen_random_uuid(),'${L.user.id}','${SENTINELS.goal}','loss','weight',80,now(),current_date,75);
       insert into public.workout_sessions(id,owner_id,name,started_at,local_date,timezone,status,instances) values(gen_random_uuid(),'${L.user.id}','${SENTINELS.workout}',now(),current_date,'Asia/Kolkata','completed','[]');
       insert into public.meal_items(id,owner_id,label,quantity,unit,category,consumed_at,local_date,timezone,source,kcal) values(gen_random_uuid(),'${L.user.id}','${SENTINELS.meal}',1,'g','snack',now(),current_date,'Asia/Kolkata','manual',100);`,
    );
    // The G20 routes are used only here and inside the checks. A problem is kept and raised by every check that needs the rows, so a
    // missing route shows up as one failing check per claim instead of one failed setup.
    let setupProblem = null;
    try {
      for (const d of lastOpenDates(today(0), [0, 1, 2, 3, 4, 5, 6], 7))
        ok(await alertCmd(h, owner, gym, 'coverage.mark', { date: d, state: 'complete' }), 'mark');
      ok(await sweepAlerts(h, gym), 'alert sweep');
      ok(
        await sweepRenewals(h, gym, instantAt(sql, today(0), '11:00', 'Asia/Kolkata')),
        'renewal sweep',
      );
    } catch (error) {
      setupProblem = error;
    }
    const ready = () => {
      if (setupProblem) throw setupProblem;
    };
    const needles = Object.values(SENTINELS);

    await check(
      'owner alerts expose no training, nutrition or body detail: a linked member with a workout, a meal, a goal and a weight, alerted for absence, shows none of it on any list, and every key is pinned',
      async () => {
        ready();
        const proof = (text, label) => {
          for (const needle of [...needles, L.user.id])
            assert.equal(text.includes(needle), false, `${label} holds ${needle.slice(0, 14)}`);
        };
        for (const [who, user] of [
          ['owner', owner],
          ['manager', manager],
        ]) {
          const calls = ok(await callsOf(h, user, gym), 'calls');
          const mine = [...calls.absenceHigh, ...calls.absenceLow].find(
            (a) => a.memberId === L.memberId,
          );
          assert.ok(mine, 'the linked member is on the list, so the sentinels were in reach');
          proof(JSON.stringify(calls), `${who} calls`);
          proof(JSON.stringify(ok(await coverageOf(h, user, gym), 'coverage')), `${who} coverage`);
          proof(
            JSON.stringify(ok(await precisionOf(h, user, gym), 'precision')),
            `${who} precision`,
          );
          proof(
            JSON.stringify(ok(await remindersOf(h, user, gym), 'reminders')),
            `${who} reminders`,
          );
          const text = JSON.stringify(calls);
          for (const word of [
            'name',
            'phone',
            'notes',
            'tags',
            'external',
            'weight',
            'workout',
            'meal',
            'goal',
            'calorie',
          ])
            assert.equal(
              new RegExp(`"[A-Za-z_]*${word}[A-Za-z_]*":`, 'i').test(text),
              false,
              `a ${word} key on ${who} calls`,
            );
        }
        const stored = sql(
          `select coalesce(string_agg(x,' '),'') from (
            select to_jsonb(a)::text x from private.gym_alerts a where gym_id='${gym}'
            union all select to_jsonb(o)::text from private.gym_alert_outcomes o where gym_id='${gym}'
            union all select to_jsonb(c)::text from private.gym_coverage_days c where gym_id='${gym}'
            union all select to_jsonb(r)::text from private.renewal_reminders r where gym_id='${gym}'
            union all select to_jsonb(d)::text from private.message_dispatches d where gym_id='${gym}'
            union all select to_jsonb(g)::text from public.gym_audit g where gym_id='${gym}' and kind ~ '^(coverage|alert)\\.') s`,
        );
        assert.ok(stored.length > 200, 'control: the sweep stored rows to search');
        proof(stored, 'a stored row');
        const reminder = rowsOf(
          sql,
          `select body from private.message_dispatches where gym_id='${gym}' and member_id='${R.memberId}'`,
        );
        assert.ok(
          reminder.length >= 1,
          'control: a reminder was queued for the sentinel-carrying register row',
        );
        for (const r of reminder) proof(r.body, 'a reminder text');
        assert.ok(RT);
      },
    );
    await check(
      "the lists read operational tables only: no new function names a table that holds a member's training, nutrition, body or goal data (derived from the export registry, not a hand list)",
      async () => {
        ready();
        const personal = rowsOf(
          sql,
          `select split_part(relation,'.',2) rel from private.personal_entities where owner_column is not null and relation like 'public.%'`,
        ).map((r) => r.rel);
        assert.ok(
          personal.length >= 10 &&
            personal.includes('workout_sessions') &&
            personal.includes('meal_items') &&
            personal.includes('body_entries'),
        );
        const fns = rowsOf(
          sql,
          `select n.nspname||'.'||p.proname name,pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f' and p.proname ~ '^(renewal_|alert_|absence_|gym_alert|gym_calls|gym_coverage|gym_renewal|message_claim)'`,
        );
        assert.ok(fns.length >= 12, `found ${fns.length} retention functions`);
        for (const f of fns)
          for (const rel of personal)
            assert.equal(new RegExp(`\\m${rel}\\M`).test(f.def), false, `${f.name} names ${rel}`);
        const control = fns.map((f) => f.def).join('\n');
        assert.ok(
          /gym_visit_days|gym_memberships/.test(control),
          'control: the same scan can see an operational table',
        );
        const triggers = sql(
          `select count(*) from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and c.relname in (${personal.map((x) => `'${x}'`).join(',')}) and pg_get_functiondef(p.oid) ~ '(gym_alerts|gym_alert_outcomes|gym_coverage_days|renewal_reminders)'`,
        );
        assert.equal(triggers, '0', 'no trigger on a personal table reaches the retention tables');
      },
    );
    await check(
      'gym staff never read private health data through the new routes, whatever a request carries: a consent, sharing or assignment flag is refused before anything is read',
      async () => {
        ready();
        const calls = ok(await callsOf(h, owner, gym), 'calls');
        const a = [...calls.absenceHigh, ...calls.absenceLow][0];
        for (const flag of [
          'healthConsent',
          'sharing',
          'trainerAssigned',
          'measurements',
          'bodyEntries',
          'photos',
        ]) {
          const out = await alertCmd(h, owner, gym, 'alert.outcome', {
            alertId: a.id,
            disposition: 'contacted',
            verification: 'unknown',
            basis: 'none',
            [flag]: true,
          });
          assert.equal(out.status, 403, flag);
        }
        assert.equal(
          (
            await alertCmd(h, owner, gym, 'coverage.mark', {
              date: today(-1),
              state: 'complete',
              sharing: true,
            })
          ).status,
          403,
        );
        // The same flags at the top of the command, outside the payload, are refused too (whatever a request carries).
        for (const flag of ['healthConsent', 'sharing', 'trainerAssigned'])
          assert.equal(
            (
              await h.rpc(
                'gym_alert_command_v1',
                {
                  p_command: {
                    id: randomUUID(),
                    gymId: gym,
                    kind: 'alert.resolve',
                    payload: { alertId: a.id },
                    [flag]: true,
                  },
                },
                owner.token,
              )
            ).status,
            403,
            `top-level ${flag}`,
          );
      },
    );

    await check(
      'a retired trainer role cannot be granted, and a trainer key on any command is refused, so no trainer reads or writes the lists',
      async () => {
        ready();
        await assert.rejects(() => grantRole(h, gym, stranger, 'trainer'), /grant trainer/);
        assert.equal(
          (await callsOf(h, stranger, gym)).status,
          404,
          'a stranger holds no role at this gym',
        );
        for (const key of ['trainerId', 'trainer']) {
          const out = await alertCmd(h, owner, gym, 'alert.resolve', {
            alertId: randomUUID(),
            [key]: randomUUID(),
          });
          assert.equal(out.status, 403, key);
        }
      },
    );

    // ---------------------------------------------------------------- the member reads none of it
    await check(
      'a linked member is refused on every route that reads or writes the lists, and their own card and visits carry nothing about an alert',
      async () => {
        ready();
        const out = [
          await h.rpc('gym_calls_v1', { p_gym: gym }, L.user.token),
          await h.rpc('gym_coverage_v1', { p_gym: gym, p_days: 14 }, L.user.token),
          await h.rpc('gym_alert_precision_v1', { p_gym: gym }, L.user.token),
          await h.rpc(
            'gym_renewal_reminders_v1',
            { p_gym: gym, p_member: L.memberId },
            L.user.token,
          ),
          await alertCmd(h, L.user, gym, 'alert.resolve', { alertId: randomUUID() }),
          await alertCmd(h, L.user, gym, 'coverage.mark', { date: today(-1), state: 'complete' }),
        ];
        for (const r of out) assert.ok([403, 404].includes(r.status), `status ${r.status}`);
        for (const name of SERVICE_ROUTES)
          assert.equal((await h.rpc(name, { p_gym: gym }, L.user.token)).status, 403, name);
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, L.user.token), 'card');
        const visits = ok(
          await h.rpc('gym_my_visits_v1', { p_gym: gym, p_limit: 50 }, L.user.token),
          'my visits',
        );
        const text = JSON.stringify([card, visits]);
        assert.ok(text.length > 100, 'control: the member reads their own card');
        for (const word of [
          'alert',
          'absence',
          'praise',
          'coverage',
          'confidence',
          'reminder',
          'outcome',
          'snooze',
          'duedate',
          'offsetdays',
          'scheduleversion',
        ])
          assert.equal(
            text.toLowerCase().includes(word),
            false,
            `the member's card carries "${word}"`,
          );
        // A card legitimately names the term a renewal continues (renewal_of or renewalOf, G17's key) and nothing else about renewals.
        assert.equal(
          text
            .replace(/"renewal_?[oO]f"/g, '')
            .toLowerCase()
            .includes('renewal'),
          false,
          'the member card carries a renewal key other than renewal_of',
        );
        for (const needle of [SENTINELS.notes, SENTINELS.tag, SENTINELS.external])
          assert.equal(text.includes(needle), false, 'staff-only text never reaches the member');
      },
    );
    await check(
      'H1: every new table is closed to every role and invisible to the API (no grant, row security on), a member reads none of them directly, and every function is granted as designed',
      async () => {
        ready();
        for (const t of NEW_TABLES) {
          const r = rowsOf(
            sql,
            `select has_table_privilege('anon','private.${t}','select') a,has_table_privilege('authenticated','private.${t}','select') u,has_table_privilege('authenticated','private.${t}','insert') i,has_table_privilege('authenticated','private.${t}','update') w,has_table_privilege('authenticated','private.${t}','delete') d,(select relrowsecurity from pg_class where oid='private.${t}'::regclass) rls`,
          )[0];
          assert.deepEqual(r, { a: false, u: false, i: false, w: false, d: false, rls: true }, t);
          for (const user of [L.user, owner, manager, desk]) {
            const direct = await h.call(`/rest/v1/${t}?select=*&limit=5`, { token: user.token });
            assert.notEqual(direct.status, 200, `${t} is not exposed`);
          }
        }
        const direct = await h.call('/rest/v1/message_dispatches?select=*&limit=5', {
          token: L.user.token,
        });
        assert.notEqual(direct.status, 200);
        const grants = rowsOf(
          sql,
          `select p.proname, has_function_privilege('anon',p.oid,'execute') anon, has_function_privilege('authenticated',p.oid,'execute') authed, has_function_privilege('service_role',p.oid,'execute') service from pg_proc p where p.pronamespace='public'::regnamespace and p.proname = any(array['${[...USER_ROUTES, ...SERVICE_ROUTES].join("','")}']) order by 1`,
        );
        assert.equal(grants.length, 7);
        for (const g of grants) {
          assert.equal(g.anon, false, `${g.proname} anon`);
          assert.equal(g.authed, USER_ROUTES.includes(g.proname), `${g.proname} authenticated`);
        }
        for (const g of grants.filter((x) => SERVICE_ROUTES.includes(x.proname)))
          assert.equal(g.service, true);
        const privateFns = rowsOf(
          sql,
          `select p.proname from pg_proc p where p.pronamespace='private'::regnamespace and p.prokind='f' and p.proname ~ '^(renewal_|alert_|absence_|gym_open_dates|gym_eligible_days|gym_streak_weeks)' and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))`,
        );
        assert.deepEqual(
          privateFns,
          [],
          'the helper functions are not callable by a signed-in role',
        );
      },
    );
    await check(
      'H1: the new tables hold no staff-typed free text: every text column is held by a check constraint, a note on a command is refused, and audit rows carry ids and codes only',
      async () => {
        ready();
        const free = rowsOf(
          sql,
          `select c.relname||'.'||a.attname col from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='private'::regnamespace and c.relname in (${NEW_TABLES.map((x) => `'${x}'`).join(',')}) and a.attnum>0 and not a.attisdropped and a.atttypid in ('text'::regtype,'text[]'::regtype,'jsonb'::regtype) and not exists(select 1 from pg_constraint k where k.conrelid=c.oid and k.contype='c' and a.attnum=any(k.conkey))`,
        );
        assert.deepEqual(
          free,
          [],
          'a text column with no check constraint could hold what a person typed',
        );
        const calls = ok(await callsOf(h, owner, gym), 'calls');
        const a = [...calls.absenceHigh, ...calls.absenceLow][0];
        for (const extra of [{ note: 'x' }, { reason: 'x' }, { comment: 'x' }])
          assert.equal(
            (await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id, ...extra })).status,
            422,
          );
        ok(await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id, days: 3 }), 'snooze');
        const audit = rowsOf(
          sql,
          `select kind,detail from public.gym_audit where gym_id='${gym}' and kind ~ '^(coverage|alert)\\.'`,
        );
        assert.ok(audit.length >= 8);
        const allowed = new Set([
          'alertId',
          'date',
          'state',
          'previous',
          'disposition',
          'verification',
          'basis',
          'days',
          'snoozedUntil',
          'outcomeId',
        ]);
        for (const row of audit)
          for (const k of Object.keys(row.detail))
            assert.ok(allowed.has(k), `${row.kind} audit key ${k}`);
      },
    );
    await check(
      'every new table is registered for export and erasure and kept with the gym record; no personal table has a trigger or policy that reaches them',
      async () => {
        ready();
        const entities = rowsOf(
          sql,
          `select entity,disposition,erase from private.personal_entities where relation in (${NEW_TABLES.map((x) => `'private.${x}'`).join(',')}) order by 1`,
        );
        assert.deepEqual(
          entities.map((e) => e.entity),
          [...NEW_TABLES].sort(),
        );
        for (const e of entities) assert.deepEqual([e.disposition, e.erase], ['exclude', 'keep']);
        const policies = sql(
          `select count(*) from pg_policies where schemaname='public' and (qual ~ '(gym_alerts|gym_alert_outcomes|gym_coverage_days|renewal_reminders)' or with_check ~ '(gym_alerts|gym_alert_outcomes|gym_coverage_days|renewal_reminders)')`,
        );
        assert.equal(policies, '0');
        assert.ok(stranger);
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym retention privacy', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
