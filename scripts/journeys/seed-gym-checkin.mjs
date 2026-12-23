import { today } from '../backend/gym-fixtures.mjs';
import { daysPlan, posterCmd, staffVisits, term } from '../backend/g19-fixtures.mjs';
import { ok } from '../backend/gym-fixtures.mjs';
import { CHECKIN_WORDS } from './gym-checkin-copy.mjs';
import { judgeCheckin } from './gym-checkin-judge.mjs';
import { seedGymLink } from './seed-gym-link.mjs';

// G19.app (AC08, AC13, NF-03, NF-04): what the check-in journeys need on the replay, on top of the gym-link seed: the invitee joins the gym
// in the app (the link journey's own flows), the gym has a plan and a current term for that member, and the owner has issued a poster. The
// poster text is not a secret (any member sees the same one on the wall) but it goes to the flows as a variable like every other seeded value.
// Everything is synthetic.

const SLEEP = (ms) => new Promise((done) => setTimeout(done, ms));

/** What the server holds is read until it holds `count` visits, or `waitMs` has passed (a check-in queued offline is delivered by the app's own timer). */
export async function readVisits(read, { count, waitMs, pauseMs = 3000, sleep = SLEEP }) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const visits = await read();
    if (count === null || visits.length >= count || Date.now() >= deadline) return visits;
    await sleep(pauseMs);
  }
}

/** Seeds the gym-link scenario plus a term and a poster; `check` judges the member's visits on the server afterwards. */
export async function seedGymCheckin({ keys, stackDir }) {
  const startedAt = Date.now();
  const link = await seedGymLink({ keys, scenario: 'link', stackDir });
  const { h, owner, gymId, memberId } = link;
  const planId = await daysPlan(h, owner, gymId, 30);
  await term(h, owner, gymId, memberId, planId, today(0));
  const poster = ok(await posterCmd(h, owner, gymId, 'poster.issue'), 'poster.issue').payload;

  async function check({ count, minDelayMs = 0, waitMs = 90_000 }) {
    const read = async () =>
      ok(await staffVisits(h, owner, gymId, { member: memberId }), 'gym_visits_v1').visits;
    const visits = await readVisits(read, { count, waitMs });
    const problems = [
      ...(await link.check({ expectLinked: true })),
      ...judgeCheckin(
        { count, from: startedAt, to: Date.now() + 60_000, minDelayMs },
        { visits, memberId },
      ),
    ];
    return problems;
  }

  return {
    ...link,
    flowEnv: { ...link.flowEnv, ...CHECKIN_WORDS, POSTER_TEXT: poster },
    check,
  };
}
