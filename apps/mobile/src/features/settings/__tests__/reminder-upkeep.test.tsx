/** SC-6 K-06: the phone's reminders are re-planned on every launch and return to the app, at most every few hours. */
import { act, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { ReminderUpkeep, UPKEEP_INTERVAL_MS } from '../ReminderUpkeep';
import { memberFixture } from './settings-fixtures';

let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

let listener: ((state: AppStateStatus) => void) | null = null;
const remove = jest.fn();
beforeEach(() => {
  mockMember = memberFixture();
  listener = null;
  remove.mockReset();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    listener = handler as (state: AppStateStatus) => void;
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

const flush = () => act(async () => {});

describe('ReminderUpkeep', () => {
  it('re-plans the reminders in the member’s zone when the app starts', async () => {
    const resync = jest.fn(async () => 'scheduled' as const);
    render(<ReminderUpkeep resync={resync} now={() => 1_000} />);
    await flush();
    expect(resync).toHaveBeenCalledWith('Asia/Kolkata');
  });

  it('re-plans again on return to the app once the interval has passed, not before', async () => {
    let clock = 1_000;
    const resync = jest.fn(async () => 'scheduled' as const);
    render(<ReminderUpkeep resync={resync} now={() => clock} />);
    await flush();
    clock += UPKEEP_INTERVAL_MS - 1;
    await act(async () => listener?.('active'));
    expect(resync).toHaveBeenCalledTimes(1);
    clock += 1;
    await act(async () => listener?.('background'));
    expect(resync).toHaveBeenCalledTimes(1);
    await act(async () => listener?.('active'));
    expect(resync).toHaveBeenCalledTimes(2);
  });

  it('a failed re-plan is retried on the next return, and never throws', async () => {
    let clock = 1_000;
    const resync = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('scheduled');
    render(<ReminderUpkeep resync={resync} now={() => clock} />);
    await flush();
    clock += 1;
    await act(async () => listener?.('active'));
    expect(resync).toHaveBeenCalledTimes(2);
  });

  it('without notification permission, re-plans on the very next return (from the system settings)', async () => {
    let clock = 1_000;
    const resync = jest.fn().mockResolvedValueOnce('blocked').mockResolvedValue('scheduled');
    render(<ReminderUpkeep resync={resync} now={() => clock} />);
    await flush();
    clock += 1;
    await act(async () => listener?.('active'));
    expect(resync).toHaveBeenCalledTimes(2);
    clock += 1;
    await act(async () => listener?.('active'));
    expect(resync).toHaveBeenCalledTimes(2);
  });

  it('stops listening when the member signs out', async () => {
    const view = render(<ReminderUpkeep resync={jest.fn(async () => 'off' as const)} />);
    await flush();
    view.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
