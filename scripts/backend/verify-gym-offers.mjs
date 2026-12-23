import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  today,
} from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import { adminPhoneAccount, sqlOn } from './g18-fixtures.mjs';
import { exerciseDraft } from './plans-harness.mjs';
import {
  accept,
  decline,
  dayDraft,
  GLOBAL_BENCH,
  GLOBAL_SQUAT,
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
  refusal,
  rxDraft,
  saveTemplate,
  sendOffer,
  SOURCE_KEYS,
  sources,
  STAFF_OFFER_KEYS,
  templateBody,
  templateOf,
  templates,
} from './g21-fixtures.mjs';

// G21.api: owner and manager programme offers and member-owned copies (PRD 6, 16.2; AC26). A gym template has numbered, immutable versions;
// an offer names one version; accepting deep-copies exactly that version into the member's own programmes, once, with provenance. The gym
// sees the offer's status only. Privacy (what staff can never read) is verify-gym-offer-privacy.mjs. Every account, gym and offer is synthetic.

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
    const asMember = (user) => ({ ...user, timezone: 'Asia/Kolkata' });
    const adult = async (name, gymId = gym, by = owner) =>
      linkedAdult(h, sql, by, gymId, notices, name);
    // The content of one version: what must never change once saved (the head's latestVersion and position may).
    const content = (d) => ({
      version: d.version,
      name: d.name,
      description: d.description,
      days: d.days,
    });
    const count = (table, where) => Number(sql(`select count(*) from ${table} where ${where}`));
    const versionRows = (templateId) =>
      count('private.gym_programme_template_versions', `template_id='${templateId}'`);

    // ---------------------------------------------------------------- templates
    const first = await saveTemplate(h, owner, gym, { name: 'Strength block' });
    await check(
      'template.save: a first save is version 1, a replay by command id adds nothing, and a reused command id with other input is refused',
      async () => {
        assert.equal(first.out.version, 1);
        assert.deepEqual(Object.keys(first.out).sort(), [
          'archived',
          'name',
          'position',
          'templateId',
          'version',
        ]);
        const body = templateBody({ name: 'Replay block' });
        const id = randomUUID();
        const one = ok(await progCmd(h, owner, gym, 'template.save', body, id), 'first');
        const again = ok(await progCmd(h, owner, gym, 'template.save', body, id), 'replay');
        assert.deepEqual(again, one);
        assert.equal(versionRows(body.templateId), 1);
        const other = await progCmd(
          h,
          owner,
          gym,
          'template.save',
          { ...body, name: 'Changed' },
          id,
        );
        assert.equal(other.ok, false);
        assert.equal(versionRows(body.templateId), 1);
      },
    );
    await check(
      'template.save validation: an invalid template is 422 and stores nothing',
      async () => {
        const good = templateBody();
        const bad = {
          'no days': { days: [] },
          'days not an array': { days: 'x' },
          'a day without an exercise only': { days: [dayDraft('Empty', [])] },
          'too many days': {
            days: Array.from({ length: 15 }, (_, i) => dayDraft(`Day ${i}`)),
          },
          'too many exercises in a day': {
            days: [
              dayDraft(
                'Big',
                Array.from({ length: 31 }, () => rxDraft()),
              ),
            ],
          },
          'blank name': { name: '   ' },
          'long name': { name: 'x'.repeat(101) },
          'long description': { description: 'x'.repeat(2001) },
          'long staff note': { staffNote: 'x'.repeat(501) },
          'name not text': { name: 7 },
          'an unknown day key': { days: [{ ...dayDraft('A'), colour: 'red' }] },
          'an unknown prescription key': { days: [dayDraft('A', [{ ...rxDraft(), note: 'x' }])] },
          'zero sets': { days: [dayDraft('A', [rxDraft(GLOBAL_BENCH, { sets: 0 })])] },
          'reps min over max': {
            days: [dayDraft('A', [rxDraft(GLOBAL_BENCH, { repsMin: 12, repsMax: 8 })])],
          },
          'a fractional rep count': {
            days: [dayDraft('A', [rxDraft(GLOBAL_BENCH, { repsMin: 1.5 })])],
          },
          'a duplicate prescription id': (() => {
            const r = rxDraft();
            return { days: [dayDraft('A', [r, { ...r }])] };
          })(),
          'a duplicate day id': (() => {
            const d = dayDraft('A');
            return { days: [d, { ...d }] };
          })(),
          'a weekday out of range': { days: [dayDraft('A', [rxDraft()], { weekdays: [9] })] },
          'an unknown exercise': { days: [dayDraft('A', [rxDraft(randomUUID())])] },
          'a non-uuid template id': { templateId: 'nope' },
          'a negative base version': { baseVersion: -1 },
          'a text base version': { baseVersion: 'one' },
        };
        for (const [what, change] of Object.entries(bad)) {
          const body = { ...good, templateId: randomUUID(), ...change };
          const out = await progCmd(h, owner, gym, 'template.save', body);
          assert.equal(out.status, 422, `${what}: ${brief(out)}`);
          if (body.templateId !== 'nope')
            assert.equal(
              count('private.gym_programme_templates', `id='${body.templateId}'`),
              0,
              what,
            );
        }
      },
    );
    await check(
      "template.save: a template uses catalogue exercises only; the owner's own custom exercise is refused and leaks nothing",
      async () => {
        const custom = randomUUID();
        ok(
          await memberOp(h, owner, 'exercise.save', custom, 0, {
            exercise: exerciseDraft(custom, { name: `OWNER-PRIVATE-${custom.slice(0, 8)}` }),
          }),
          'custom exercise',
        );
        const body = templateBody({ days: [dayDraft('A', [rxDraft(custom)])] });
        const out = await progCmd(h, owner, gym, 'template.save', body);
        assert.equal(out.status, 422, brief(out));
        assert.equal(refusal(out).hint, 'exercise_unavailable');
        assert.equal(count('private.gym_programme_templates', `id='${body.templateId}'`), 0);
        // An archived catalogue-style row cannot be used either: only live catalogue versions.
        const missing = templateBody({
          days: [dayDraft('A', [rxDraft(GLOBAL_BENCH, { exerciseVersion: 99 })])],
        });
        assert.equal((await progCmd(h, owner, gym, 'template.save', missing)).status, 422);
      },
    );
    let v2;
    await check(
      'template versions: a second save is version 2 and version 1 is unchanged; a stale base version is 409 version_changed',
      async () => {
        const v1 = content(ok(await templateOf(h, owner, gym, first.templateId, 1), 'v1'));
        const body = {
          ...first.body,
          baseVersion: 1,
          name: 'Strength block, second edition',
          days: [dayDraft('Pull day', [rxDraft(GLOBAL_SQUAT, { sets: 5 })])],
        };
        v2 = ok(await progCmd(h, owner, gym, 'template.save', body), 'v2');
        assert.equal(v2.version, 2);
        assert.deepEqual(
          content(ok(await templateOf(h, owner, gym, first.templateId, 1), 'v1 again')),
          v1,
        );
        const head = ok(await templateOf(h, owner, gym, first.templateId), 'head');
        assert.equal(head.version, 2);
        assert.equal(head.latestVersion, 2);
        assert.equal(head.name, 'Strength block, second edition');
        const stale = await progCmd(h, owner, gym, 'template.save', { ...body, baseVersion: 1 });
        assert.deepEqual(refusal(stale), { status: 409, hint: 'version_changed' });
        const alien = await progCmd(h, owner, gym, 'template.save', { ...body, baseVersion: 0 });
        assert.deepEqual(
          refusal(alien),
          { status: 409, hint: 'template_exists' },
          'creating over an existing template id is a conflict',
        );
        assert.equal(versionRows(first.templateId), 2);
        assert.equal(
          (await templateOf(h, owner, gym, first.templateId, 9)).status,
          404,
          'an unknown version is 404',
        );
      },
    );
    await check(
      'template reads: the list carries pinned keys, an archived filter works and positions are in order',
      async () => {
        const second = await saveTemplate(h, manager, gym, { name: 'Second template' });
        const list = ok(await templates(h, owner, gym), 'list');
        const mine = list.find((t) => t.id === first.templateId);
        assert.deepEqual(Object.keys(mine).sort(), [
          'archived',
          'dayCount',
          'description',
          'exerciseCount',
          'id',
          'name',
          'position',
          'updatedAt',
          'version',
          'versions',
        ]);
        assert.equal(mine.dayCount, 1);
        assert.equal(mine.exerciseCount, 1);
        assert.deepEqual(
          mine.versions.map((v) => v.version),
          [2, 1],
        );
        assert.ok(list.findIndex((t) => t.id === second.templateId) > list.indexOf(mine));
        assert.equal(ok(await templates(h, owner, gym, 'only'), 'only').length, 0);
        assert.equal((await templates(h, owner, gym, 'sideways')).status, 422);
      },
    );
    await check(
      'template archive, restore and move: idempotent, an archived template cannot be edited or newly offered, positions stay a clean sequence',
      async () => {
        const t = await saveTemplate(h, owner, gym, { name: 'Archive me' });
        const arch = (kind) => progCmd(h, owner, gym, kind, { templateId: t.templateId });
        assert.equal(ok(await arch('template.archive'), 'archive').archived, true);
        assert.equal(ok(await arch('template.archive'), 'again').archived, true);
        assert.equal(
          ok(await templates(h, owner, gym, 'only'), 'only').some((x) => x.id === t.templateId),
          true,
        );
        assert.equal(
          ok(await templates(h, owner, gym), 'default').some((x) => x.id === t.templateId),
          false,
        );
        const edit = await progCmd(h, owner, gym, 'template.save', { ...t.body, baseVersion: 1 });
        assert.deepEqual(refusal(edit), { status: 409, hint: 'template_archived' });
        const m = await adult('Archive member');
        const offer = await progCmd(h, owner, gym, 'offer.send', {
          offerId: randomUUID(),
          memberId: m.memberId,
          templateId: t.templateId,
          version: 1,
        });
        assert.deepEqual(refusal(offer), { status: 409, hint: 'template_archived' });
        assert.equal(ok(await arch('template.restore'), 'restore').archived, false);
        assert.equal(ok(await arch('template.restore'), 'restore again').archived, false);
        const all = ok(await templates(h, owner, gym), 'list');
        const ids = all.map((x) => x.id);
        const target = ids.at(-1);
        ok(
          await progCmd(h, owner, gym, 'template.move', { templateId: target, position: 0 }),
          'move',
        );
        const after = ok(await templates(h, owner, gym), 'list after');
        assert.equal(after[0].id, target);
        assert.deepEqual(
          after.map((x) => x.position),
          after.map((_, i) => i),
        );
        for (const position of [-1, 999, 'x', 1.5])
          assert.equal(
            (await progCmd(h, owner, gym, 'template.move', { templateId: target, position }))
              .status,
            422,
            String(position),
          );
      },
    );

    // ---------------------------------------------------------------- roles and tenancy
    await check(
      'roles: owner and manager manage templates and offers; front desk, a linked member, a stranger and another gym may not',
      async () => {
        const m = await adult('Roles member');
        const body = templateBody({ name: 'Role template' });
        for (const [who, user, expected] of [
          ['desk', desk, 403],
          ['member', m.user, 403],
          ['stranger', stranger, 404],
          ['other gym owner', otherOwner, 404],
        ]) {
          const out = await progCmd(h, user, gym, 'template.save', body);
          assert.equal(out.status, expected, `${who} save: ${brief(out)}`);
          const offer = await progCmd(h, user, gym, 'offer.send', {
            offerId: randomUUID(),
            memberId: m.memberId,
            templateId: first.templateId,
            version: 1,
          });
          assert.equal(offer.status, expected, `${who} offer: ${brief(offer)}`);
          assert.equal((await templates(h, user, gym)).status, expected, `${who} list`);
          assert.equal((await offersOf(h, user, gym)).status, expected, `${who} offers`);
        }
        assert.equal(count('private.gym_programme_templates', `id='${body.templateId}'`), 0);
        ok(await progCmd(h, manager, gym, 'template.save', body), 'manager save');
        ok(await offerPreview(h, manager, gym, m.memberId, first.templateId, 1), 'manager preview');
        assert.equal(
          (await progCmd(h, owner, gymB, 'template.save', templateBody())).status,
          404,
          'a foreign gym id is 404',
        );
        assert.equal(
          (await h.rpc('gym_programme_command_v1', { p_command: { gymId: gym } }, undefined)).ok,
          false,
        );
      },
    );
    await check(
      'a retired role, health or measurement key in an offer command is refused (403) at any depth',
      async () => {
        const m = await adult('Flag member');
        for (const extra of [
          { trainerId: randomUUID() },
          { assignedTrainer: 'x' },
          { healthSharing: true },
          { measurements: { weight: 1 } },
          { nested: { deeper: [{ trainerAssignment: 'x' }] } },
        ]) {
          const out = await progCmd(h, owner, gym, 'offer.send', {
            offerId: randomUUID(),
            memberId: m.memberId,
            templateId: first.templateId,
            version: 1,
            ...extra,
          });
          assert.equal(out.status, 403, `${JSON.stringify(extra)}: ${brief(out)}`);
          const t = await progCmd(h, owner, gym, 'template.save', { ...templateBody(), ...extra });
          assert.equal(t.status, 403, JSON.stringify(extra));
        }
        assert.equal(ok(await offersOf(h, owner, gym, m.memberId), 'offers').length, 0);
      },
    );

    // ---------------------------------------------------------------- offers: eligibility and sending
    await check(
      'offer preview and send: only a linked, adult, current register row is eligible, each blocker is named, and one live offer per member and template',
      async () => {
        const m = await adult('Eligible member');
        const prev = ok(
          await offerPreview(h, owner, gym, m.memberId, first.templateId, 1),
          'preview',
        );
        assert.equal(prev.eligible, true);
        assert.deepEqual(prev.blockers, []);
        assert.equal(prev.gymName, 'Disposable tenancy fixture');
        assert.equal(prev.template.version, 1);
        assert.equal(prev.template.name, 'Strength block');
        assert.deepEqual(Object.keys(prev).sort(), [
          'blockers',
          'eligible',
          'gymName',
          'memberName',
          'template',
        ]);
        // not linked: a register row with no account
        const lone = randomUUID();
        ok(
          await gymCmd(h, owner, gym, 'member.save', {
            memberId: lone,
            name: 'Unlinked row',
            phone: nextPhone(),
            ageStatus: 'adult',
            joinedOn: today(-5),
            noticeVersion: 'dev',
          }),
          'member.save',
        );
        const blocked = ok(await offerPreview(h, owner, gym, lone, first.templateId, 1), 'blocked');
        assert.deepEqual(blocked.blockers, ['not_linked']);
        assert.equal(blocked.eligible, false);
        const refused = await progCmd(h, owner, gym, 'offer.send', {
          offerId: randomUUID(),
          memberId: lone,
          templateId: first.templateId,
          version: 1,
        });
        assert.deepEqual(refusal(refused), { status: 409, hint: 'not_linked' });
        // age unknown and archived
        sql(`update public.gym_members set age_status='unknown' where id='${m.memberId}'`);
        assert.deepEqual(
          ok(await offerPreview(h, owner, gym, m.memberId, first.templateId, 1), 'unknown age')
            .blockers,
          ['not_adult'],
        );
        assert.deepEqual(
          refusal(
            await progCmd(h, owner, gym, 'offer.send', {
              offerId: randomUUID(),
              memberId: m.memberId,
              templateId: first.templateId,
              version: 1,
            }),
          ),
          { status: 409, hint: 'not_adult' },
        );
        sql(
          `update public.gym_members set age_status='adult', archived=true where id='${m.memberId}'`,
        );
        assert.deepEqual(
          ok(await offerPreview(h, owner, gym, m.memberId, first.templateId, 1), 'archived')
            .blockers,
          ['member_archived'],
        );
        sql(`update public.gym_members set archived=false where id='${m.memberId}'`);
        // a send, then the one-live-offer rule and the id rules
        const offerId = randomUUID();
        const body = { offerId, memberId: m.memberId, templateId: first.templateId, version: 1 };
        const id = randomUUID();
        const sent = ok(await progCmd(h, owner, gym, 'offer.send', body, id), 'send');
        assert.equal(sent.status, 'pending');
        assert.deepEqual(ok(await progCmd(h, owner, gym, 'offer.send', body, id), 'replay'), sent);
        assert.equal(count('private.gym_programme_offers', `member_id='${m.memberId}'`), 1);
        assert.deepEqual(
          refusal(await progCmd(h, owner, gym, 'offer.send', { ...body, offerId: randomUUID() })),
          { status: 409, hint: 'offer_pending' },
        );
        assert.deepEqual(refusal(await progCmd(h, owner, gym, 'offer.send', body)), {
          status: 409,
          hint: 'offer_id_used',
        });
        assert.deepEqual(
          ok(await offerPreview(h, owner, gym, m.memberId, first.templateId, 1), 'pending')
            .blockers,
          ['offer_pending'],
        );
        // another template, an unknown version and foreign ids
        const other = await saveTemplate(h, owner, gym, { name: 'Another template' });
        ok(
          await progCmd(h, owner, gym, 'offer.send', {
            offerId: randomUUID(),
            memberId: m.memberId,
            templateId: other.templateId,
            version: 1,
          }),
          'a second template to the same member',
        );
        const bad = (over) =>
          progCmd(h, owner, gym, 'offer.send', {
            offerId: randomUUID(),
            memberId: m.memberId,
            templateId: other.templateId,
            version: 1,
            ...over,
          });
        assert.equal((await bad({ version: 7 })).status, 404, 'unknown version');
        assert.equal((await bad({ templateId: randomUUID() })).status, 404, 'unknown template');
        assert.equal((await bad({ memberId: randomUUID() })).status, 404, 'unknown member');
        assert.equal((await bad({ version: 'x' })).status, 422, 'non-numeric version');
        assert.equal((await bad({ offerId: 'x' })).status, 422, 'bad offer id');
        const foreign = await saveTemplate(h, otherOwner, gymB, { name: 'Foreign template' });
        assert.equal(
          (await bad({ templateId: foreign.templateId })).status,
          404,
          "another gym's template",
        );
        const foreignMember = await adult('Foreign member', gymB, otherOwner);
        assert.equal(
          (await bad({ memberId: foreignMember.memberId })).status,
          404,
          "another gym's member",
        );
        assert.equal(
          (await offerPreview(h, owner, gym, m.memberId, foreign.templateId, 1)).status,
          404,
          'preview of a foreign template',
        );
      },
    );

    // ---------------------------------------------------------------- the member side
    const alice = await adult('Offer member A');
    const aliceUser = asMember(alice.user);
    let aliceOffer;
    await check(
      "the member reads offers addressed to them through pinned keys, with the offered version's content and no staff-only field",
      async () => {
        const t = await saveTemplate(h, owner, gym, {
          name: 'Member visible',
          staffNote: 'STAFF-ONLY-NOTE-READ',
        });
        aliceOffer = await sendOffer(h, owner, gym, alice.memberId, t.templateId, 1);
        const list = ok(await myOffers(h, aliceUser), 'list');
        assert.equal(list.length, 1);
        assert.deepEqual(Object.keys(list[0]).sort(), MEMBER_OFFER_KEYS);
        assert.equal(list[0].status, 'pending');
        assert.equal(list[0].available, true);
        const detail = ok(await myOffer(h, aliceUser, aliceOffer), 'detail');
        assert.deepEqual(Object.keys(detail).sort(), MEMBER_OFFER_DETAIL_KEYS);
        assert.equal(detail.days.length, 2);
        assert.equal(detail.templateName, 'Member visible');
        assert.equal(JSON.stringify([list, detail]).includes('STAFF-ONLY-NOTE'), false);
        assert.equal(JSON.stringify([list, detail]).includes(owner.id), false);
        assert.equal(
          ok(await templateOf(h, owner, gym, t.templateId), 'staff detail').staffNote,
          'STAFF-ONLY-NOTE-READ',
          'control: staff read their own note',
        );
        assert.deepEqual(ok(await myOffers(h, aliceUser, gymB), 'other gym filter'), []);
        const bob = await adult('Offer member B');
        assert.equal((await myOffer(h, asMember(bob.user), aliceOffer)).status, 404);
        assert.equal((await accept(h, asMember(bob.user), aliceOffer)).status, 404);
        assert.equal((await decline(h, asMember(bob.user), aliceOffer)).status, 404);
        assert.deepEqual(ok(await myOffers(h, asMember(bob.user)), 'bob list'), []);
        assert.equal((await myOffer(h, aliceUser, randomUUID())).status, 404);
        assert.equal((await myOffer(h, stranger, aliceOffer)).status, 404);
        assert.equal((await accept(h, owner, aliceOffer)).status, 404, 'staff cannot accept');
        assert.equal(
          ok(await offersOf(h, owner, gym, alice.memberId), 'staff list')[0].status,
          'pending',
        );
      },
    );

    // ---------------------------------------------------------------- AC26
    const tpl = await saveTemplate(h, owner, gym, {
      name: 'AC26 template',
      description: 'Version one text.',
    });
    const ac = await adult('AC26 member');
    const acUser = asMember(ac.user);
    // The member already has a current programme: acceptance must leave it current.
    const mineId = randomUUID();
    ok(
      await memberOp(h, acUser, 'programme.create', mineId, 0, {
        programme: { id: mineId, name: 'My own plan', description: '' },
      }),
      'own programme',
    );
    ok(
      await memberOp(h, acUser, 'programme.update', mineId, 1, { current: true }),
      'make it current',
    );
    let ac26Offer;
    let copyId;
    await check(
      'AC26: a v1 offer stays v1 after a v2 edit, and acceptance copies exactly version 1 into a private programme that is not current',
      async () => {
        ac26Offer = await sendOffer(h, owner, gym, ac.memberId, tpl.templateId, 1);
        const v1 = content(ok(await templateOf(h, owner, gym, tpl.templateId, 1), 'v1'));
        const body = {
          ...tpl.body,
          baseVersion: 1,
          name: 'AC26 template, edited',
          description: 'Version two text.',
          days: [dayDraft('Only day in v2', [rxDraft(GLOBAL_SQUAT, { sets: 9 })])],
        };
        assert.equal(ok(await progCmd(h, owner, gym, 'template.save', body), 'v2').version, 2);
        // the member still previews v1
        const detail = ok(await myOffer(h, acUser, ac26Offer), 'detail');
        assert.equal(detail.templateVersion, 1);
        assert.equal(detail.templateName, 'AC26 template');
        assert.equal(detail.description, 'Version one text.');
        assert.deepEqual(detail.days, v1.days);
        const out = ok(await accept(h, acUser, ac26Offer), 'accept');
        assert.equal(out.status, 'accepted');
        assert.equal(out.duplicate, false);
        copyId = out.programmeId;
        assert.deepEqual(Object.keys(out).sort(), [
          'duplicate',
          'offerId',
          'programmeId',
          'status',
        ]);
        const copy = (await programmesOf(h, acUser)).find((p) => p.id === copyId);
        assert.ok(copy, 'the member reads the copy');
        assert.equal(copy.name, 'AC26 template');
        assert.equal(copy.description, 'Version one text.');
        assert.deepEqual(copy.days, v1.days);
        assert.equal(copy.version, 1);
        assert.equal(copy.current, false);
        assert.equal(copy.archived, false);
        const own = (await programmesOf(h, acUser)).find((p) => p.id === mineId);
        assert.equal(own.current, true, "the member's current programme stays current");
        assert.equal(
          count('public.schedule_occurrences', `programme_id='${copyId}'`) +
            count('public.programme_schedules', `programme_id='${copyId}'`),
          0,
          'accepting schedules nothing',
        );
        const head = ok(await templateOf(h, owner, gym, tpl.templateId), 'head');
        assert.equal(head.version, 2, 'the template now reads v2');
        assert.deepEqual(
          content(ok(await templateOf(h, owner, gym, tpl.templateId, 1), 'v1 later')),
          v1,
        );
        const entry = ok(await offersOf(h, owner, gym, ac.memberId), 'status').find(
          (o) => o.id === ac26Offer,
        );
        assert.deepEqual(Object.keys(entry).sort(), STAFF_OFFER_KEYS);
        assert.equal(entry.status, 'accepted');
        assert.equal(entry.templateVersion, 1);
        const src = ok(await sources(h, acUser), 'sources').find((s) => s.programmeId === copyId);
        assert.deepEqual(Object.keys(src).sort(), SOURCE_KEYS);
        assert.equal(src.templateVersion, 1);
        assert.equal(src.offerId, ac26Offer);
        assert.equal(src.gymId, gym);
        assert.equal(src.gymName, 'Disposable tenancy fixture');
        assert.equal(src.templateName, 'AC26 template');
      },
    );
    await check(
      'AC26: accepting twice yields one owned copy (a repeat returns the same programme and adds no row)',
      async () => {
        const again = ok(await accept(h, acUser, ac26Offer), 'accept again');
        assert.equal(again.programmeId, copyId);
        assert.equal(again.duplicate, true);
        assert.equal(ok(await accept(h, acUser, ac26Offer), 'third').programmeId, copyId);
        const named = (await programmesOf(h, acUser)).filter((p) => p.name === 'AC26 template');
        assert.equal(named.length, 1);
        assert.equal(count('private.gym_programme_copies', `offer_id='${ac26Offer}'`), 1);
        assert.equal(count('public.programmes', `owner_id='${ac.user.id}'`), 2);
        assert.equal(
          count('private.gym_programme_events', `offer_id='${ac26Offer}' and kind='accepted'`),
          1,
          'one acceptance event',
        );
      },
    );
    await check(
      'AC26: six concurrent accepts of one offer make exactly one copy and one first answer',
      async () => {
        const t = await saveTemplate(h, owner, gym, { name: 'Concurrent template' });
        const m = await adult('Concurrent member');
        const user = asMember(m.user);
        const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        const outs = await Promise.all(Array.from({ length: 6 }, () => accept(h, user, offer)));
        for (const out of outs) assert.equal(out.ok, true, brief(out));
        assert.equal(outs.filter((o) => o.data.duplicate === false).length, 1);
        assert.equal(new Set(outs.map((o) => o.data.programmeId)).size, 1);
        assert.equal(count('private.gym_programme_copies', `offer_id='${offer}'`), 1);
        assert.equal(count('public.programmes', `owner_id='${m.user.id}'`), 1);
      },
    );
    await check('AC26: the database itself refuses a second copy for one offer', async () => {
      const text = sql.fails(
        `insert into private.gym_programme_copies(offer_id,owner_id,programme_id,gym_id,gym_name,template_id,template_name,template_version) select offer_id,owner_id,'${mineId}'::uuid,gym_id,gym_name,template_id,template_name,template_version from private.gym_programme_copies where offer_id='${ac26Offer}'`,
      );
      assert.match(text, /duplicate key|unique/i);
    });
    await check(
      'accept and withdraw race: whichever wins, the offer is either accepted with one copy or withdrawn with none',
      async () => {
        for (let round = 0; round < 4; round += 1) {
          const t = await saveTemplate(h, owner, gym, { name: `Race ${round}` });
          const m = await adult(`Race member ${round}`);
          const user = asMember(m.user);
          const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
          const [a, w] = await Promise.all([
            accept(h, user, offer),
            progCmd(h, owner, gym, 'offer.withdraw', { offerId: offer }),
          ]);
          const status = sql(`select status from private.gym_programme_offers where id='${offer}'`);
          const copies = count('private.gym_programme_copies', `offer_id='${offer}'`);
          if (status === 'accepted') {
            assert.equal(a.ok, true);
            assert.equal(w.ok, false);
            assert.equal(w.status, 409);
            assert.equal(copies, 1);
          } else {
            assert.equal(status, 'withdrawn');
            assert.equal(w.ok, true);
            assert.equal(a.ok, false);
            assert.equal(a.status, 409);
            assert.equal(copies, 0);
          }
        }
      },
    );
    await check(
      'decline, withdraw and the state rules: a decision is final, a withdrawal cancels only a pending offer, and an accepted copy cannot be revoked by the gym',
      async () => {
        const t = await saveTemplate(h, owner, gym, { name: 'State template' });
        const m = await adult('State member');
        const user = asMember(m.user);
        // decline, then every later move is refused and a repeat is idempotent
        const o1 = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        const d = ok(await decline(h, user, o1), 'decline');
        assert.deepEqual(d, { offerId: o1, status: 'declined', duplicate: false });
        assert.equal(ok(await decline(h, user, o1), 'again').duplicate, true);
        assert.deepEqual(refusal(await accept(h, user, o1)), {
          status: 409,
          hint: 'already_declined',
        });
        assert.deepEqual(refusal(await progCmd(h, owner, gym, 'offer.withdraw', { offerId: o1 })), {
          status: 409,
          hint: 'already_declined',
        });
        assert.equal(count('private.gym_programme_copies', `offer_id='${o1}'`), 0);
        // a declined offer can be offered again (a new offer id)
        const o2 = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        // withdrawal: pending only, repeat is idempotent, accept after it is refused
        const w = ok(await progCmd(h, owner, gym, 'offer.withdraw', { offerId: o2 }), 'withdraw');
        assert.deepEqual(w, { offerId: o2, status: 'withdrawn' });
        assert.deepEqual(
          ok(await progCmd(h, owner, gym, 'offer.withdraw', { offerId: o2 }), 'withdraw again'),
          w,
        );
        assert.deepEqual(refusal(await accept(h, user, o2)), {
          status: 409,
          hint: 'offer_withdrawn',
        });
        assert.deepEqual(refusal(await decline(h, user, o2)), {
          status: 409,
          hint: 'offer_withdrawn',
        });
        const withdrawn = ok(await myOffer(h, user, o2), 'withdrawn detail');
        assert.equal(withdrawn.status, 'withdrawn');
        assert.equal(withdrawn.days, null, 'a withdrawn offer shows no content');
        // accepted: the gym cannot withdraw, the member cannot decline, and the copy stays
        const o3 = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        const got = ok(await accept(h, user, o3), 'accept');
        assert.deepEqual(refusal(await progCmd(h, owner, gym, 'offer.withdraw', { offerId: o3 })), {
          status: 409,
          hint: 'already_accepted',
        });
        assert.deepEqual(refusal(await decline(h, user, o3)), {
          status: 409,
          hint: 'already_accepted',
        });
        assert.equal(
          (await programmesOf(h, user)).some((p) => p.id === got.programmeId),
          true,
        );
        assert.equal(
          ok(await offersOf(h, owner, gym, m.memberId, 'accepted'), 'accepted filter').length,
          1,
        );
        assert.equal((await offersOf(h, owner, gym, m.memberId, 'sideways')).status, 422);
        assert.equal(
          (await progCmd(h, owner, gym, 'offer.withdraw', { offerId: randomUUID() })).status,
          404,
        );
        assert.equal(
          (await progCmd(h, otherOwner, gymB, 'offer.withdraw', { offerId: o3 })).status,
          404,
        );
      },
    );
    await check(
      'the offer state machine matches the shared transition table (packages/domain/fixtures/offer-transitions.v1.json) for every state and action',
      async () => {
        const table = JSON.parse(
          readFileSync(
            new URL('../../packages/domain/fixtures/offer-transitions.v1.json', import.meta.url),
            'utf8',
          ),
        ).rows;
        assert.equal(table.length, 12);
        const t = await saveTemplate(h, owner, gym, { name: 'Transition template' });
        const m = await adult('Transition member');
        const user = asMember(m.user);
        const reach = async (status) => {
          const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
          if (status === 'accepted') ok(await accept(h, user, offer), 'reach accepted');
          if (status === 'declined') ok(await decline(h, user, offer), 'reach declined');
          if (status === 'withdrawn')
            ok(
              await progCmd(h, owner, gym, 'offer.withdraw', { offerId: offer }),
              'reach withdrawn',
            );
          return offer;
        };
        for (const row of table) {
          const offer = await reach(row.from);
          const out =
            row.action === 'accept'
              ? await accept(h, user, offer)
              : row.action === 'decline'
                ? await decline(h, user, offer)
                : await progCmd(h, owner, gym, 'offer.withdraw', { offerId: offer });
          const label = `${row.from} + ${row.action}`;
          assert.equal(out.ok, row.ok, `${label}: ${brief(out)}`);
          if (row.ok) {
            assert.equal(out.data.status, row.status, label);
            if (row.action !== 'withdraw') assert.equal(out.data.duplicate, row.duplicate, label);
          } else assert.deepEqual(refusal(out), { status: 409, hint: row.hint }, label);
        }
      },
    );
    await check(
      'AC26: the copy survives member edits, unlink and template archive; edits never change the template; a repeat accept still answers with the same copy',
      async () => {
        const before = content(ok(await templateOf(h, owner, gym, tpl.templateId, 1), 'v1'));
        const copy = (await programmesOf(h, acUser)).find((p) => p.id === copyId);
        ok(
          await memberOp(h, acUser, 'programme.update', copyId, copy.version, {
            name: 'My renamed copy',
          }),
          'rename',
        );
        assert.deepEqual(
          content(ok(await templateOf(h, owner, gym, tpl.templateId, 1), 'v1 after')),
          before,
        );
        assert.equal(
          ok(await templateOf(h, owner, gym, tpl.templateId), 'head').name,
          'AC26 template, edited',
        );
        // archive the template, then unlink
        ok(
          await progCmd(h, owner, gym, 'template.archive', { templateId: tpl.templateId }),
          'archive',
        );
        assert.equal(
          (await programmesOf(h, acUser)).find((p) => p.id === copyId)?.name,
          'My renamed copy',
        );
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, acUser.token), 'unlink');
        const after = (await programmesOf(h, acUser)).find((p) => p.id === copyId);
        assert.equal(after.name, 'My renamed copy');
        assert.equal(after.archived, false);
        const again = ok(await accept(h, acUser, ac26Offer), 'accept after unlink');
        assert.deepEqual([again.programmeId, again.duplicate], [copyId, true]);
        assert.equal(
          ok(await sources(h, acUser), 'sources').find((s) => s.programmeId === copyId)
            .templateName,
          'AC26 template',
          'provenance survives with the name it had',
        );
        // the gym still sees the status, and cannot remove the copy
        assert.equal(
          ok(await offersOf(h, owner, gym, ac.memberId), 'status').find((o) => o.id === ac26Offer)
            .status,
          'accepted',
        );
        assert.equal(
          refusal(await progCmd(h, owner, gym, 'offer.withdraw', { offerId: ac26Offer })).hint,
          'already_accepted',
        );
        // the unlinked person can no longer reach staff reads of this gym
        assert.equal((await templates(h, acUser, gym)).status, 404);
      },
    );
    await check(
      'AC26: the copy survives gym offboarding, and offboarding withdraws only the pending offers',
      async () => {
        const g3 = await createGym(h, otherOwner, gyms);
        const t = await saveTemplate(h, otherOwner, g3, { name: 'Offboard template' });
        const m1 = await adult('Offboard accepted', g3, otherOwner);
        const m2 = await adult('Offboard pending', g3, otherOwner);
        const u1 = asMember(m1.user);
        const u2 = asMember(m2.user);
        const o1 = await sendOffer(h, otherOwner, g3, m1.memberId, t.templateId, 1);
        const o2 = await sendOffer(h, otherOwner, g3, m2.memberId, t.templateId, 1);
        const copy = ok(await accept(h, u1, o1), 'accept').programmeId;
        sql(`update public.gyms set offboarded_at=now() where id='${g3}'`);
        assert.equal(
          (await programmesOf(h, u1)).some((p) => p.id === copy),
          true,
        );
        assert.equal(ok(await accept(h, u1, o1), 'repeat').programmeId, copy);
        assert.equal(
          sql(`select status from private.gym_programme_offers where id='${o2}'`),
          'withdrawn',
        );
        assert.deepEqual(refusal(await accept(h, u2, o2)), {
          status: 409,
          hint: 'offer_withdrawn',
        });
        assert.equal(count('public.programmes', `owner_id='${m2.user.id}'`), 0);
        assert.equal(
          ok(await sources(h, u1), 'sources').some((s) => s.programmeId === copy),
          true,
        );
        // a new command in an offboarded gym is refused with 423
        assert.equal(
          (await progCmd(h, otherOwner, g3, 'template.save', templateBody())).status,
          423,
        );
        assert.equal(
          (
            await progCmd(h, otherOwner, g3, 'offer.send', {
              offerId: randomUUID(),
              memberId: m1.memberId,
              templateId: t.templateId,
              version: 1,
            })
          ).status,
          423,
        );
      },
    );
    await check(
      "unlinking withdraws the member's pending offers (status only), and the person cannot accept afterwards",
      async () => {
        const t = await saveTemplate(h, owner, gym, { name: 'Unlink template' });
        const m = await adult('Unlink member');
        const user = asMember(m.user);
        const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, user.token), 'unlink');
        assert.equal(
          ok(await offersOf(h, owner, gym, m.memberId), 'staff').find((o) => o.id === offer).status,
          'withdrawn',
        );
        assert.deepEqual(refusal(await accept(h, user, offer)), {
          status: 409,
          hint: 'offer_withdrawn',
        });
        const mine = ok(await myOffers(h, user), 'unlinked list').find((o) => o.id === offer);
        assert.equal(mine.status, 'withdrawn');
        assert.equal(mine.available, false);
        assert.equal(ok(await myOffer(h, user, offer), 'detail').days, null);
        // linked again to the same register row (a new invite): an old offer stays withdrawn
        assert.equal(count('public.programmes', `owner_id='${m.user.id}'`), 0);
      },
    );
    await check(
      'a pending offer on an archived template can still be accepted: the offered version is immutable',
      async () => {
        const t = await saveTemplate(h, owner, gym, { name: 'Archive after offer' });
        const m = await adult('Late member');
        const user = asMember(m.user);
        const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        ok(
          await progCmd(h, owner, gym, 'template.archive', { templateId: t.templateId }),
          'archive',
        );
        const out = ok(await accept(h, user, offer), 'accept');
        const copy = (await programmesOf(h, user)).find((p) => p.id === out.programmeId);
        assert.equal(copy.name, 'Archive after offer');
      },
    );

    await check(
      'a pending offer is not accepted for an archived register row or a closed gym, even if no sweep has run',
      async () => {
        const t = await saveTemplate(h, owner, gym, { name: 'Defence template' });
        const m = await adult('Archived row member');
        const user = asMember(m.user);
        const offer = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        sql(`update public.gym_members set archived=true where id='${m.memberId}'`);
        assert.deepEqual(refusal(await accept(h, user, offer)), {
          status: 409,
          hint: 'not_linked',
        });
        assert.equal(ok(await myOffers(h, user), 'list')[0].available, false);
        assert.equal(ok(await myOffer(h, user, offer), 'detail').days, null);
        sql(`update public.gym_members set archived=false where id='${m.memberId}'`);
        assert.equal(ok(await myOffer(h, user, offer), 'back').days.length, 2);
        const g4 = await createGym(h, otherOwner, gyms);
        const t4 = await saveTemplate(h, otherOwner, g4, { name: 'Closed gym template' });
        const m4 = await adult('Closed gym member', g4, otherOwner);
        const offer4 = await sendOffer(h, otherOwner, g4, m4.memberId, t4.templateId, 1);
        sql(`update public.gyms set closed_at=now() where id='${g4}'`);
        assert.deepEqual(refusal(await accept(h, asMember(m4.user), offer4)), {
          status: 409,
          hint: 'gym_offboarded',
        });
        assert.equal(count('public.programmes', `owner_id='${m4.user.id}'`), 0);
      },
    );
    await check(
      'database guards: a decided offer and an offer identity cannot change, versions, events and provenance are append-only, and a second live offer is refused by an index',
      async () => {
        const failsWith = (text, pattern) => assert.match(sql.fails(text), pattern, text);
        failsWith(
          `update private.gym_programme_offers set status='pending',decided_at=null,reason=null where id='${ac26Offer}'`,
          /decided offer is final/,
        );
        failsWith(
          `update private.gym_programme_offers set recipient='${owner.id}' where id='${ac26Offer}'`,
          /keeps its identity/,
        );
        failsWith(
          `update private.gym_programme_template_versions set name='x' where template_id='${tpl.templateId}'`,
          /append-only/,
        );
        failsWith(
          `delete from private.gym_programme_template_versions where template_id='${tpl.templateId}'`,
          /append-only/,
        );
        // Offers reference the versions, so the database stops a truncate before the trigger can; the events table has no such reference.
        failsWith(
          'truncate private.gym_programme_template_versions',
          /append-only|referenced in a foreign key/,
        );
        failsWith(
          `update private.gym_programme_events set kind='sent' where offer_id='${ac26Offer}'`,
          /append-only/,
        );
        failsWith(
          `delete from private.gym_programme_events where offer_id='${ac26Offer}'`,
          /append-only/,
        );
        failsWith('truncate private.gym_programme_events', /append-only/);
        failsWith(
          `update private.gym_programme_copies set gym_name='x' where offer_id='${ac26Offer}'`,
          /does not change/,
        );
        const t = await saveTemplate(h, owner, gym, { name: 'Index template' });
        const m = await adult('Index member');
        const pending = await sendOffer(h, owner, gym, m.memberId, t.templateId, 1);
        failsWith(
          `insert into private.gym_programme_offers(id,gym_id,member_id,recipient,template_id,template_version,offered_by) select gen_random_uuid(),gym_id,member_id,recipient,template_id,template_version,offered_by from private.gym_programme_offers where id='${pending}'`,
          /one_pending|duplicate key/,
        );
        // An offer cannot name another gym's version, even by a direct write: the offer's gym is part of the reference. The member
        // below is registered in that other gym, so only the version reference can refuse it.
        const otherMember = await adult('Other gym member', gymB, otherOwner);
        failsWith(
          `insert into private.gym_programme_offers(id,gym_id,member_id,recipient,template_id,template_version,offered_by) select gen_random_uuid(),'${gymB}','${otherMember.memberId}',recipient,template_id,template_version,offered_by from private.gym_programme_offers where id='${pending}'`,
          /gym_programme_offers_gym_id_template_id_template_version_fkey/,
        );
        assert.equal(count('private.gym_programme_offers', `member_id='${m.memberId}'`), 1);
        assert.equal(
          count('private.gym_programme_events', `offer_id='${ac26Offer}'`) >= 2,
          true,
          'the sent and accepted events exist',
        );
      },
    );

    // ---------------------------------------------------------------- inactive and unverified accounts
    await check(
      'an account that has not finished onboarding cannot read or answer an offer',
      async () => {
        const raw = await adminPhoneAccount(h, notices, { onboard: false });
        for (const out of [
          await myOffers(h, raw),
          await myOffer(h, raw, aliceOffer),
          await accept(h, raw, aliceOffer),
          await decline(h, raw, aliceOffer),
          await sources(h, raw),
        ])
          assert.equal(out.status, 403, brief(out));
        for (const [name, args] of [
          ['my_gym_offers_v1', { p_gym: null }],
          ['gym_offer_accept_v1', { p_offer: aliceOffer }],
          ['my_programme_sources_v1', {}],
        ]) {
          const out = await h.rpc(name, args, undefined);
          assert.equal(out.status, 401, `${name} answers a caller with no session: ${brief(out)}`);
        }
      },
    );

    // ---------------------------------------------------------------- the registry
    await check(
      'MB-7 registry: every new table is registered, the completeness check reports no gap, and a copy is exported and erased with its owner',
      async () => {
        assert.equal(sql('select count(*) from private.personal_entity_gaps()'), '0');
        const rows = sql(
          "select string_agg(entity||':'||disposition||':'||erase,',' order by entity) from private.personal_entities where entity like 'gym_programme_%'",
        );
        assert.equal(
          rows,
          'gym_programme_copies:export:purge,gym_programme_events:exclude:keep,gym_programme_offers:exclude:keep,gym_programme_template_versions:exclude:keep,gym_programme_templates:exclude:keep',
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym offers', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
