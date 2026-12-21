import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { invokedDirectly } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  freezeCmd,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  revision,
  today,
} from './gym-fixtures.mjs';
import { adminPhoneAccount, claim, sendInvite, sqlOn } from './g18-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import {
  MY_VISIT_KEYS,
  ageLink,
  checkin,
  daysPlan,
  goodCheckin,
  holdGymLock,
  linkedAdult,
  myVisits,
  noonOn,
  posterCmd,
  staffVisits,
  term,
} from './g19-fixtures.mjs';

// G19.api, part 3: participation eligibility is decided from the evidence AT OCCURRENCE and kept as numbered versions. A later normal expiry,
// a renewal, a future freeze, an archive or an unlink changes nothing; a backdated freeze, a backdated cancellation or a mistaken age
// correction appends a version with its reason; only an explicit correction can make a visit eligible again. Member routes carry a pinned key
// set and no staff-typed or device text. Written BEFORE the migrations (red first): see docs/evidence/G19.api/red.txt.

const FIXTURE = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/visit-eligibility.v1.json', import.meta.url),
    'utf8',
  ),
);

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger, otherOwner] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger', 'other-owner'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const gymB = await createGym(h, otherOwner, gyms);
    const plan60 = await daysPlan(h, owner, gym, 60);
    const plan30 = await daysPlan(h, owner, gym, 30);
    const plan10 = await daysPlan(h, owner, gym, 10);
    const numberOf = (memberId) =>
      Number(sql(`select number from public.gym_members where id='${memberId}'`));
    const day = (offset) => today(offset);
    const importAt = (user, memberId, date, ext = randomUUID(), device = 'door-1') =>
      gymCmd(h, user, gym, 'visit.import', {
        deviceId: device,
        rows: [
          { externalEventId: ext, memberNumber: numberOf(memberId), occurredAt: noonOn(date) },
        ],
      });
    /** The staff view of a member's visits keyed by local date (one counting visit each in these fixtures). */
    const byDate = async (memberId) => {
      const out = ok(await staffVisits(h, owner, gym, { member: memberId }), 'gym_visits_v1');
      return Object.fromEntries(out.visits.map((v) => [v.localDate, v]));
    };
    const versions = (memberId) =>
      Number(
        sql(
          `select count(*) from private.gym_visit_eligibility e join public.gym_visits v on v.id=e.visit_id where v.member_id='${memberId}'`,
        ),
      );
    const rebuild = (user, memberId, cause = 'membership_correction', id = randomUUID()) =>
      gymCmd(h, user, gym, 'visit.rebuild', { memberId, cause }, id);
    const aged = async (label, planId, startsOn) => {
      const person = await linkedAdult(h, sql, owner, gym, notices, label);
      ageLink(sql, person.memberId, 60);
      const membershipId = await term(h, owner, gym, person.memberId, planId, startsOn);
      return { ...person, membershipId };
    };

    // ---------------------------------------------------------------- the decision itself, one fixture for the server and the app
    await check(
      'the eligibility decision gives the fixture answer for every case (the same file the TypeScript reference is tested against)',
      async () => {
        assert.ok(FIXTURE.cases.length >= 16);
        for (const c of FIXTURE.cases) {
          const i = c.input;
          const out = JSON.parse(
            sql(
              `select private.visit_eligibility_decision(${i.adult},${i.linked},${i.archived},${i.membership},${i.frozen},'${i.verificationClass}',${i.timeReviewOpen},${i.rejected})::text`,
            ),
          );
          assert.deepEqual(out, c.expect, c.name);
        }
      },
    );

    // ---------------------------------------------------------------- a later expiry changes nothing
    await check(
      'historical eligibility survives a later expiry, a renewal, a future freeze, an archive and an unlink: three eligible visits keep version 1',
      async () => {
        const x = await aged('Expired later', plan30, day(-40));
        for (const offset of [-20, -15, -12])
          ok(await importAt(owner, x.memberId, day(offset)), `import ${offset}`);
        let rows = await byDate(x.memberId);
        for (const offset of [-20, -15, -12]) {
          assert.equal(rows[day(offset)].eligible, true, `${day(offset)} is eligible`);
          assert.equal(rows[day(offset)].eligibilityVersion, 1);
          assert.deepEqual(rows[day(offset)].reasons, []);
        }
        const terms = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: x.memberId }, owner.token),
          'account',
        ).memberships;
        assert.ok(terms[0].ends_on < day(0), 'the term really has expired by now');
        const baseline = versions(x.memberId);
        assert.equal(baseline, 3);
        const unchanged = ok(await rebuild(owner, x.memberId), 'rebuild with nothing changed');
        assert.deepEqual(unchanged, { memberId: x.memberId, examined: 3, changed: 0 });
        const renewal = await term(h, owner, gym, x.memberId, plan30, day(0));
        const future = randomUUID();
        ok(
          await freezeCmd(h, owner, gym, 'request', {
            memberId: x.memberId,
            freezeId: future,
            membershipId: renewal,
            startsOn: day(5),
            endsOn: day(7),
            reason: 'Fixture later freeze',
          }),
          'freeze request',
        );
        const pv = ok(
          await freezeCmd(
            h,
            owner,
            gym,
            'approve',
            { memberId: x.memberId, freezeId: future, shiftRenewals: false },
            { preview: true },
          ),
          'preview',
        );
        ok(
          await freezeCmd(h, owner, gym, 'approve', {
            memberId: x.memberId,
            freezeId: future,
            shiftRenewals: false,
            previewHash: pv.previewHash,
          }),
          'approve',
        );
        ok(
          await gymCmd(h, owner, gym, 'member.archive', {
            memberId: x.memberId,
            expectedRevision: await revision(h, x.memberId),
            archived: true,
          }),
          'archive',
        );
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, x.user.token), 'unlink');
        assert.equal(versions(x.memberId), baseline, 'no event produced a new version by itself');
        ok(await rebuild(owner, x.memberId, 'link_correction'), 'explicit link rebuild');
        ok(
          await rebuild(owner, x.memberId, 'membership_correction'),
          'explicit membership rebuild',
        );
        rows = await byDate(x.memberId);
        for (const offset of [-20, -15, -12]) {
          assert.equal(rows[day(offset)].eligible, true, `${day(offset)} is still eligible`);
          assert.equal(rows[day(offset)].eligibilityVersion, 1);
        }
        assert.equal(
          versions(x.memberId),
          baseline,
          'the explicit rebuilds found nothing to change',
        );
      },
    );

    // ---------------------------------------------------------------- a backdated freeze rebuilds that history, with a reason
    await check(
      'a backdated freeze invalidates only the visit it covers: a new version with the reason, the audit, and the history readable by staff and by the member',
      async () => {
        const f = await aged('Backdated freeze', plan60, day(-30));
        for (const offset of [-10, -9, -8, -7])
          ok(await importAt(owner, f.memberId, day(offset)), `import ${offset}`);
        const freezeId = randomUUID();
        ok(
          await freezeCmd(h, owner, gym, 'request', {
            memberId: f.memberId,
            freezeId,
            membershipId: f.membershipId,
            startsOn: day(-9),
            endsOn: day(-7),
            reason: 'Fixture backdated freeze',
          }),
          'request',
        );
        const pv = ok(
          await freezeCmd(
            h,
            owner,
            gym,
            'approve',
            { memberId: f.memberId, freezeId, shiftRenewals: false },
            { preview: true },
          ),
          'preview',
        );
        const audits = Number(
          sql(
            `select count(*) from public.gym_audit where gym_id='${gym}' and kind='visit.rebuilt'`,
          ),
        );
        ok(
          await freezeCmd(h, owner, gym, 'approve', {
            memberId: f.memberId,
            freezeId,
            shiftRenewals: false,
            previewHash: pv.previewHash,
          }),
          'approve',
        );
        const rows = await byDate(f.memberId);
        for (const offset of [-9, -8]) {
          assert.equal(rows[day(offset)].eligible, false);
          assert.deepEqual(rows[day(offset)].reasons, ['frozen']);
          assert.equal(rows[day(offset)].eligibilityVersion, 2);
        }
        for (const offset of [-10, -7]) {
          assert.equal(rows[day(offset)].eligible, true);
          assert.equal(
            rows[day(offset)].eligibilityVersion,
            1,
            `${day(offset)} was not covered by the freeze`,
          );
        }
        assert.deepEqual(
          rows[day(-9)].versions.map((v) => [v.version, v.eligible, v.cause]),
          [
            [1, true, 'occurrence'],
            [2, false, 'backdated_freeze'],
          ],
        );
        assert.equal(
          Number(
            sql(
              `select count(*) from public.gym_audit where gym_id='${gym}' and kind='visit.rebuilt'`,
            ),
          ),
          audits + 2,
          'one audit row for each of the two changed visits',
        );
        const mine = ok(await myVisits(h, f.user, gym), 'mine').visits.find(
          (v) => v.localDate === day(-9),
        );
        assert.equal(mine.eligible, false);
        assert.deepEqual(mine.reasons, ['frozen']);
        assert.equal(mine.eligibilityVersion, 2);
        // Ending the freeze again never raises an old visit by itself; an explicit correction does, as a third version.
        sql(`update public.gym_freezes set status='cancelled' where id='${freezeId}'`);
        assert.equal(
          (await byDate(f.memberId))[day(-9)].eligibilityVersion,
          2,
          'a cancelled freeze alone does not upgrade',
        );
        const fixed = ok(await rebuild(manager, f.memberId), 'explicit correction');
        assert.equal(fixed.changed, 2);
        const after = (await byDate(f.memberId))[day(-9)];
        assert.equal(after.eligible, true);
        assert.equal(after.eligibilityVersion, 3);
        assert.deepEqual(
          after.versions.map((v) => v.cause),
          ['occurrence', 'backdated_freeze', 'membership_correction'],
        );
      },
    );
    await check(
      'a backdated cancellation and a mistaken age correction each append a version for exactly the visits they cover',
      async () => {
        const c = await aged('Backdated cancel', plan60, day(-30));
        for (const offset of [-12, -11, -10])
          ok(await importAt(owner, c.memberId, day(offset)), `import ${offset}`);
        const membershipRevision = Number(
          sql(`select revision from public.gym_memberships where id='${c.membershipId}'`),
        );
        ok(
          await gymCmd(h, owner, gym, 'membership.cancel', {
            memberId: c.memberId,
            expectedRevision: await revision(h, c.memberId),
            membershipId: c.membershipId,
            membershipRevision,
            effectiveDate: day(-11),
            reason: 'Fixture backdated cancellation',
          }),
          'cancel',
        );
        let rows = await byDate(c.memberId);
        assert.equal(rows[day(-12)].eligibilityVersion, 1);
        assert.equal(rows[day(-12)].eligible, true);
        for (const offset of [-11, -10]) {
          assert.equal(rows[day(offset)].eligible, false);
          assert.deepEqual(rows[day(offset)].reasons, ['no_active_membership']);
          assert.equal(rows[day(offset)].versions.at(-1).cause, 'backdated_cancellation');
        }
        const a = await aged('Age correction', plan60, day(-30));
        for (const offset of [-6, -5])
          ok(await importAt(owner, a.memberId, day(offset)), `import ${offset}`);
        const rev = await revision(h, a.memberId);
        const out = await gymCmd(h, owner, gym, 'member.save', {
          memberId: a.memberId,
          expectedRevision: rev,
          name: 'Age correction',
          ageStatus: 'unknown',
          joinedOn: day(-60),
          noticeVersion: 'dev',
          phone: sql(`select phone from public.gym_members where id='${a.memberId}'`),
        });
        ok(out, 'age mistaken');
        rows = await byDate(a.memberId);
        for (const offset of [-6, -5]) {
          assert.deepEqual(rows[day(offset)].reasons, ['not_adult']);
          assert.equal(rows[day(offset)].versions.at(-1).cause, 'age_correction');
        }
        ok(
          await gymCmd(h, owner, gym, 'member.save', {
            memberId: a.memberId,
            expectedRevision: await revision(h, a.memberId),
            name: 'Age correction',
            ageStatus: 'adult',
            joinedOn: day(-60),
            noticeVersion: 'dev',
            phone: sql(`select phone from public.gym_members where id='${a.memberId}'`),
          }),
          'age restored',
        );
        assert.equal(
          (await byDate(a.memberId))[day(-6)].eligible,
          false,
          'restoring the age does not raise old visits by itself',
        );
        ok(await rebuild(owner, a.memberId, 'age_correction'), 'explicit age correction');
        assert.equal((await byDate(a.memberId))[day(-6)].eligible, true);
      },
    );
    await check(
      'a renewal never makes a lapsed visit eligible; only an explicit correction over a backdated term does, with a new version and the audit',
      async () => {
        const d = await aged('Lapsed then renewed', plan30, day(-60));
        ok(await importAt(owner, d.memberId, day(-20)), 'import into the gap');
        assert.deepEqual((await byDate(d.memberId))[day(-20)].reasons, ['no_active_membership']);
        await term(h, owner, gym, d.memberId, plan30, day(-5));
        ok(await rebuild(owner, d.memberId), 'rebuild after a late renewal');
        let row = (await byDate(d.memberId))[day(-20)];
        assert.equal(row.eligible, false, 'the renewal does not cover that day');
        assert.equal(row.eligibilityVersion, 1);
        const backdated = await term(h, owner, gym, d.memberId, plan10, day(-25));
        assert.ok(backdated);
        assert.equal(
          (await byDate(d.memberId))[day(-20)].eligibilityVersion,
          1,
          'issuing the backdated term changes nothing by itself',
        );
        const audits = Number(
          sql(
            `select count(*) from public.gym_audit where gym_id='${gym}' and kind='visit.rebuilt'`,
          ),
        );
        const out = ok(await rebuild(owner, d.memberId), 'explicit correction');
        assert.equal(out.changed, 1);
        row = (await byDate(d.memberId))[day(-20)];
        assert.equal(row.eligible, true);
        assert.equal(row.eligibilityVersion, 2);
        assert.equal(row.versions.at(-1).cause, 'membership_correction');
        assert.equal(
          Number(
            sql(
              `select count(*) from public.gym_audit where gym_id='${gym}' and kind='visit.rebuilt'`,
            ),
          ),
          audits + 1,
        );
      },
    );

    await check(
      'an automatic correction (an age change) re-reads a lapsed visit but never raises it, even when a backdated term now covers it',
      async () => {
        const d = await aged('Auto never raises', plan30, day(-60));
        ok(await importAt(owner, d.memberId, day(-20)), 'import into the gap');
        await term(h, owner, gym, d.memberId, plan10, day(-25));
        sql(`update public.gym_members set age_status='unknown' where id='${d.memberId}'`);
        sql(`update public.gym_members set age_status='adult' where id='${d.memberId}'`);
        const row = (await byDate(d.memberId))[day(-20)];
        assert.equal(row.eligible, false);
        assert.ok(row.reasons.includes('no_active_membership'), row.reasons.join(','));
        assert.deepEqual(
          row.versions.map((v) => v.cause),
          ['occurrence', 'age_correction'],
          'the age change was written down once; the way back raised nothing',
        );
      },
    );

    // ---------------------------------------------------------------- linked and archived at occurrence
    await check(
      'linked at occurrence: a visit from before the link stays not_linked after the claim, a visit after the claim ranks',
      async () => {
        const phone = nextPhone();
        const user = await adminPhoneAccount(h, notices, { phone });
        const memberId = randomUUID();
        ok(
          await gymCmd(h, owner, gym, 'member.save', {
            memberId,
            name: 'Linked later',
            phone,
            ageStatus: 'adult',
            joinedOn: day(-60),
            noticeVersion: 'dev',
          }),
          'member.save',
        );
        await term(h, owner, gym, memberId, plan60, day(-30));
        ok(await importAt(owner, memberId, day(-3)), 'before the link');
        const sent = await sendInvite(h, sql, owner, gym, memberId);
        assert.equal(ok(await claim(h, user, sent.code), 'claim').status, 'linked');
        const before = (await byDate(memberId))[day(-3)];
        assert.deepEqual(before.reasons, ['not_linked']);
        ok(await rebuild(owner, memberId, 'link_correction'), 'explicit link rebuild');
        assert.equal(
          (await byDate(memberId))[day(-3)].eligible,
          false,
          'the claim does not reach back',
        );
        const poster = ok(await posterCmd(h, owner, gym, 'poster.issue'), 'poster').payload;
        const now = ok(
          await checkin(h, user, gym, goodCheckin(poster)),
          'check-in after the claim',
        );
        assert.equal(now.eligible, true);
      },
    );
    await check(
      'archived at occurrence: a visit before the archive keeps its eligibility, a visit while archived is kept but cannot rank',
      async () => {
        const a = await aged('Archived later', plan60, day(-30));
        ok(
          await gymCmd(h, owner, gym, 'member.archive', {
            memberId: a.memberId,
            expectedRevision: await revision(h, a.memberId),
            archived: true,
          }),
          'archive',
        );
        const earlier = ok(
          await gymCmd(h, desk, gym, 'visit.record', {
            memberId: a.memberId,
            visitId: randomUUID(),
            occurredAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          }),
          'before the archive',
        );
        assert.equal(earlier.eligible, true, 'it occurred before the member was archived');
        const during = ok(
          await gymCmd(h, desk, gym, 'visit.record', {
            memberId: a.memberId,
            visitId: randomUUID(),
            occurredAt: new Date().toISOString(),
          }),
          'while archived',
        );
        assert.equal(during.eligible, false);
        assert.deepEqual(during.reasons, ['archived']);
        assert.equal(
          sql(`select count(*) from public.gym_visits where member_id='${a.memberId}'`),
          '2',
          'the operational records are kept',
        );
      },
    );

    // ---------------------------------------------------------------- append-only evidence, with no personal data
    await check(
      'eligibility versions are append-only and carry no name, number or birth date; the rebuild is for owner and manager only',
      async () => {
        const target = await aged('Reconciled once', plan60, day(-30));
        ok(
          await gymCmd(h, owner, gym, 'visit.reconcile', {
            visitId: randomUUID(),
            memberId: target.memberId,
            originalOperationId: randomUUID(),
            originalActorId: desk.id,
            occurredAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
            decision: 'reject',
          }),
          'a reconciliation to try to edit',
        );
        const err = sql.fails(`update private.gym_visit_eligibility set eligible=not eligible`);
        assert.match(err, /append-only/i);
        assert.match(sql.fails(`delete from private.gym_visit_eligibility`), /append-only/i);
        assert.match(
          sql.fails(`update private.gym_visit_reconciliations set decision='accept'`),
          /append-only/i,
        );
        assert.match(sql.fails(`delete from private.gym_visit_reconciliations`), /append-only/i);
        assert.match(sql.fails(`truncate private.gym_visit_reconciliations`), /append-only/i);
        assert.match(sql.fails(`truncate private.gym_poster_keys`), /append-only/i);
        assert.match(sql.fails(`truncate private.gym_member_state_events`), /append-only/i);
        assert.match(
          sql.fails(`update private.gym_poster_keys set issued_by=issued_by`),
          /revoked/i,
        );
        const keys = sql(
          `select string_agg(distinct k,',' order by k) from private.gym_visit_eligibility e, jsonb_object_keys(e.evidence) k`,
        );
        assert.equal(
          keys,
          'adult,archived,frozen,linked,membership,membershipId,membershipRevision,verificationClass',
        );
        for (const needle of ['1990-05-01', '+919', 'Expired later']) {
          const holding = sql(
            `select string_agg(t.rel,',') from (select c.oid::regclass::text rel from pg_class c where c.relkind='r' and c.relname ~ '^gym_visit_(eligibility|meta|days|reconciliations)$' and c.relnamespace='private'::regnamespace) t where (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s x where x::text like %L', t.rel, '%${needle}%'), false, true, '')))[1]::text::int > 0`,
          );
          assert.equal(holding, '', `${needle} appears in ${holding}`);
        }
        const m = await aged('Rebuild roles', plan60, day(-30));
        assert.equal((await rebuild(desk, m.memberId)).status, 403);
        assert.equal((await rebuild(m.user, m.memberId)).status, 403);
        assert.equal((await rebuild(stranger, m.memberId)).status, 404);
        assert.equal((await rebuild(otherOwner, m.memberId)).status, 404);
        assert.equal((await rebuild(owner, m.memberId, 'because')).status, 422);
      },
    );

    // ---------------------------------------------------------------- one counting visit under concurrency
    await check(
      'parallel scans of one member on one day leave exactly one counting visit and keep every event',
      async () => {
        const p = await aged('Parallel', plan60, day(-5));
        const poster = ok(await posterCmd(h, owner, gym, 'poster.issue'), 'poster').payload;
        const instant = new Date().toISOString();
        const outs = await Promise.all(
          Array.from({ length: 8 }, () =>
            checkin(h, p.user, gym, goodCheckin(poster, { occurredAt: instant })),
          ),
        );
        const answers = outs.map((o) => ok(o, 'parallel scan'));
        assert.equal(answers.filter((a) => a.counted).length, 1, 'exactly one event counts');
        assert.equal(
          new Set(answers.map((a) => a.visitId)).size,
          1,
          'every answer names the same counting visit',
        );
        assert.equal(
          sql(`select count(*) from public.gym_visits where member_id='${p.memberId}'`),
          '8',
        );
        assert.equal(
          sql(`select count(*) from private.gym_visit_days where member_id='${p.memberId}'`),
          '1',
        );
      },
    );

    await check(
      'check-ins and staff visits of one gym are handled one at a time: both wait while another session holds the gym lock',
      async () => {
        const p = await aged('Lock', plan60, day(-5));
        const poster = ok(await posterCmd(h, owner, gym, 'poster.issue'), 'poster').payload;
        const waits = async (send) => {
          const holder = holdGymLock(options, gym, 4);
          await holder.ready;
          const started = Date.now();
          const pending = send();
          const early = await Promise.race([
            pending.then(() => 'done'),
            new Promise((resolve) => setTimeout(() => resolve('waiting'), 1500)),
          ]);
          assert.equal(early, 'waiting', 'the request must wait for the gym lock');
          const out = await pending;
          assert.ok(Date.now() - started >= 1500);
          await holder.done;
          return out;
        };
        ok(
          await waits(() => checkin(h, p.user, gym, goodCheckin(poster))),
          'check-in after the lock',
        );
        ok(
          await waits(() =>
            gymCmd(h, owner, gym, 'visit.record', {
              memberId: p.memberId,
              visitId: randomUUID(),
              occurredAt: new Date().toISOString(),
            }),
          ),
          'staff visit after the lock',
        );
      },
    );

    // ---------------------------------------------------------------- what a member may see
    await check(
      'a member reads their visits through pinned keys only; device ids, external events, actors and the evidence stay staff-side, on every route including the card',
      async () => {
        const m = await aged('Member pins', plan60, day(-30));
        const device = 'DEVICE-SENTINEL-G19';
        const ext = 'EXTERNAL-SENTINEL-G19';
        ok(await importAt(owner, m.memberId, day(-4), ext, device), 'import with sentinels');
        const staff = ok(await staffVisits(h, desk, gym, { member: m.memberId }), 'staff list')
          .visits[0];
        assert.equal(staff.deviceId, device, 'staff see the device and the event');
        assert.equal(staff.externalEventId, ext);
        const other = await aged('Someone else', plan60, day(-30));
        ok(await importAt(owner, other.memberId, day(-3)), 'another member visit in the same gym');
        const mine = ok(await myVisits(h, m.user, gym), 'my visits');
        assert.equal(
          mine.visits.length,
          Number(sql(`select count(*) from public.gym_visits where member_id='${m.memberId}'`)),
          'only their own visits',
        );
        for (const v of mine.visits)
          assert.equal(
            sql(`select member_id from public.gym_visits where id='${v.id}'`),
            m.memberId,
          );
        for (const table of [
          'gym_poster_keys',
          'gym_visit_meta',
          'gym_visit_days',
          'gym_visit_eligibility',
          'gym_visit_reconciliations',
          'gym_member_state_events',
        ])
          assert.equal(
            sql(
              `select bool_or(has_table_privilege(r,'private.${table}',p)) from unnest(array['anon','authenticated']) r, unnest(array['select','insert','update','delete']) p`,
            ),
            'f',
            `${table} is closed to every signed-in role`,
          );
        assert.deepEqual(Object.keys(mine), ['visits']);
        for (const v of mine.visits) assert.deepEqual(Object.keys(v).sort(), MY_VISIT_KEYS);
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, m.user.token), 'card');
        const account = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m.memberId }, m.user.token),
          'account',
        );
        const direct = await h.call('/rest/v1/gym_visits?select=*', { token: m.user.token });
        const privateTables = await Promise.all(
          [
            'gym_visit_meta',
            'gym_visit_days',
            'gym_visit_eligibility',
            'gym_poster_keys',
            'gym_visit_reconciliations',
          ].map((t) => h.call(`/rest/v1/${t}?select=*`, { token: m.user.token })),
        );
        for (const [label, body] of [
          ['visits', mine],
          ['card', card],
          ['account', account],
          ['direct', direct.data],
          ...privateTables.map((r, i) => [`private ${i}`, r.data]),
        ]) {
          const text = JSON.stringify(body);
          assert.equal(/SENTINEL/.test(text), false, `${label} shows a device or event id`);
        }
        assert.deepEqual(direct.data, [], 'the visit table itself is closed to a member');
        for (const r of privateTables)
          assert.notEqual(r.status, 200, 'a private table is not exposed');
        assert.deepEqual(
          Object.keys(card.visits[0]).sort(),
          [
            'eligible',
            'gym_id',
            'id',
            'local_date',
            'member_id',
            'occurred_at',
            'received_at',
            'source',
            'verification',
          ],
          'the member card keeps exactly its G18 visit keys',
        );
        assert.equal((await staffVisits(h, m.user, gym)).status, 403);
        assert.equal((await staffVisits(h, stranger, gym)).status, 404);
        assert.equal(
          (await myVisits(h, desk, gym)).status,
          404,
          'a staff member who is not linked has no visits of their own',
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym visit eligibility', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
