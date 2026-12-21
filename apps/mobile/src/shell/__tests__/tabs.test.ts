import { STAFF_ACTIONS, canDo, type StaffAction } from '../staff-actions';
import { tabsFor, type ShellTab } from '../tabs';
import { STAFF_ROLES, parseStaffRole, type Workspace } from '../workspace';

const personal = (gym: 'hidden' | 'unlinked' | 'linked'): Workspace => ({ kind: 'personal', gym });
const gymWorkspace: Workspace = { kind: 'gym', gymId: '11111111-1111-4111-8111-111111111111' };
const ids = (tabs: readonly ShellTab[]) => tabs.map((tab) => tab.id);
const labels = (tabs: readonly ShellTab[]) => tabs.map((tab) => tab.labelKey);
const actionsOf = (tabs: readonly ShellTab[]) => tabs.flatMap((tab) => tab.actions);

describe('tabsFor: member shell (PRD 19.1)', () => {
  it('shows Today, Train, Food, Progress and Gym once the gym pilot is enabled and the member is linked', () => {
    const tabs = tabsFor(personal('linked'), 'member');
    expect(ids(tabs)).toEqual(['today', 'train', 'food', 'progress', 'gym']);
    expect(labels(tabs)).toEqual(['today', 'train', 'food', 'progress', 'gym']);
  });

  it('hides Gym entirely until the pilot is enabled', () => {
    const tabs = tabsFor(personal('hidden'), 'member');
    expect(ids(tabs)).toEqual(['today', 'train', 'food', 'progress']);
  });

  it('offers Join gym, not an empty gym card, to an unlinked member after enablement', () => {
    const tabs = tabsFor(personal('unlinked'), 'member');
    expect(ids(tabs)).toEqual(['today', 'train', 'food', 'progress', 'gym']);
    expect(tabs.find((tab) => tab.id === 'gym')?.labelKey).toBe('joinGym');
  });

  it('gives every tab a route, a native icon pair and a Momentum asset', () => {
    for (const tab of tabsFor(personal('linked'), 'member')) {
      expect(tab.route).toBe(tab.id);
      expect(tab.sf).not.toBe('');
      expect(tab.md).not.toBe('');
      expect(tab.asset).toMatch(/^img/);
    }
  });

  it('carries no staff action: members have none', () => {
    expect(actionsOf(tabsFor(personal('linked'), 'member'))).toEqual([]);
  });

  it.each(['owner', 'manager', 'front_desk', 'trainer', '', 'anything'])(
    'shows the same member tabs to %s in the personal workspace: a gym role grants nothing personal',
    (role) => {
      expect(ids(tabsFor(personal('linked'), role))).toEqual([
        'today',
        'train',
        'food',
        'progress',
        'gym',
      ]);
    },
  );
});

describe('tabsFor: staff shell (PRD 19.1)', () => {
  it.each(['owner', 'manager', 'front_desk'])(
    'shows Today, Members, Money, Visits and More to %s',
    (role) => {
      const tabs = tabsFor(gymWorkspace, role);
      expect(ids(tabs)).toEqual(['today', 'members', 'money', 'visits', 'more']);
      expect(labels(tabs)).toEqual(['today', 'members', 'money', 'visits', 'more']);
    },
  );

  it('has no Train, Food, Progress or Gym tab in the staff shell', () => {
    for (const role of STAFF_ROLES) {
      const shown = ids(tabsFor(gymWorkspace, role));
      for (const personalTab of ['train', 'food', 'progress', 'gym'])
        expect(shown).not.toContain(personalTab);
    }
  });

  it.each(['member', 'trainer', 'coach', '', 'OWNER', 'owner '])(
    'fails closed for the role %p: no staff tabs at all',
    (role) => {
      expect(tabsFor(gymWorkspace, role)).toEqual([]);
    },
  );

  it('removes the restricted actions for front desk and leaves the permitted ones', () => {
    const frontDesk = actionsOf(tabsFor(gymWorkspace, 'front_desk'));
    for (const restricted of [
      'gym.settings',
      'staff.manage',
      'export.all',
      'plan.manage',
      'charge.reverse',
      'charge.refund',
      'charge.adjust',
      'report.view',
      'programme.offer',
      'membership.approve',
      'retention.follow_up',
    ] as const) {
      expect(frontDesk).not.toContain(restricted);
    }
    for (const permitted of [
      'member.edit',
      'membership.request',
      'payment.record',
      'visit.mark',
    ] as const) {
      expect(frontDesk).toContain(permitted);
    }
  });

  it('gives owner and manager the approval, price and refund actions', () => {
    for (const role of ['owner', 'manager'] as const) {
      const granted = actionsOf(tabsFor(gymWorkspace, role));
      for (const action of [
        'membership.approve',
        'plan.manage',
        'charge.refund',
        'report.view',
      ] as const) {
        expect(granted).toContain(action);
      }
      expect(granted).not.toContain('membership.request');
    }
  });

  it('keeps settings, staff roles, offboarding and export-all to the owner', () => {
    const forRole = (role: string) => actionsOf(tabsFor(gymWorkspace, role));
    for (const action of ['gym.settings', 'staff.manage', 'gym.offboard', 'export.all'] as const) {
      expect(forRole('owner')).toContain(action);
      expect(forRole('manager')).not.toContain(action);
      expect(forRole('front_desk')).not.toContain(action);
    }
  });

  it.each(STAFF_ROLES)(
    'carries exactly the actions the matrix grants %s: every one, once, in some tab',
    (role) => {
      const shown = actionsOf(tabsFor(gymWorkspace, role));
      const granted = STAFF_ACTIONS.filter((action) => canDo(role, action));
      expect([...shown].sort()).toEqual([...granted].sort());
    },
  );

  it('never offers an action twice in one shell', () => {
    const owner = actionsOf(tabsFor(gymWorkspace, 'owner'));
    expect(new Set(owner).size).toBe(owner.length);
  });
});

describe('staff action matrix (PRD 9, permission matrix), row by row', () => {
  // [action, owner, manager, front desk]
  const rows: readonly (readonly [StaffAction, boolean, boolean, boolean])[] = [
    ['gym.settings', true, false, false],
    ['staff.manage', true, false, false],
    ['gym.offboard', true, false, false],
    ['export.all', true, false, false],
    ['member.create', true, true, true],
    ['member.edit', true, true, true],
    ['member.import', true, true, true],
    ['member.archive', true, true, true],
    ['member.invite', true, true, true],
    ['membership.issue', true, true, false],
    ['membership.renew', true, true, false],
    ['membership.freeze', true, true, false],
    ['membership.cancel', true, true, false],
    ['membership.approve', true, true, false],
    ['membership.request', false, false, true],
    ['plan.manage', true, true, false],
    ['payment.record', true, true, true],
    ['receipt.view', true, true, true],
    ['charge.reverse', true, true, false],
    ['charge.refund', true, true, false],
    ['charge.adjust', true, true, false],
    ['report.view', true, true, false],
    ['visit.view', true, true, true],
    ['visit.mark', true, true, true],
    // G19.api: the server refuses front desk for the device-file import and for a time review.
    ['visit.import', true, true, false],
    ['visit.review', true, true, false],
    ['programme.offer', true, true, false],
    ['challenge.setup', true, true, false],
    ['challenge.attendance', true, true, true],
    ['retention.follow_up', true, true, false],
  ];

  it.each(rows)('%s: owner %s, manager %s, front desk %s', (action, owner, manager, frontDesk) => {
    expect(canDo('owner', action)).toBe(owner);
    expect(canDo('manager', action)).toBe(manager);
    expect(canDo('front_desk', action)).toBe(frontDesk);
  });

  it('covers every defined action exactly once', () => {
    expect(rows.map(([action]) => action).sort()).toEqual([...STAFF_ACTIONS].sort());
  });

  it('has no action that reaches personal fitness data, whatever the role (PRD 16.1)', () => {
    for (const action of STAFF_ACTIONS) {
      expect(action).not.toMatch(/session|workout|food|meal|body|goal|photo|\bai\b|health|measure/);
    }
  });

  it('denies an unknown or retired role every action', () => {
    for (const action of STAFF_ACTIONS) {
      expect(canDo('trainer', action)).toBe(false);
      expect(canDo(undefined, action)).toBe(false);
      expect(canDo('member', action)).toBe(false);
    }
  });
});

describe('parseStaffRole', () => {
  it('accepts the three database roles only, exactly', () => {
    expect(STAFF_ROLES).toEqual(['owner', 'manager', 'front_desk']);
    expect(parseStaffRole('owner')).toBe('owner');
    expect(parseStaffRole('manager')).toBe('manager');
    expect(parseStaffRole('front_desk')).toBe('front_desk');
  });

  it.each(['trainer', 'member', 'Owner', ' owner', 'front-desk', '', null, undefined, 3])(
    'rejects %p',
    (raw) => {
      expect(parseStaffRole(raw)).toBeNull();
    },
  );
});
