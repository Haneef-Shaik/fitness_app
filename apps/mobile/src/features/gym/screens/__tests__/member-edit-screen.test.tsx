import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  GYM_ID,
  MEMBER_ID,
  mockDrafts,
  mockReplace,
  mockRouteParams,
  resetScreenState,
  setRole,
  show,
} from './harness';
import { gymCommand, loadGymAccount } from '@/data/gym-api';
import { t, tf } from '@/lib/i18n';
import { GymMemberEditScreen } from '../../member/MemberEditScreen';

jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });
// What the public command sends for a phone another member has: Postgres's 40001, handed on as PT409.
const phoneTaken = () => coded('PT409', 'Possible duplicate phone; owner review required');
const ACCOUNT = {
  member: {
    id: MEMBER_ID,
    gym_id: GYM_ID,
    name: 'Asha Rao',
    number: 12,
    revision: 4,
    archived: false,
    phone: '+919876500001',
    email: null,
    notes: '',
    tags: ['Morning', 'Yoga'],
    age_status: 'adult',
    joined_on: '2026-01-01',
  },
  memberships: [],
  freezes: [],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [],
  principal: [],
  allocations: [],
  visits: [],
};
const optional = (key: 'phone' | 'email') => tf('deskOptional', { label: t(key) });
const save = async () => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: t('save') }));
  });
};
const sent = () => jest.mocked(gymCommand).mock.calls.map((call) => call[2]);

beforeEach(() => {
  resetScreenState();
  mockReplace.mockClear();
  mockRouteParams.memberId = MEMBER_ID;
  jest.mocked(loadGymAccount).mockResolvedValue(ACCOUNT as never);
  jest.mocked(gymCommand).mockReset().mockResolvedValue({});
});

test('an edit keeps the member’s tags: the server replaces them with what it is sent', async () => {
  await show(<GymMemberEditScreen />);
  fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha R');
  await save();
  expect(sent()[0]).toMatchObject({
    name: 'Asha R',
    tags: ['Morning', 'Yoga'],
    expectedRevision: 4,
  });
  expect(mockReplace).toHaveBeenCalledWith({
    pathname: '/gym/[gymId]/member',
    params: { gymId: GYM_ID, memberId: MEMBER_ID },
  });
});

test('the joining date, which an edit cannot change, is shown and not asked', async () => {
  await show(<GymMemberEditScreen />);
  expect(screen.getByText(tf('deskJoinedOn', { date: '1 Jan 2026' }))).toBeOnTheScreen();
  expect(screen.queryByText(t('joinedOn'))).toBeNull();
});

test('a new member needs only a name, and is told what is wrong before anything is sent', async () => {
  mockRouteParams.memberId = 'new';
  await show(<GymMemberEditScreen />);
  await save();
  expect(screen.getByText(t('deskNameNeeded'))).toBeOnTheScreen();
  expect(gymCommand).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Dev Anand');
  await save();
  expect(sent()).toHaveLength(1);
  expect(sent()[0]).toMatchObject({ name: 'Dev Anand', phone: '' });
});

describe('a phone number another member has', () => {
  const enter = async () => {
    mockRouteParams.memberId = 'new';
    await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Kid Anand');
    fireEvent.changeText(screen.getByLabelText(optional('phone')), '98765 00001');
    await save();
  };

  test.each(['PT409', '40001'])('an owner is told so (%s) and may save it anyway', async (code) => {
    jest.mocked(gymCommand).mockRejectedValueOnce(coded(code, 'Possible duplicate phone'));
    await enter();
    expect(screen.getByText(t('deskPhoneShared'))).toBeOnTheScreen();
    expect(screen.queryByText(t('ownErrChanged'))).toBeNull();
    expect(sent()[0]).not.toHaveProperty('reviewSharedPhone');
    await act(async () => {
      fireEvent.press(screen.getByText(t('deskPhoneSharedYes')));
    });
    expect(sent()[1]).toMatchObject({ phone: '+919876500001', reviewSharedPhone: true });
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  test('front desk is told who can, and is not offered it', async () => {
    setRole('front_desk');
    jest.mocked(gymCommand).mockRejectedValue(phoneTaken());
    await enter();
    expect(screen.getByText(t('deskPhoneSharedAsk'))).toBeOnTheScreen();
    expect(screen.queryByText(t('deskPhoneSharedYes'))).toBeNull();
  });
});

test('editing a member who already shares a number does not ask about it again', async () => {
  await show(<GymMemberEditScreen />);
  fireEvent.changeText(screen.getByLabelText(optional('email')), 'asha@example.invalid');
  await save();
  expect(sent()[0]).toMatchObject({ phone: '+919876500001', reviewSharedPhone: true });
});

test('front desk editing such a member is told who can, not that something changed', async () => {
  setRole('front_desk');
  jest.mocked(gymCommand).mockRejectedValue(phoneTaken());
  await show(<GymMemberEditScreen />);
  await save();
  expect(sent()[0]).not.toHaveProperty('reviewSharedPhone');
  expect(screen.getByText(t('deskPhoneSharedAsk'))).toBeOnTheScreen();
});

test('a record changed elsewhere is said as that, even when the phone was edited too', async () => {
  jest.mocked(gymCommand).mockRejectedValue(coded('PT409', 'Member changed; refresh and review'));
  await show(<GymMemberEditScreen />);
  fireEvent.changeText(screen.getByLabelText(optional('phone')), '9876500002');
  await save();
  expect(screen.getByText(t('deskChangedUpdated'))).toBeOnTheScreen();
  expect(screen.queryByText(t('deskPhoneShared'))).toBeNull();
});

describe('an earlier try was saved, but its answer never came', () => {
  const reused = () => coded('22023', 'Command ID reused');
  const at = (revision: number) =>
    ({ ...ACCOUNT, member: { ...ACCOUNT.member, revision } }) as never;

  // The draft of a new member outlives the screen, so what is typed next may be about someone else entirely.
  test('a new member is not written over: the form steps aside for the one that was saved', async () => {
    mockRouteParams.memberId = 'new';
    jest.mocked(gymCommand).mockRejectedValueOnce(reused());
    await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Ravi Kumar');
    await save();
    expect(gymCommand).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('deskSavedBefore'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: t('save') })).toBeNull();
    const { memberId } = sent()[0] as { memberId: string };
    fireEvent.press(screen.getByText(t('deskSavedSeeMember')));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/member',
      params: { gymId: GYM_ID, memberId },
    });
  });

  test('an edit is saved on top of the earlier one', async () => {
    await show(<GymMemberEditScreen />);
    jest.mocked(gymCommand).mockRejectedValueOnce(reused());
    jest.mocked(loadGymAccount).mockResolvedValue(at(5));
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha R');
    await save();
    const [first, second] = jest.mocked(gymCommand).mock.calls;
    expect(second![2]).toMatchObject({ name: 'Asha R', expectedRevision: 5 });
    expect(second![3]).not.toBe(first![3]);
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  test('when that answer is lost too, the next try is the same send again, not a new edit', async () => {
    await show(<GymMemberEditScreen />);
    jest.mocked(gymCommand).mockRejectedValueOnce(reused());
    jest.mocked(gymCommand).mockRejectedValueOnce(new TypeError('Network request failed'));
    jest.mocked(loadGymAccount).mockResolvedValue(at(5));
    await save();
    expect(screen.getByText(t('ownErrOffline'))).toBeOnTheScreen();
    await save();
    const [, second, third] = jest.mocked(gymCommand).mock.calls;
    expect(third).toEqual(second);
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  test('a colleague’s edit made after it is not written over when the form is opened again', async () => {
    mockDrafts.kept = new Map();
    // The first send is from revision 4. It lands, and its answer is lost.
    jest.mocked(gymCommand).mockRejectedValueOnce(new TypeError('Network request failed'));
    const first = await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha R');
    await save();
    first.unmount();
    // The form is opened again at 5, and a colleague saves 6 before this is sent.
    jest.mocked(loadGymAccount).mockResolvedValueOnce(at(5));
    await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha Rao R');
    jest.mocked(loadGymAccount).mockResolvedValue(at(6));
    jest.mocked(gymCommand).mockRejectedValueOnce(reused());
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'Member changed'));
    await save();
    expect(sent().map((x) => (x as { expectedRevision: number }).expectedRevision)).toEqual([
      4, 4, 5,
    ]);
    expect(screen.getByText(t('deskChangedUpdated'))).toBeOnTheScreen();
  });

  test('a record someone else has changed since is not written over', async () => {
    await show(<GymMemberEditScreen />);
    jest.mocked(gymCommand).mockRejectedValueOnce(reused());
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'Member changed'));
    jest.mocked(loadGymAccount).mockResolvedValue(at(9));
    await save();
    expect(sent()[1]).toMatchObject({ expectedRevision: 5 });
    expect(screen.getByText(t('deskChangedUpdated'))).toBeOnTheScreen();
  });
});

describe('someone else saves this member while an edit is open', () => {
  const at = (revision: number, patch: object = {}) =>
    ({ ...ACCOUNT, member: { ...ACCOUNT.member, revision, ...patch } }) as never;
  const revisions = () => sent().map((x) => (x as { expectedRevision: number }).expectedRevision);

  test('an edit left unfinished is not sent over what was saved since', async () => {
    mockDrafts.kept = new Map();
    const first = await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha R');
    first.unmount();
    jest.mocked(loadGymAccount).mockResolvedValue(at(5));
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'Member changed'));
    await show(<GymMemberEditScreen />);
    expect(screen.getByLabelText(t('memberName')).props.value).toBe('Asha R');
    await save();
    expect(revisions()).toEqual([4]);
    expect(screen.getByText(t('deskChangedUpdated'))).toBeOnTheScreen();
  });

  test('their change is shown, what was typed is kept, and the next save works', async () => {
    await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha R');
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'Member changed'));
    jest
      .mocked(loadGymAccount)
      .mockResolvedValue(at(5, { email: 'new@example.invalid', tags: ['vip'] }));
    await save();
    expect(screen.getByLabelText(optional('email')).props.value).toBe('new@example.invalid');
    expect(screen.getByLabelText(t('memberName')).props.value).toBe('Asha R');
    await save();
    expect(revisions()).toEqual([4, 5]);
    expect(sent()[1]).toMatchObject({
      name: 'Asha R',
      email: 'new@example.invalid',
      tags: ['vip'],
    });
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  test('when both changed the same thing, the saved one is shown under what was typed', async () => {
    await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(optional('phone')), '9876500002');
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'Member changed'));
    jest.mocked(loadGymAccount).mockResolvedValue(at(5, { phone: '+919876500003' }));
    await save();
    expect(screen.getByLabelText(optional('phone')).props.value).toBe('9876500002');
    expect(screen.getByText(tf('deskSavedNow', { value: '+919876500003' }))).toBeOnTheScreen();
    // Only where the two differ.
    expect(screen.queryByText(tf('deskSavedNow', { value: 'Asha Rao' }))).toBeNull();
    fireEvent.changeText(screen.getByLabelText(optional('phone')), '+919876500003');
    expect(screen.queryByText(tf('deskSavedNow', { value: '+919876500003' }))).toBeNull();
  });

  test('when the record cannot be read again, the next try is still refused, not written over', async () => {
    await show(<GymMemberEditScreen />);
    fireEvent.changeText(screen.getByLabelText(t('memberName')), 'Asha R');
    jest.mocked(gymCommand).mockRejectedValue(coded('PT409', 'Member changed'));
    jest.mocked(loadGymAccount).mockRejectedValue(new TypeError('Network request failed'));
    await save();
    expect(screen.getByText(t('ownErrChanged'))).toBeOnTheScreen();
    await save();
    expect(revisions()).toEqual([4, 4]);
  });
});
