import { gymCanRun, gymPermissions, GYM_STAFF_ROLES } from '@fitlog/domain';
import { canDo, STAFF_ACTIONS, type StaffAction } from '../staff-actions';

/**
 * The shell's action table (what it offers) and the domain's `gymPermissions` (what the server enforces) are
 * two tables. Wherever an action has a server counterpart, both must answer every staff role the same, so a
 * button is never offered that the server refuses, and never withheld that the server allows.
 */
type Surface = keyof typeof gymPermissions;
const PAIRS: readonly (readonly [StaffAction, Surface, string])[] = [
  ['member.create', 'gym_command_v1', 'member.save'],
  ['member.edit', 'gym_command_v1', 'member.save'],
  ['member.archive', 'gym_command_v1', 'member.archive'],
  ['member.import', 'gym_job_enqueue_v1', 'gym.import'],
  ['plan.manage', 'gym_command_v1', 'plan.save'],
  ['membership.issue', 'gym_command_v1', 'membership.issue'],
  ['membership.cancel', 'gym_command_v1', 'membership.cancel'],
  ['membership.approve', 'freeze_command_v1', 'approve'],
  ['membership.freeze', 'freeze_command_v1', 'approve'],
  ['payment.record', 'gym_command_v1', 'payment.record'],
  ['charge.reverse', 'gym_command_v1', 'payment.reverse'],
  ['charge.refund', 'gym_command_v1', 'payment.refund'],
  ['visit.mark', 'gym_command_v1', 'visit.record'],
  ['visit.import', 'gym_command_v1', 'visit.import'],
  ['visit.review', 'gym_command_v1', 'visit.review'],
  ['gym.settings', 'gym_admin_command_v1', 'gym.update'],
  ['staff.manage', 'gym_admin_command_v1', 'staff.invite'],
  ['gym.offboard', 'gym_job_enqueue_v1', 'gym.offboard'],
  ['export.all', 'gym_job_enqueue_v1', 'gym.export'],
];

describe('the shell matrix agrees with the domain permission table', () => {
  it.each(PAIRS)('%s and %s/%s answer every staff role alike', (action, surface, kind) => {
    for (const role of GYM_STAFF_ROLES) {
      expect({ role, offered: canDo(role, action) }).toEqual({
        role,
        offered: gymCanRun(surface, kind, role),
      });
    }
  });

  it('a retired or unknown role may do nothing in either table', () => {
    for (const [action, surface, kind] of PAIRS) {
      expect(canDo('trainer', action)).toBe(false);
      expect(gymCanRun(surface, kind, 'trainer' as never)).toBe(false);
    }
  });

  it('front desk is withheld every plan, issue, approve, refund, reversal and export action in both', () => {
    for (const [action, surface, kind] of PAIRS) {
      if (
        [
          'plan.manage',
          'membership.issue',
          'membership.approve',
          'charge.refund',
          'charge.reverse',
          'export.all',
        ].includes(action)
      ) {
        expect(canDo('front_desk', action)).toBe(false);
        expect(gymCanRun(surface, kind, 'front_desk')).toBe(false);
      }
    }
  });
});

// Actions the server has no separate command for yet (reads, requests, scope not built); each is listed on purpose.
const NO_SERVER_COUNTERPART: readonly StaffAction[] = [
  'receipt.view',
  'visit.view',
  'report.view',
  'member.invite',
  'membership.renew',
  'membership.request',
  'charge.adjust',
  'programme.offer',
  'challenge.setup',
  'challenge.attendance',
  // G20.app: the server has it (gym_alert_command_v1, owner and manager), but `gymPermissions` in @fitlog/domain has no entry for that
  // route yet; verify-gym-retention.mjs refuses the front desk with 403. Move it into PAIRS when the domain entry lands.
  'retention.follow_up',
];

describe('the parity table is complete', () => {
  it('every shell action is paired with a server command or listed as having none', () => {
    const covered = new Set<StaffAction>([
      ...PAIRS.map(([action]) => action),
      ...NO_SERVER_COUNTERPART,
    ]);
    expect(STAFF_ACTIONS.filter((action) => !covered.has(action))).toEqual([]);
  });

  it('a listed action really has no pair, so the two lists cannot drift', () => {
    const paired = new Set(PAIRS.map(([action]) => action));
    expect(NO_SERVER_COUNTERPART.filter((action) => paired.has(action))).toEqual([]);
  });
});
