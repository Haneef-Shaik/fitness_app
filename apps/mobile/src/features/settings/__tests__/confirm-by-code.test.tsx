/** QA-12: the code confirmation in settings keeps PRD 5.1's rules, as the sign-in screen does. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { ConfirmByCode } from '../ConfirmByCode';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
const mockSend = jest.fn();
const mockVerify = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  sendOwnCode: (...args: unknown[]) => mockSend(...args),
  verifyOwnCode: (...args: unknown[]) => mockVerify(...args),
}));

const confirmed = jest.fn();
const press = (name: string | RegExp) =>
  act(async () => fireEvent.press(screen.getByRole('button', { name })));
const wait = (seconds: number) => act(async () => jest.advanceTimersByTime(seconds * 1000));
const enter = async (code: string) => {
  fireEvent.changeText(screen.getByLabelText('Code'), code);
  await press('Verify');
};
const sent = async () => {
  await renderKit(
    <ConfirmByCode email="asha@example.test" intro="Confirm it is you." onConfirmed={confirmed} />,
  );
  await press('Email me a code');
};

beforeEach(() => {
  jest.useFakeTimers();
  [mockSend, mockVerify, confirmed].forEach((m) => m.mockReset());
  mockSend.mockResolvedValue(undefined);
  mockVerify.mockResolvedValue(undefined);
});
afterEach(() => jest.useRealTimers());

it('another code can be asked for only after sixty seconds', async () => {
  await sent();
  const waiting = screen.getByRole('button', { name: /Resend in/ });
  expect(waiting).toBeDisabled();
  await wait(59);
  expect(screen.getByRole('button', { name: /Resend in/ })).toBeDisabled();
  await wait(1);
  await press('Send a new code');
  expect(mockSend).toHaveBeenCalledTimes(2);
});

it('five wrong codes end the challenge; a sixth is not sent to the server', async () => {
  mockVerify.mockRejectedValue(new SettingsFailure('invalid'));
  await sent();
  for (let attempt = 0; attempt < 5; attempt += 1) await enter('11111111');
  expect(screen.getByText('Too many wrong codes. Send a new code to try again.')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
  await press('Verify');
  expect(mockVerify).toHaveBeenCalledTimes(5);
  expect(confirmed).not.toHaveBeenCalled();
});

it('a failure that is not a wrong code costs no attempt', async () => {
  mockVerify.mockRejectedValue(new Error('offline'));
  await sent();
  for (let attempt = 0; attempt < 6; attempt += 1) await enter('11111111');
  expect(mockVerify).toHaveBeenCalledTimes(6);
});

it('a code older than five minutes is not sent to the server, and a new one starts over', async () => {
  await sent();
  await wait(300);
  expect(screen.getByText('This code has expired. Send a new one.')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
  await press('Send a new code');
  await enter('12345678');
  expect(mockVerify).toHaveBeenCalledWith('asha@example.test', '12345678');
  expect(confirmed).toHaveBeenCalledTimes(1);
});
