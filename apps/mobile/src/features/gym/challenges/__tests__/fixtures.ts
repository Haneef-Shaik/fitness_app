/** Answers in the shapes of packages/domain/fixtures/gym-challenge-samples.v1.json (real G22.api answers), with chosen values. */
export const CHALLENGE = '22222222-2222-4222-8222-222222222222';
export const OTHER_CHALLENGE = '22222222-2222-4222-8222-333333333333';
export const MEMBER = '33333333-3333-4333-8333-333333333333';
export const OTHER = '44444444-4444-4444-8444-444444444444';

export const challenge = (over: Record<string, unknown> = {}) => ({
  id: CHALLENGE,
  title: 'monthly',
  startsOn: '2026-12-01',
  endsOn: '2027-01-01',
  target: 12,
  status: 'active',
  closedAt: null,
  ...over,
});
export const listed = (over: Record<string, unknown> = {}, you: unknown = null) => ({
  ...challenge(over),
  participants: 4,
  countedVisits: 27,
  reachedTarget: 0,
  you,
});
export const enrolled = {
  enrolled: true,
  joinedAt: '2026-12-02T03:00:00+00:00',
  alias: null,
};
export const list = (items: unknown[], viewer: 'member' | 'staff' = 'member') => ({
  viewer,
  challenges: items,
});

const row = (rank: number, displayName: string, count: number, isYou = false) => ({
  rank,
  displayName,
  count,
  isYou,
});
/** What a member sees: server-masked names, no ids and no times. */
export const standings = (over: Record<string, unknown> = {}) => ({
  challenge: challenge(),
  rule: 'count_desc_time_reached_asc_stable_id',
  summary: { participants: 4, countedVisits: 27, reachedTarget: 0 },
  rows: [
    row(1, 'Rahul S.', 10),
    row(2, 'Asha V.', 9, true),
    row(3, 'Night Owl', 6),
    row(4, 'Member', 2),
  ],
  you: {
    rank: 2,
    displayName: 'Asha V.',
    count: 9,
    reachedAt: '2026-12-20T06:30:00+00:00',
    adjustments: [],
  },
  ...over,
});
/** What an owner or manager sees: the same masked names, with register ids and times. */
export const staffStandings = (over: Record<string, unknown> = {}) => ({
  ...standings(),
  rows: [
    { ...row(1, 'Rahul S.', 10), memberId: OTHER, reachedAt: '2026-12-21T06:30:00+00:00' },
    { ...row(2, 'Asha V.', 9), memberId: MEMBER, reachedAt: '2026-12-20T06:30:00+00:00' },
  ],
  you: null,
  ...over,
});

export const streak = (over: Record<string, unknown> = {}) => ({
  hidden: false,
  streak: {
    weeks: 5,
    current: { weekStart: '2026-12-21', eligibleDays: 2, target: 3, partial: true },
    recent: [
      { weekStart: '2026-12-14', eligibleDays: 1, status: 'missed' },
      { weekStart: '2026-12-07', eligibleDays: 3, status: 'met' },
      { weekStart: '2026-11-30', eligibleDays: 0, status: 'frozen' },
    ],
    freezeWeek: '2026-12-14',
    adjustments: [],
    ...over,
  },
});
