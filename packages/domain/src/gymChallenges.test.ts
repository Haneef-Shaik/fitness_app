import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CHALLENGE_RULES,
  CHALLENGE_TITLES,
  challengeAliasValid,
  challengeClosedSchema,
  challengeCommandSchema,
  challengeCreatedSchema,
  challengeDisplayName,
  challengeJoinedSchema,
  challengeLeftSchema,
  challengeMemberCommandSchema,
  challengesSchema,
  challengeStandingsSchema,
  myReferralsSchema,
  myStreakSchema,
  rankChallengeEntries,
  referralCodeSchema,
  referralCommandSchema,
  referralCorrectedSchema,
  referralRecordedSchema,
  referralRevokedSchema,
  referralsSchema,
  streakDisplaySchema,
  streakFrozenSchema,
  streakLength,
  streakTokenMonth,
} from './gymChallenges.ts';

const fixture = (file: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/${file}`, import.meta.url), 'utf8'));
const ID = '00000000-0000-4000-8000-000000000001';

test('the ranking fixture: count, then the time the count was reached, then the stable id', () => {
  const { cases, rule } = fixture('challenge-ranking.v1.json');
  assert.equal(CHALLENGE_RULES.rankRule, rule);
  for (const c of cases) {
    const ranked = rankChallengeEntries(c.entries);
    assert.deepEqual(
      ranked.map((e) => e.id),
      c.order,
      c.name,
    );
    assert.deepEqual(
      ranked.map((e) => e.rank),
      c.order.map((_: string, i: number) => i + 1),
      c.name,
    );
    assert.deepEqual(
      rankChallengeEntries([...c.entries].reverse()).map((e) => e.id),
      c.order,
      c.name,
    );
  }
});

test('ranking does not change the list it was given', () => {
  const entries = [
    { id: 'b', count: 1, reachedAt: '2026-10-01T00:00:00Z' },
    { id: 'a', count: 2, reachedAt: '2026-10-01T00:00:00Z' },
  ];
  const before = structuredClone(entries);
  rankChallengeEntries(entries);
  assert.deepEqual(entries, before);
});

test('the display name fixture: a masked name or a safe alias, never digits or an address', () => {
  const { cases, aliases, fallback } = fixture('challenge-display-name.v1.json');
  assert.equal(CHALLENGE_RULES.fallbackName, fallback);
  for (const c of cases)
    assert.equal(challengeDisplayName(c.name, c.alias), c.expected, `${c.name} / ${c.alias}`);
  for (const a of aliases)
    assert.equal(challengeAliasValid(a.alias), a.valid, JSON.stringify(a.alias));
  assert.equal(challengeDisplayName('', null), fallback);
  assert.equal(challengeDisplayName('x'.repeat(100), null), fallback);
});

test('the streak fixture: met weeks count, frozen weeks bridge', () => {
  const { cases, months } = fixture('streak-weeks.v1.json');
  for (const c of cases) assert.equal(streakLength(c.weeks), c.length, c.name);
  for (const m of months) assert.equal(streakTokenMonth(m.weekStart), m.month, m.weekStart);
  assert.throws(() => streakTokenMonth('2026-10-20'), /Monday/);
  assert.throws(() => streakTokenMonth('not a date'), /date/);
});

test('commands carry ids, dates and fixed codes only: no free text, no points, no member of someone else', () => {
  const create = { id: ID, gymId: ID, kind: 'challenge.create', payload: { challengeId: ID } };
  assert.ok(challengeCommandSchema.safeParse(create).success);
  for (const extra of [{ name: 'Win' }, { points: 5 }, { bonus: 1 }, { memberId: ID }])
    assert.equal(
      challengeCommandSchema.safeParse({ ...create, payload: { challengeId: ID, ...extra } })
        .success,
      false,
      JSON.stringify(extra),
    );
  assert.equal(
    challengeCommandSchema.safeParse({
      ...create,
      payload: { challengeId: ID, title: 'Free text' },
    }).success,
    false,
  );
  assert.ok(
    challengeCommandSchema.safeParse({
      ...create,
      payload: { challengeId: ID, title: CHALLENGE_TITLES[0] },
    }).success,
  );
  const join = {
    id: ID,
    gymId: ID,
    kind: 'challenge.join',
    payload: { challengeId: ID, noticeVersion: 'dev' },
  };
  assert.ok(challengeMemberCommandSchema.safeParse(join).success);
  assert.equal(
    challengeMemberCommandSchema.safeParse({ ...join, payload: { ...join.payload, memberId: ID } })
      .success,
    false,
  );
  assert.equal(
    challengeMemberCommandSchema.safeParse({
      ...join,
      payload: { ...join.payload, alias: 'Owl 7' },
    }).success,
    false,
  );
  const record = {
    id: ID,
    gymId: ID,
    kind: 'referral.record',
    payload: { referralId: ID, code: 'ABCDEFGHJK', memberId: ID },
  };
  assert.ok(referralCommandSchema.safeParse(record).success);
  assert.equal(
    referralCommandSchema.safeParse({
      ...record,
      payload: { ...record.payload, phone: '+919876543210' },
    }).success,
    false,
  );
});

test("a member standings row never carries a member id or another member's visit time", () => {
  const row = { rank: 1, displayName: 'Priya S.', count: 1, isYou: false };
  const answer = {
    challenge: {
      id: ID,
      title: 'monthly',
      startsOn: '2026-10-01',
      endsOn: '2026-11-01',
      target: 12,
      status: 'active',
      closedAt: null,
    },
    rule: CHALLENGE_RULES.rankRule,
    summary: { participants: 1, countedVisits: 1, reachedTarget: 0 },
    rows: [row],
    you: null,
  };
  assert.ok(challengeStandingsSchema.safeParse(answer).success);
  assert.equal(
    challengeStandingsSchema.safeParse({ ...answer, rows: [{ ...row, phone: '+919876543210' }] })
      .success,
    false,
  );
});

test('a hidden streak carries no numbers', () => {
  assert.ok(myStreakSchema.safeParse({ hidden: true, streak: null }).success);
  assert.equal(myStreakSchema.safeParse({ hidden: false }).success, false);
});

// Real answers captured from the disposable replay by scripts/backend/capture-g22-samples.mjs while the four G22.api suites ran.
interface Sample {
  rpc: string;
  kind?: string;
  data: unknown;
}
const sampleSchemas: Record<string, { safeParse(v: unknown): { success: boolean } }> = {
  'gym_challenge_command_v1|challenge.create': challengeCreatedSchema,
  'gym_challenge_command_v1|challenge.close': challengeClosedSchema,
  'gym_challenge_member_v1|challenge.join': challengeJoinedSchema,
  'gym_challenge_member_v1|challenge.leave': challengeLeftSchema,
  'gym_challenge_member_v1|streak.freeze': streakFrozenSchema,
  'gym_challenge_member_v1|streak.display': streakDisplaySchema,
  'gym_challenge_member_v1|referral.code': referralCodeSchema,
  'gym_challenge_member_v1|referral.code.revoke': referralRevokedSchema,
  'gym_referral_command_v1|referral.record': referralRecordedSchema,
  'gym_referral_command_v1|referral.correct': referralCorrectedSchema,
  'gym_challenges_v1|': challengesSchema,
  'gym_challenge_standings_v1|': challengeStandingsSchema,
  'gym_my_streak_v1|': myStreakSchema,
  'gym_my_referrals_v1|': myReferralsSchema,
  'gym_referrals_v1|': referralsSchema,
};

test('every real answer of every route and command kind parses under its published schema', () => {
  const { samples } = fixture('gym-challenge-samples.v1.json') as { samples: Sample[] };
  const covered = new Set<string>();
  for (const { rpc, kind, data } of samples) {
    const key = `${rpc}|${kind ?? ''}`;
    const schema = sampleSchemas[key];
    assert.ok(schema, `no schema for ${key}`);
    assert.ok(schema.safeParse(data).success, `${key}: ${JSON.stringify(data).slice(0, 300)}`);
    covered.add(key);
  }
  assert.deepEqual([...covered].sort(), Object.keys(sampleSchemas).sort());
});
