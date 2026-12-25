import { act, fireEvent, screen } from '@testing-library/react-native';
import { GYM_ID, MEMBER_ID, mockRouteParams, resetScreenState, setRole, show } from './harness';
import { loadGymAccount } from '@/data/gym-api';
import { unlinkMember } from '@/data/gym-join-api';
import { t, tf } from '@/lib/i18n';
import { GymMemberScreen } from '../../GymMembersScreen';

// G18.join: an owner or manager removes an account that was linked to the wrong register row.
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));
jest.mock('@/data/gym-outbox', () => ({ queueGymCommand: jest.fn(), gymOperations: () => [] }));
jest.mock('@/data/gym-join-api', () => ({
  unlinkMember: jest.fn(),
  joinFailureHint: jest.requireActual('@/data/gym-join-api').joinFailureHint,
}));

const account = (linked: boolean) => ({
  member: {
    id: MEMBER_ID,
    gym_id: GYM_ID,
    name: 'Asha Rao',
    number: 7,
    phone: null,
    email: null,
    age_status: 'adult',
    archived: false,
    revision: 4,
    linked_user_id: linked ? '66666666-6666-4666-8666-666666666666' : null,
  },
  memberships: [],
  freezes: [],
  charges: [],
  adjustments: [],
  payments: [],
  allocations: [],
  principal: [],
  receipts: [],
  visits: [],
  requests: [],
});
const open = async (linked = true) => {
  jest.mocked(loadGymAccount).mockResolvedValue(account(linked) as never);
  await show(<GymMemberScreen />);
};
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await act(async () => {});
};

beforeEach(() => {
  resetScreenState();
  jest.clearAllMocks();
  mockRouteParams.gymId = GYM_ID;
  mockRouteParams.memberId = MEMBER_ID;
});

it.each(['owner', 'manager'] as const)(
  '%s unlinks a linked member after confirming, with the row revision',
  async (role) => {
    setRole(role);
    jest.mocked(unlinkMember).mockResolvedValue({ status: 'unlinked', memberId: MEMBER_ID });
    await open();
    await press(t('unlinkAccount'));
    expect(screen.getByText(tf('unlinkAccountTitle', { name: 'Asha Rao' }))).toBeOnTheScreen();
    expect(unlinkMember).not.toHaveBeenCalled();
    await press(t('unlinkAccountConfirm'));
    expect(unlinkMember).toHaveBeenCalledWith(GYM_ID, MEMBER_ID, 4);
    expect(screen.getByText(t('unlinkAccountDone'))).toBeOnTheScreen();
    expect(loadGymAccount).toHaveBeenCalledTimes(2);
  },
);

it('the front desk is not offered it', async () => {
  setRole('front_desk');
  await open();
  expect(screen.queryByText(t('unlinkAccount'))).toBeNull();
});

it('an unlinked member has nothing to unlink', async () => {
  await open(false);
  expect(screen.queryByText(t('unlinkAccount'))).toBeNull();
});

it('a refused unlink says why', async () => {
  jest.mocked(unlinkMember).mockRejectedValue(Object.assign(new Error('x'), { code: 'PT409' }));
  await open();
  await press(t('unlinkAccount'));
  await press(t('unlinkAccountConfirm'));
  expect(screen.queryByText(t('unlinkAccountDone'))).toBeNull();
  expect(screen.getByText(t('ownErrChanged'))).toBeOnTheScreen();
});

it('a refresh that fails after the unlink does not report the unlink as failed', async () => {
  setRole('owner');
  jest.mocked(unlinkMember).mockResolvedValue({ status: 'unlinked', memberId: MEMBER_ID });
  await open();
  jest.mocked(loadGymAccount).mockRejectedValue(new Error('offline'));
  await press(t('unlinkAccount'));
  await press(t('unlinkAccountConfirm'));
  expect(screen.getByText(t('unlinkAccountDone'))).toBeOnTheScreen();
  expect(screen.queryByText(t('ownErrGeneral'))).toBeNull();
});
