import { myGymCardPermissionsSchema, myGymCardSchema } from '@fitlog/domain';
import { gymJoinEn } from '@/lib/i18n/gym-join-copy';

/**
 * G18.app Done-when 2: a declined invite leaves a working personal app, and no trainer, body-sharing or diet fields exist.
 * The gym link carries operational data and one utility-messages switch, nothing else (PRD 16.1, record 003 6). These pins fail
 * the day a field or a line of copy for such a thing is added to the link.
 */
const FORBIDDEN =
  /trainer|coach|diet|nutrition|meal|calorie|macro|weight|body|measure|photo|workout|session log|progress|health|share my|assigned/i;

describe('the gym link has no trainer, body-sharing or diet fields', () => {
  it('the permissions of a link are exactly the link date, the notice version and the utility switch', () => {
    expect(Object.keys(myGymCardPermissionsSchema.shape).sort()).toEqual([
      'noticeVersion',
      'operationalLinkSince',
      'utilityMessages',
    ]);
  });

  it('the card has only operational parts, and the member row has no trainer, diet, body or sharing column', () => {
    expect(Object.keys(myGymCardSchema.shape).sort()).toEqual([
      'adjustments',
      'allocations',
      'balance',
      'charges',
      'freezes',
      'gym',
      'member',
      'memberships',
      'payments',
      'permissions',
      'principal',
      'receipts',
      'visits',
    ]);
    for (const key of Object.keys(myGymCardSchema.shape.member.shape))
      expect(key).not.toMatch(FORBIDDEN);
  });

  it('a card with a trainer, body-sharing or diet field is refused whole', () => {
    const permissions = { operationalLinkSince: null, noticeVersion: null, utilityMessages: true };
    for (const extra of ['trainerId', 'shareBodyEntries', 'dietPlan', 'shareHealth']) {
      expect(myGymCardPermissionsSchema.safeParse({ ...permissions, [extra]: true }).success).toBe(
        false,
      );
    }
  });

  it('no join or permissions copy offers to share training, food, body or health data', () => {
    const named = Object.entries(gymJoinEn).filter(([, text]) => FORBIDDEN.test(String(text)));
    // Only the lines that say what stays private may name such data, and each must say that it is not shared.
    expect(named.map(([key]) => key).sort()).toEqual(['joinPrivateBody', 'permPrivateBody']);
    for (const [, text] of named) expect(text).toMatch(/private|not (shared|visible)|never/i);
  });
});
