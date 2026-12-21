import { randomUUID } from 'node:crypto';
import { brief, harness } from '../backend/identity-harness.mjs';
import {
  activeAccount,
  createGym,
  gymCmd,
  noticeVersions,
  ok,
  today,
} from '../backend/gym-fixtures.mjs';
import { minorAccount, replayNumbers, sendInvite, sqlOn } from '../backend/g18-fixtures.mjs';
import { JOURNEY_API_URL } from './config.mjs';
import { gymLinkWords } from './gym-link-copy.mjs';

// G18.app (AC07, MS-6): what the gym-link journeys need on the replay. A gym with an owner, one register row with a phone, an invite for it
// that really went through the message pipeline (the replay's capturing test provider), and an invitee: an adult account whose phone is
// confirmed, onboarded, with the personal setup NOT done (so the app opens on the first setup step, where the invite is offered).
// Everything is synthetic. The invite code and the one-time code reach the flows as Maestro variables and are never written to a file:
// run.mjs scrubs every variable whose name holds CODE or PHONE from the Maestro output.
//
// The replay needs the phone block 916000000101 to 106 in its config (docs/evidence/G18.app/tools/replay.mjs adds it to the replay's own copy of
// config.toml); the stack directory is given by JOURNEY_STACK_DIR, which the phone wrapper sets.

/** What a scenario changes. `wrongPhone`: the register row holds another number. `minor`: the account's date of birth is under 18. */
export const SCENARIOS = Object.freeze({
  link: { locale: 'en' },
  linkHindi: { locale: 'hi' },
  decline: { locale: 'en' },
  wrongPhone: { locale: 'en', wrongPhone: true },
  minor: { locale: 'en', minor: true },
});

/** An adult phone account (phone confirmed by the admin API), onboarded in `locale`, with setup not done. */
async function inviteeAccount(h, notices, { phone, locale, name }) {
  const password = `${randomUUID()}aA1!`;
  const created = await h.call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { phone, phone_confirm: true, password },
  });
  if (!created.ok) throw new Error(`creating the invitee failed: ${brief(created)}`);
  h.track(created.data.id);
  const login = await h.call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { phone, password },
  });
  if (!login.ok) throw new Error(`the invitee could not sign in: ${brief(login)}`);
  const done = await h.rpc(
    'complete_onboarding_v1',
    {
      p_name: name,
      p_dob: '1990-05-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: locale,
      p_terms: notices.terms,
      p_privacy: notices.privacy,
    },
    login.data.access_token,
  );
  if (!done.ok) throw new Error(`onboarding the invitee failed: ${brief(done)}`);
  return { id: created.data.id, phone };
}

/** Whether an account on the replay already holds the phone (an earlier run on the same replay used the number). */
async function phoneHeld(h, phone) {
  for (let page = 1; page <= 20; page += 1) {
    const list = await h.call(`/auth/v1/admin/users?page=${page}&per_page=200`, { admin: true });
    const users = list.data?.users ?? [];
    if (users.some((user) => user.phone === phone.replace(/^\+/, '') || user.phone === phone))
      return true;
    if (users.length < 200) return false;
  }
  return false;
}

const national = (phone) => phone.replace(/^\+91/, '');
const grouped = (digits) => digits.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3');

/** The replay's test numbers already given to a journey of this run: a number belongs to one account, so it is used once. */
const used = new Set();

/**
 * Seeds one scenario and returns what the journey needs: `flowEnv` for the flows, and `check()` for the server copy afterwards.
 */
export async function seedGymLink({ keys, scenario, stackDir = process.env.JOURNEY_STACK_DIR }) {
  const spec = SCENARIOS[scenario];
  if (!spec) throw new Error(`unknown gym-link scenario ${scenario}`);
  if (!stackDir)
    throw new Error('JOURNEY_STACK_DIR names the replay directory; the wrapper sets it');
  if (keys.apiUrl !== JOURNEY_API_URL)
    throw new Error(`Seeding only on ${JOURNEY_API_URL}; refusing`);
  const h = harness(keys);
  const sql = sqlOn({ projectDir: stackDir, expectedApiUrl: JOURNEY_API_URL });
  const { numbers, code: otp } = replayNumbers(stackDir);
  const take = async () => {
    for (const number of numbers) {
      if (used.has(number)) continue;
      used.add(number);
      if (!(await phoneHeld(h, number))) return `+${number}`;
    }
    throw new Error('the replay has no test number left for this journey');
  };
  const notices = await noticeVersions(h);
  const accountPhone = await take();
  const registerPhone = spec.wrongPhone ? await take() : accountPhone;

  const owner = await activeAccount(h, 'owner', notices);
  const gyms = [];
  const gymId = await createGym(h, owner, gyms);
  const gymName = 'Disposable tenancy fixture';
  const memberId = randomUUID();
  ok(
    await gymCmd(h, owner, gymId, 'member.save', {
      memberId,
      name: 'Asha Rao',
      phone: registerPhone,
      ageStatus: 'adult',
      joinedOn: today(-30),
      noticeVersion: 'dev',
    }),
    'member.save',
  );
  const invite = await sendInvite(h, sql, owner, gymId, memberId);
  if (!invite.code) throw new Error('the replay captured no invite code');
  const invitee = spec.minor
    ? await minorAccount(h, sql, notices, accountPhone)
    : await inviteeAccount(h, notices, {
        phone: accountPhone,
        locale: spec.locale,
        name: 'Asha Rao',
      });
  const digits = national(accountPhone);

  const words = gymLinkWords(spec.locale, gymName);
  const flowEnv = {
    ...words,
    // The refusal the journey must see: the wrong phone and the minor are told apart.
    REFUSED_TITLE: spec.wrongPhone ? words.T_REFUSED_MISMATCH : words.T_REFUSED_ADULT,
    // Hindi is chosen with the language chip on the welcome screen before signing in; English needs no choice.
    CHOOSE_HINDI: String(spec.locale === 'hi'),
    TEST_PHONE: digits,
    TEST_PHONE_GROUPED: grouped(digits),
    OTP_CODE: otp,
    INVITE_CODE: invite.code,
    GYM_NAME: gymName,
  };

  /** The server copy afterwards: linked or not, and what a refusal must leave untouched. */
  async function check({ expectLinked, setupMayAdvance = false }) {
    const problems = [];
    const member = (
      await h.call(`/rest/v1/gym_members?id=eq.${memberId}&select=linked_user_id`, { admin: true })
    ).data?.[0];
    const claimedBy = sql(
      `select coalesce(claimed_by::text,'') from private.gym_invites where id='${invite.inviteId}'`,
    );
    const profile = (
      await h.call(`/rest/v1/profiles?id=eq.${invitee.id}&select=setup_step,onboarding_complete`, {
        admin: true,
      })
    ).data?.[0];
    if (expectLinked) {
      if (member?.linked_user_id !== invitee.id)
        problems.push('the register row is not linked to the invitee');
      if (claimedBy !== invitee.id) problems.push('the invite was not claimed by the invitee');
    } else {
      if (member?.linked_user_id) problems.push('the register row was linked');
      if (claimedBy) problems.push('the invite was claimed');
    }
    if (!profile?.onboarding_complete) problems.push('the invitee lost the completed onboarding');
    // Joining a gym is not personal setup: the account keeps the setup step it had (a linked member skips it in the app, the server is not told).
    // After a declined invite the member may go on with setup, which saves the next step: that is the working personal app.
    const allowed = setupMayAdvance ? ['units', 'experience'] : ['units'];
    if (profile && !allowed.includes(profile.setup_step))
      problems.push(`the personal setup step changed to ${profile.setup_step}`);
    return problems;
  }

  return { flowEnv, check, gymId, memberId, userId: invitee.id };
}
