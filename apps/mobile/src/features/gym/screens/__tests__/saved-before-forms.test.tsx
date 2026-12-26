import { act, fireEvent, screen } from '@testing-library/react-native';
import { mockRefreshGym, resetScreenState, show } from './harness';
import { gymCommand, type GymAccount } from '@/data/gym-api';
import { t } from '@/lib/i18n';
import { PauseForm } from '../../freeze/PauseForm';
import type { Pauses } from '../../freeze/use-pauses';
import { GymPlansScreen } from '../../GymPlansScreen';
import { PlanForm } from '../../plans/PlanForm';

// A form that adds something must not stay one tap from adding it twice, once an earlier try is known to have been saved.
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));

beforeEach(() => {
  resetScreenState();
  jest.mocked(gymCommand).mockReset();
});

test('a plan saved by an earlier try takes the place of the form', async () => {
  jest
    .mocked(gymCommand)
    .mockRejectedValue(Object.assign(new Error('Command ID reused'), { code: '22023' }));
  const onSaved = jest.fn(async () => undefined);
  await show(<PlanForm onSaved={onSaved} onCancel={jest.fn()} />);
  fireEvent.changeText(screen.getByLabelText(t('planName')), 'Quarterly');
  fireEvent.changeText(screen.getByLabelText(t('fee')), '4000');
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: t('save') }));
  });
  expect(gymCommand).toHaveBeenCalledTimes(1);
  expect(screen.getByText(t('deskSavedBefore'))).toBeOnTheScreen();
  expect(screen.queryByLabelText(t('planName'))).toBeNull();
  await act(async () => {
    fireEvent.press(screen.getByText(t('deskSavedSeePlans')));
  });
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('a pause saved by an earlier try leaves a form that has to be filled in again', async () => {
  const send = jest.fn(
    async (_kind: unknown, _payload: unknown, _operation: string, savedBefore?: () => void) => {
      savedBefore?.();
      return false;
    },
  );
  const account = {
    member: { id: 'm', archived: false },
    memberships: [
      {
        id: 'ms',
        starts_on: '2026-01-01',
        ends_on: '2027-12-31',
        snapshot: { freeze_days: 30 },
        cancelled_on: null,
      },
    ],
    freezes: [],
  } as unknown as GymAccount;
  await show(
    <PauseForm
      account={account}
      membershipId="ms"
      pauses={{ send, busy: false } as unknown as Pauses}
    />,
  );
  fireEvent.changeText(screen.getByLabelText(t('freezeReason')), 'Travel');
  const ask = () => screen.getByRole('button', { name: t('requestFreeze') });
  await act(async () => {
    fireEvent.press(ask());
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText(t('freezeReason')).props.value).toBe('');
  expect(ask()).toBeDisabled();
});

describe('a plan that was saved is never called unsaved because the list could not be read after it', () => {
  const offline = () => new TypeError('Network request failed');

  test('a new plan', async () => {
    jest.mocked(gymCommand).mockResolvedValue(undefined as never);
    mockRefreshGym.mockRejectedValue(offline());
    await show(<GymPlansScreen />);
    fireEvent.press(screen.getByText(t('newPlan')));
    fireEvent.changeText(screen.getByLabelText(t('planName')), 'Quarterly');
    fireEvent.changeText(screen.getByLabelText(t('fee')), '4000');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('save') }));
    });
    expect(screen.queryByText(t('ownErrOffline'))).toBeNull();
    expect(screen.queryByLabelText(t('planName'))).toBeNull();
    expect(screen.getByText(t('deskSavedNotRead'))).toBeOnTheScreen();
    mockRefreshGym.mockResolvedValue(undefined);
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.queryByText(t('deskSavedNotRead'))).toBeNull();
  });

  test('taking a plan off sale again after a lost answer is the same send, not a new change', async () => {
    jest
      .mocked(gymCommand)
      .mockRejectedValueOnce(offline())
      .mockResolvedValue(undefined as never);
    await show(<GymPlansScreen />);
    for (let tap = 0; tap < 2; tap += 1) {
      await act(async () => {
        fireEvent.press(screen.getByText(t('archive')));
      });
    }
    const [first, second] = jest.mocked(gymCommand).mock.calls;
    expect(first![3]).toEqual(expect.any(String));
    expect(second).toEqual(first);
  });

  test('a plan taken off sale', async () => {
    jest.mocked(gymCommand).mockResolvedValue(undefined as never);
    mockRefreshGym.mockRejectedValue(offline());
    await show(<GymPlansScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText(t('archive')));
    });
    expect(screen.queryByText(t('ownErrOffline'))).toBeNull();
    expect(screen.getByText(t('deskSavedNotRead'))).toBeOnTheScreen();
  });
});
