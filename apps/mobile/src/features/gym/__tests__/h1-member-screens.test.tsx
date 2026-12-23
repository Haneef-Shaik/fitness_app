import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import type { ShellValue } from '@/shell/ShellProvider';
import { FreezeScreen } from '../FreezeScreen';
import { GymCardScreen } from '../GymCardScreen';
import { GymMemberScreen } from '../GymMembersScreen';
import { GymPermissionsScreen } from '../GymPermissionsScreen';
import { ReceiptScreen } from '../ReceiptScreen';
import { JoinGymFlow } from '../join/JoinGymFlow';

/**
 * H1 (G18.app, PRD 12.2, 16.1): no member-facing gym screen shows a linked member the staff-only notes, tags or external ID of
 * their own record. The server already strips them (G18.api); this proves the screens would not show them either, whatever a
 * response carried. Each sentinel is planted in the data a screen reads, and not one may appear anywhere in what it draws,
 * in either theme, text or accessibility label alike.
 */
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-svg', () => {
  const Nothing = () => null;
  return {
    __esModule: true,
    default: Nothing,
    SvgXml: Nothing,
    Circle: Nothing,
    Line: Nothing,
    Path: Nothing,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'generated-id' }));
const mockPrinted: string[] = [];
jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn(async ({ html }: { html: string }) => {
    mockPrinted.push(html);
    return { uri: 'file:///receipt.pdf' };
  }),
  printAsync: jest.fn(async () => {}),
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const NOTES = 'SENTINEL-STAFF-NOTES-4f1';
const TAGS = 'SENTINEL-STAFF-TAGS-4f1';
const EXTERNAL = 'SENTINEL-EXTERNAL-ID-4f1';
const REASON = 'SENTINEL-STAFF-REASON-4f1';
const SENTINELS = [NOTES, TAGS, EXTERNAL, REASON];

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    }),
    useLocalSearchParams: () => ({
      gymId: '11111111-1111-4111-8111-111111111111',
      memberId: '33333333-3333-4333-8333-333333333333',
      receiptId: 'rc-1',
    }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('@/data/MemberProvider', () => {
  const store = {
    profile: { id: '00000000-0000-4000-8000-0000000000aa' },
    snapshot: { drafts: {} },
    getSnapshot() {
      return store.snapshot;
    },
    subscribe: () => () => undefined,
    saveDraft: async () => undefined,
    mutateDraft: async () => undefined,
  };
  return {
    useMember: () => ({
      store,
      profile: {
        id: '00000000-0000-4000-8000-0000000000aa',
        locale: 'en',
        timezone: 'Asia/Kolkata',
      },
    }),
  };
});
jest.mock('@/data/gym-outbox', () => ({ queueGymCommand: jest.fn(), gymOperations: () => [] }));
jest.mock('@/data/useDraft', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  return {
    useDraft: <T,>(_key: string, initial: T) => {
      const [value, set] = useState(initial);
      return {
        value,
        setValue: (u: (d: T) => T) => set(u),
        clear: jest.fn(async () => {}),
        resume: jest.fn(),
      };
    },
  };
});
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('../freeze-api', () => ({
  freezeCommand: jest.fn(),
  freezePreview: jest.fn(),
  freezeReviewSchema: { parse: (value: unknown) => value },
}));
let mockRole = 'member';
jest.mock('../GymProvider', () => ({
  useGym: () => ({
    gym: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Iron Works',
      timezone: 'Asia/Kolkata',
    },
    plans: [],
    role: mockRole,
    can: () => false,
    refresh: jest.fn(),
  }),
}));
const at = '2026-12-20T20:50:50.996+00:00';
// An account as a hostile or buggy response could carry it: staff-only fields on the member row, reasons on the ledger.
const mockAccount = {
  member: {
    id: MEMBER,
    gym_id: GYM,
    name: 'Asha',
    number: 12,
    phone: '+916000000101',
    age_status: 'adult',
    archived: false,
    revision: 1,
    notes: NOTES,
    tags: [TAGS],
    external_id: EXTERNAL,
  },
  memberships: [
    {
      id: 'ms1',
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      cancelled_on: null,
      cancel_reason: REASON,
      snapshot: {},
    },
  ],
  freezes: [
    {
      id: 'f1',
      status: 'pending',
      starts_on: '2026-12-10',
      ends_on: '2026-12-12',
      decision_reason: REASON,
      membership_id: 'ms1',
      revision: 1,
    },
  ],
  charges: [],
  adjustments: [],
  payments: [],
  principal: [],
  allocations: [],
  receipts: [
    {
      id: 'rc-1',
      number: 'IW/1',
      kind: 'payment',
      issued_at: at,
      snapshot: {
        amountPaise: 100000,
        balance: { due: 0, credit: 0 },
        note: REASON,
        reason: REASON,
      },
    },
  ],
  visits: [{ id: 'v1', local_date: '2026-12-21', verification: 'staff_verified', reason: REASON }],
};
jest.mock('../hooks', () => ({
  ...jest.requireActual<typeof import('../hooks')>('../hooks'),
  useGymAccount: () => ({
    account: mockAccount,
    error: '',
    setError: jest.fn(),
    refresh: jest.fn(),
  }),
}));

let mockShell: ShellValue;
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => mockShell }));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));

const cardWithStaffText = () => ({
  gym: { id: GYM, code: 'IRON', name: 'Iron Works', timezone: 'Asia/Kolkata' },
  member: {
    id: MEMBER,
    gym_id: GYM,
    name: 'Asha Rao',
    number: 30,
    email: null,
    phone: null,
    age_status: 'adult',
    joined_on: '2026-11-21',
    notice_version: 'dev',
    linked_user_id: null,
    archived: false,
    revision: 3,
    created_at: at,
    updated_at: at,
  },
  permissions: { noticeVersion: 'dev', utilityMessages: true, operationalLinkSince: at },
  memberships: [
    {
      id: 'ms1',
      starts_on: '2020-01-01',
      ends_on: '2999-01-01',
      cancelled_on: null,
      cancel_reason: REASON,
      snapshot: { name: 'One month', notes: REASON },
    },
  ],
  charges: [{ id: 'c1', label: 'One month', reason: REASON }],
  adjustments: [{ id: 'a1', delta_paise: -100, reason: REASON }],
  payments: [{ id: 'p1', amount_paise: 100, note: REASON, reference: 'UPI-1', method: 'upi' }],
  receipts: [
    {
      id: 'rc-1',
      number: 'IW/1',
      kind: 'payment',
      issued_at: at,
      snapshot: { amountPaise: 100000, note: REASON, reason: REASON },
    },
  ],
  principal: [{ id: 'pe1', reason: REASON }],
  allocations: [],
  visits: [{ id: 'v1', local_date: '2026-12-21', verification: 'staff_verified', reason: REASON }],
  freezes: [
    {
      id: 'f1',
      status: 'pending',
      starts_on: '2026-12-22',
      ends_on: '2026-12-24',
      reason: REASON,
      decision_reason: REASON,
    },
  ],
  balance: { due: 100, credit: 0 },
});

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const shell = (): ShellValue => ({
  userId: 'user-1',
  gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }),
  consent: ready(new Set()),
  entitlements: { status: 'unavailable' },
  gymTab: 'linked',
  gymPilotEnabled: true,
  getCurrentGymId: () => null,
  setCurrentGymId: jest.fn(),
  refresh: jest.fn(),
});

const SCREENS: readonly (readonly [string, () => React.ReactElement])[] = [
  ['the gym card (N-01, N-04, N-10)', () => <GymCardScreen />],
  ['Gym permissions (N-05)', () => <GymPermissionsScreen />],
  ['the member record', () => <GymMemberScreen />],
  ['a receipt', () => <ReceiptScreen />],
  ['the freeze screen', () => <FreezeScreen />],
  ['the join flow', () => <JoinGymFlow onLinked={jest.fn()} onDecline={jest.fn()} />],
];

beforeEach(() => {
  setCurrentLocale('en');
  mockRole = 'member';
  mockShell = shell();
  mockRpc.mockReset();
  mockRpc.mockResolvedValue({ data: cardWithStaffText(), error: null });
});

describe.each(schemes)('H1: no member-facing gym screen shows staff-only text (%s)', (scheme) => {
  it.each(SCREENS)('%s', async (_name, element) => {
    await renderKit(element(), { scheme });
    await act(async () => {});
    const drawn = JSON.stringify(screen.toJSON());
    for (const sentinel of SENTINELS) expect(drawn).not.toContain(sentinel);
  });
});

describe('H1: the gym card is built from named fields, not from the response', () => {
  it('the card read draws no staff text even though every free-text column carries a sentinel', async () => {
    await renderKit(<GymCardScreen />);
    await act(async () => {});
    expect(screen.getAllByText('Iron Works').length).toBeGreaterThan(0);
    const drawn = JSON.stringify(screen.toJSON());
    for (const sentinel of SENTINELS) expect(drawn).not.toContain(sentinel);
    // and it is the real card that is on screen, so the test above is not vacuous
    expect(screen.getByText(t('cardPermissions'))).toBeOnTheScreen();
  });

  it.each(['notes', 'tags', 'external_id'])(
    'a card whose member row carries %s is refused whole: an error is shown, never the data',
    async (field) => {
      const card = cardWithStaffText();
      mockRpc.mockResolvedValue({
        data: { ...card, member: { ...card.member, [field]: field === 'tags' ? [TAGS] : NOTES } },
        error: null,
      });
      await renderKit(<GymCardScreen />);
      await act(async () => {});
      expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
      const drawn = JSON.stringify(screen.toJSON());
      for (const sentinel of SENTINELS) expect(drawn).not.toContain(sentinel);
    },
  );

  it('the join preview draws the gym’s name and nothing from a member record', async () => {
    mockRpc.mockResolvedValue({
      data: { status: 'valid', gymName: 'Iron Works', expiresAt: at },
      error: null,
    });
    await renderKit(<JoinGymFlow onLinked={jest.fn()} onDecline={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'ABCDEFGHJKLM');
    fireEvent.press(screen.getByText(t('joinContinue')));
    await act(async () => {});
    expect(
      screen.getAllByText(tf('joinPreviewTitle', { gym: 'Iron Works' })).length,
    ).toBeGreaterThan(0);
    const drawn = JSON.stringify(screen.toJSON());
    for (const sentinel of SENTINELS) expect(drawn).not.toContain(sentinel);
  });
});

describe('H1: the printed receipt carries no staff text for a member', () => {
  it('leaves the reason out of the printed receipt for a member and keeps it for staff', async () => {
    mockPrinted.length = 0;
    const print = async () => {
      await renderKit(<ReceiptScreen />);
      await act(async () => {});
      await act(async () => {
        fireEvent.press(screen.getByText(t('printReceipt')));
      });
      await act(async () => {});
    };
    await print();
    expect(mockPrinted).toHaveLength(1);
    expect(mockPrinted[0]).toContain('IW/1');
    expect(mockPrinted[0]).not.toContain(REASON);
    screen.unmount();
    mockPrinted.length = 0;
    mockRole = 'owner';
    await print();
    expect(mockPrinted[0]).toContain(REASON);
  });
});

// The guard must not over-hide: staff still read the reasons of a freeze (the member screens above hide them for a member only).
describe('H1: staff still see the reasons staff typed', () => {
  it.each(['owner', 'manager', 'front_desk'])(
    '%s sees the freeze reason on the freeze screen',
    async (role) => {
      mockRole = role;
      await renderKit(<FreezeScreen />);
      await act(async () => {});
      expect(JSON.stringify(screen.toJSON())).toContain(REASON);
    },
  );
});
