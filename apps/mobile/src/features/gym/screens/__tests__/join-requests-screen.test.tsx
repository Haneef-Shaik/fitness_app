import { act, fireEvent, screen } from '@testing-library/react-native';
import { GYM_ID, MEMBER_ID, mockRouteParams, resetScreenState, show } from './harness';
import { confirmJoin, declineJoin, loadJoinRequests } from '@/data/gym-join-api';
import { t, tf } from '@/lib/i18n';
import { JoinRequestsScreen } from '../JoinRequestsScreen';

// G18.join: owners and managers confirm a join request by typing the code on the person's phone. The list shows the register row and, only
// if the member shared it, the email address. The match code is never here to read.
jest.mock('@/data/gym-join-api', () => ({
  loadJoinRequests: jest.fn(),
  confirmJoin: jest.fn(),
  declineJoin: jest.fn(),
  joinFailureHint: jest.requireActual('@/data/gym-join-api').joinFailureHint,
}));

const REQUEST = '55555555-5555-4555-8555-555555555555';
const row = (extra: object = {}) => ({
  requestId: REQUEST,
  memberId: MEMBER_ID,
  memberNumber: 7,
  memberName: 'Asha Rao',
  phoneHint: '+91******1234',
  joinedOn: '2026-12-01',
  requestedAt: '2026-12-23T09:00:00+00:00',
  expiresAt: '2026-12-30T09:00:00+00:00',
  email: null,
  attemptsLeft: 5,
  ...extra,
});
const open = async (rows = [row()], options = {}) => {
  jest.mocked(loadJoinRequests).mockResolvedValue(rows as never);
  const view = await show(<JoinRequestsScreen />, options);
  return view;
};
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await act(async () => {});
};
const typeCode = (value: string) =>
  fireEvent.changeText(screen.getByLabelText(t('joinReqCodeLabel')), value);
const confirmLabel = () => tf('joinReqConfirm', { name: 'Asha Rao' });
const hint = (value: string) => Object.assign(new Error('x'), { code: 'PT409', hint: value });

beforeEach(() => {
  resetScreenState();
  jest.clearAllMocks();
  mockRouteParams.gymId = GYM_ID;
});

it('shows what staff need to check the person, and no email unless it was shared', async () => {
  await open();
  expect(screen.getByText(tf('joinReqMember', { name: 'Asha Rao', number: 7 }))).toBeOnTheScreen();
  expect(screen.getByText(tf('joinReqPhone', { phone: '+91******1234' }))).toBeOnTheScreen();
  expect(screen.getByText(t('joinReqIntro'))).toBeOnTheScreen();
  expect(screen.queryByText(/example\.invalid/)).toBeNull();
});

it('shows the shared email', async () => {
  await open([row({ email: 'asha@example.invalid' })]);
  expect(screen.getByText(tf('joinReqEmail', { email: 'asha@example.invalid' }))).toBeOnTheScreen();
});

it('says so when there is nothing to confirm', async () => {
  await open([]);
  expect(screen.getByText(t('joinReqEmpty'))).toBeOnTheScreen();
});

it('will not send until six digits are typed', async () => {
  await open();
  typeCode('123');
  await press(confirmLabel());
  expect(confirmJoin).not.toHaveBeenCalled();
  expect(screen.getByText(t('joinReqCodeShape'))).toBeOnTheScreen();
});

it('confirms with the typed code and reads the list again', async () => {
  jest
    .mocked(confirmJoin)
    .mockResolvedValue({ status: 'linked', requestId: REQUEST, memberId: MEMBER_ID });
  await open();
  typeCode('123456');
  await press(confirmLabel());
  expect(confirmJoin).toHaveBeenCalledWith(GYM_ID, REQUEST, '123456', expect.any(String));
  expect(loadJoinRequests).toHaveBeenCalledTimes(2);
  expect(screen.getByText(tf('joinReqLinked', { name: 'Asha Rao' }))).toBeOnTheScreen();
});

it('a wrong code says how many tries are left', async () => {
  jest.mocked(confirmJoin).mockResolvedValue({ status: 'code_mismatch', attemptsLeft: 4 });
  await open();
  typeCode('000000');
  await press(confirmLabel());
  expect(screen.getByText(tf('joinReqMismatch', { left: 4 }))).toBeOnTheScreen();
});

it('the last wrong code says the request is closed and reads the list again', async () => {
  jest.mocked(confirmJoin).mockResolvedValue({ status: 'code_mismatch', attemptsLeft: 0 });
  await open();
  typeCode('000000');
  await press(confirmLabel());
  expect(screen.getByText(t('joinReqLocked'))).toBeOnTheScreen();
  expect(loadJoinRequests).toHaveBeenCalledTimes(2);
});

it('a retry after a dropped line reuses the command id; a new code makes a new one', async () => {
  jest.mocked(confirmJoin).mockRejectedValue(new Error('Network request failed'));
  await open();
  typeCode('123456');
  await press(confirmLabel());
  await press(confirmLabel());
  typeCode('654321');
  await press(confirmLabel());
  const ids = jest.mocked(confirmJoin).mock.calls.map((call) => call[3]);
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[0]);
});

it.each([
  ['request_closed', 'joinReqErrClosed'],
  ['request_expired', 'joinReqErrExpired'],
  ['code_revoked', 'joinReqErrCode'],
  ['register_changed', 'joinReqErrRegister'],
  ['member_archived', 'joinReqErrArchived'],
  ['already_linked', 'joinReqErrLinked'],
  ['duplicate_identity', 'joinReqErrDuplicate'],
  ['account_unavailable', 'joinReqErrAccount'],
  ['self_confirmation', 'joinReqErrSelf'],
] as const)('a %s refusal has its own words', async (value, key) => {
  jest.mocked(confirmJoin).mockRejectedValue(hint(value));
  await open();
  typeCode('123456');
  await press(confirmLabel());
  expect(screen.getByText(t(key))).toBeOnTheScreen();
});

it('declining asks first and then tells the server', async () => {
  jest.mocked(declineJoin).mockResolvedValue({ status: 'declined', requestId: REQUEST });
  await open();
  await press(t('joinReqDecline'));
  expect(declineJoin).not.toHaveBeenCalled();
  await press(t('joinReqDeclineConfirm'));
  expect(declineJoin).toHaveBeenCalledWith(GYM_ID, REQUEST);
  expect(screen.getByText(t('joinReqDeclined'))).toBeOnTheScreen();
});

it('keeping the request after opening the dialog sends nothing', async () => {
  await open();
  await press(t('joinReqDecline'));
  await press(t('joinReqKeep'));
  expect(declineJoin).not.toHaveBeenCalled();
});

it('speaks Hindi and keeps the code field in light theme', async () => {
  await open([row()], { locale: 'hi', scheme: 'light' });
  expect(screen.getByText(t('joinReqIntro'))).toBeOnTheScreen();
  expect(t('joinReqIntro')).toMatch(/[ऀ-ॿ]/);
  expect(screen.getByLabelText(t('joinReqCodeLabel'))).toBeOnTheScreen();
});
