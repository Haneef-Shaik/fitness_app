import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OFFER_BLOCKERS,
  OFFER_COMMAND_KINDS,
  OFFER_HINTS,
  OFFER_RULES,
  OFFER_STATUSES,
  gymOfferPermissions,
  myOfferDetailSchema,
  myOffersSchema,
  offerAcceptResultSchema,
  offerBlockers,
  offerCanRun,
  offerCommandSchema,
  offerDeclineResultSchema,
  offerListSchema,
  offerPreviewSchema,
  offerSendResultSchema,
  offerTransition,
  offerWithdrawResultSchema,
  programmeSourcesSchema,
  templateDetailSchema,
  templateListSchema,
  templateResultSchema,
  templateSavePayloadSchema,
  type OfferAction,
  type OfferEligibilityInput,
  type OfferStatus,
} from './gymOffers.ts';
import { GYM_STAFF_ROLES, staffRoleSchema } from './gym.ts';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));

const rx = {
  id: u(10),
  exerciseId: u(11),
  exerciseVersion: 1,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
};
const day = { id: u(12), name: 'Push', notes: '', weekdays: [], exercises: [rx] };
const save = { templateId: u(1), baseVersion: 0, name: 'Block', days: [day] };

test('permissions: every command and staff read is owner and manager only, the trainer role is retired, and the fixture says the same', () => {
  const published = fixture('gym-offer-permissions.v1.json');
  assert.deepEqual(published.staffRoles, ['owner', 'manager']);
  assert.deepEqual(published.commands, [...OFFER_COMMAND_KINDS]);
  assert.deepEqual(published.staffReads, Object.keys(gymOfferPermissions.staffReads));
  assert.deepEqual(published.memberRoutes, [...gymOfferPermissions.memberRoutes]);
  for (const kind of OFFER_COMMAND_KINDS) {
    assert.equal(offerCanRun('owner', kind), true, kind);
    assert.equal(offerCanRun('manager', kind), true, kind);
    for (const role of ['front_desk', 'member', 'trainer', 'stranger'])
      assert.equal(offerCanRun(role, kind), false, `${role} ${kind}`);
  }
  for (const roles of Object.values(gymOfferPermissions.staffReads))
    assert.deepEqual([...roles], ['owner', 'manager']);
  assert.deepEqual(published.retiredRoles, ['trainer']);
  assert.equal(staffRoleSchema.safeParse('trainer').success, false);
  assert.equal(GYM_STAFF_ROLES.includes('trainer' as never), false);
});

test('offerBlockers lists every blocker in the fixed order and nothing when the row is eligible', () => {
  const clear: OfferEligibilityInput = {
    gymOffboarded: false,
    templateArchived: false,
    memberArchived: false,
    linked: true,
    adult: true,
    pendingOffer: false,
  };
  assert.deepEqual(offerBlockers(clear), []);
  assert.deepEqual(
    offerBlockers({
      gymOffboarded: true,
      templateArchived: true,
      memberArchived: true,
      linked: false,
      adult: false,
      pendingOffer: true,
    }),
    [...OFFER_BLOCKERS],
  );
  for (const [change, blocker] of [
    [{ gymOffboarded: true }, 'gym_offboarded'],
    [{ templateArchived: true }, 'template_archived'],
    [{ memberArchived: true }, 'member_archived'],
    [{ linked: false }, 'not_linked'],
    [{ adult: false }, 'not_adult'],
    [{ pendingOffer: true }, 'offer_pending'],
  ] as const)
    assert.deepEqual(offerBlockers({ ...clear, ...change }), [blocker]);
  for (const blocker of OFFER_BLOCKERS) assert.ok(OFFER_HINTS.includes(blocker));
});

test('every hint the offer routes can raise is in OFFER_HINTS, so a client can parse any refusal', () => {
  const sql = readFileSync(
    new URL('../../../supabase/migrations/20261225090100_g21_offer_routes.sql', import.meta.url),
    'utf8',
  );
  const raised = [
    ...new Set([...sql.matchAll(/hint\s*=\s*'([a-z_]+)'/g)].map((m) => String(m[1]))),
  ];
  assert.ok(raised.length >= 13, 'the pattern finds the hints');
  assert.deepEqual(
    raised.filter((hint) => !(OFFER_HINTS as readonly string[]).includes(hint)),
    [],
  );
});

test('offerTransition matches the shared table: a decision is final, repeats are duplicates, the gym never revokes an accepted copy', () => {
  const rows = fixture('offer-transitions.v1.json').rows as Array<{
    from: OfferStatus;
    action: OfferAction;
    ok: boolean;
    status?: OfferStatus;
    duplicate?: boolean;
    hint?: string;
  }>;
  assert.equal(rows.length, OFFER_STATUSES.length * 3);
  for (const row of rows) {
    const got = offerTransition(row.from, row.action);
    const expected = row.ok
      ? { ok: true, status: row.status, duplicate: row.duplicate }
      : { ok: false, hint: row.hint };
    assert.deepEqual(got, expected, `${row.from} + ${row.action}`);
  }
});

test('a template save is strict: unknown keys, an empty template, bad numbers and a payload of another kind are refused', () => {
  assert.equal(templateSavePayloadSchema.safeParse(save).success, true);
  const bad: Record<string, unknown> = {
    'no days': { ...save, days: [] },
    'only empty days': { ...save, days: [{ ...day, exercises: [] }] },
    'too many days': { ...save, days: Array.from({ length: OFFER_RULES.maxDays + 1 }, () => day) },
    'unknown key': { ...save, trainerId: u(2) },
    'unknown prescription key': { ...save, days: [{ ...day, exercises: [{ ...rx, note: 'x' }] }] },
    'reps reversed': {
      ...save,
      days: [{ ...day, exercises: [{ ...rx, repsMin: 12, repsMax: 8 }] }],
    },
    'zero sets': { ...save, days: [{ ...day, exercises: [{ ...rx, sets: 0 }] }] },
    'negative base': { ...save, baseVersion: -1 },
    'long staff note': { ...save, staffNote: 'x'.repeat(OFFER_RULES.staffNoteMax + 1) },
    'blank name': { ...save, name: '   ' },
  };
  for (const [what, value] of Object.entries(bad))
    assert.equal(templateSavePayloadSchema.safeParse(value).success, false, what);
  const env = { id: u(3), gymId: u(4) };
  assert.equal(
    offerCommandSchema.safeParse({ ...env, kind: 'template.save', payload: save }).success,
    true,
  );
  assert.equal(
    offerCommandSchema.safeParse({ ...env, kind: 'offer.send', payload: save }).success,
    false,
  );
  for (const [kind, payload] of [
    ['template.archive', { templateId: u(1) }],
    ['template.restore', { templateId: u(1) }],
    ['template.move', { templateId: u(1), position: 0 }],
    ['offer.send', { offerId: u(5), memberId: u(6), templateId: u(1), version: 1 }],
    ['offer.withdraw', { offerId: u(5) }],
  ] as const) {
    assert.equal(offerCommandSchema.safeParse({ ...env, kind, payload }).success, true, kind);
    assert.equal(
      offerCommandSchema.safeParse({ ...env, kind, payload: { ...payload, assign: 'x' } }).success,
      false,
      `${kind} refuses an extra key`,
    );
  }
  assert.equal(
    offerCommandSchema.safeParse({ ...env, kind: 'trainer.assign', payload: {} }).success,
    false,
  );
});

test('the small result schemas are strict', () => {
  const at = '2026-12-25T09:00:00.000Z';
  assert.equal(
    templateResultSchema.safeParse({
      templateId: u(1),
      version: 1,
      name: 'A',
      position: 0,
      archived: false,
    }).success,
    true,
  );
  assert.equal(
    offerSendResultSchema.safeParse({
      offerId: u(5),
      memberId: u(6),
      templateId: u(1),
      templateVersion: 1,
      status: 'pending',
    }).success,
    true,
  );
  assert.equal(
    offerWithdrawResultSchema.safeParse({ offerId: u(5), status: 'withdrawn' }).success,
    true,
  );
  assert.equal(
    offerAcceptResultSchema.safeParse({
      offerId: u(5),
      status: 'accepted',
      programmeId: u(7),
      duplicate: false,
    }).success,
    true,
  );
  assert.equal(
    offerAcceptResultSchema.safeParse({ offerId: u(5), status: 'accepted', duplicate: false })
      .success,
    false,
    'an accept answer names the copy',
  );
  assert.equal(
    offerDeclineResultSchema.safeParse({ offerId: u(5), status: 'declined', duplicate: true })
      .success,
    true,
  );
  assert.equal(
    offerDeclineResultSchema.safeParse({
      offerId: u(5),
      status: 'declined',
      duplicate: true,
      programmeId: u(7),
    }).success,
    false,
  );
  // The gym's list has no key a member could change by editing the copy.
  assert.equal(
    offerListSchema.safeParse([
      {
        id: u(5),
        memberId: u(6),
        templateId: u(1),
        templateVersion: 1,
        templateName: 'A',
        status: 'accepted',
        sentAt: at,
        decidedAt: at,
        programmeId: u(7),
      },
    ]).success,
    false,
    'a copy id in the staff list is refused by the schema',
  );
});

// Real answers captured from the disposable replay by scripts/backend/capture-g21-samples.mjs while the two offer suites ran (synthetic
// data). If the server's shape and the published contract ever differ, this is where it shows.
interface Sample {
  rpc: string;
  kind?: string;
  data: unknown;
}
const samples = (fixture('gym-offer-samples.v1.json') as { samples: Sample[] }).samples;
const sampleSchemas: Record<string, { safeParse(v: unknown): { success: boolean } }> = {
  'gym_programme_command_v1|template.save': templateResultSchema,
  'gym_programme_command_v1|template.archive': templateResultSchema,
  'gym_programme_command_v1|template.restore': templateResultSchema,
  'gym_programme_command_v1|template.move': templateResultSchema,
  'gym_programme_command_v1|offer.send': offerSendResultSchema,
  'gym_programme_command_v1|offer.withdraw': offerWithdrawResultSchema,
  'gym_programme_templates_v1|': templateListSchema,
  'gym_programme_template_v1|': templateDetailSchema,
  'gym_offers_v1|': offerListSchema,
  'gym_offer_preview_staff_v1|': offerPreviewSchema,
  'my_gym_offers_v1|': myOffersSchema,
  'my_gym_offer_v1|': myOfferDetailSchema,
  'gym_offer_accept_v1|': offerAcceptResultSchema,
  'gym_offer_decline_v1|': offerDeclineResultSchema,
  'my_programme_sources_v1|': programmeSourcesSchema,
};
test('every real server answer captured from the replay parses under the published schema, and every route was sampled', () => {
  assert.ok(samples.length >= 25);
  const seen = new Set<string>();
  for (const { rpc, kind, data } of samples) {
    const key = `${rpc}|${kind ?? ''}`;
    seen.add(key);
    const schema = sampleSchemas[key];
    assert.ok(schema, `no schema for ${key}`);
    assert.equal(
      schema.safeParse(data).success,
      true,
      `${key} ${JSON.stringify(data).slice(0, 200)}`,
    );
  }
  for (const key of Object.keys(sampleSchemas))
    assert.ok(seen.has(key), `${key} was never sampled`);
  // The samples include both a pending offer and a withdrawn one, and an empty list, so those states are really parsed.
  const statuses = new Set(
    samples.flatMap((s) =>
      (Array.isArray(s.data) ? s.data : [s.data]).map((x) => (x as { status?: string })?.status),
    ),
  );
  for (const status of OFFER_STATUSES) assert.ok(statuses.has(status), `${status} sampled`);
});

test('no published schema accepts a trainer, assignment, measurement or health field', () => {
  const dump = JSON.stringify(samples);
  assert.equal(
    /trainer|assign|measure|health|coach/i.test(dump.replace(/STAFFONLY|STAFF-ONLY/g, '')),
    false,
  );
  for (const schema of [
    templateListSchema,
    offerListSchema,
    myOffersSchema,
    programmeSourcesSchema,
  ])
    assert.equal(/trainer|assign|measure|health|coach/i.test(JSON.stringify(schema)), false);
});
