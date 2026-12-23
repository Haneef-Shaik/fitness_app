/** AP-8: the widget follows the committed records, at once, and is restamped on leaving and returning to the app. */
import { act, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { WidgetUpkeep } from '../WidgetUpkeep';
import type { WidgetSnapshot } from '../snapshot';
import { meal, memberData, NOW, session, USER, ZONE } from './fixtures';

const member = (over: Record<string, unknown> = {}) => ({
  profile: { id: USER, timezone: ZONE, locale: 'en', weeklyGoal: 3 },
  data: memberData(),
  ready: true,
  ...over,
});
let mockMember = member();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));
let mockLock = false;
jest.mock('../use-widget-lock', () => ({
  useWidgetLockPreference: () => ({ value: mockLock }),
}));
let mockDate = '2026-12-24';
jest.mock('@/features/today/use-local-today', () => ({ useLocalToday: () => mockDate }));
jest.mock('../publish', () => ({ widgetPublisher: {} }));

let listener: ((state: AppStateStatus) => void) | null = null;
const remove = jest.fn();
beforeEach(() => {
  mockMember = member();
  mockLock = false;
  mockDate = '2026-12-24';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    listener = handler as (state: AppStateStatus) => void;
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

function harness() {
  const published: WidgetSnapshot[] = [];
  const calls: string[] = [];
  const publisher = {
    open: jest.fn((userId: string) => void calls.push(`open:${userId}`)),
    publish: jest.fn(async (snapshot: WidgetSnapshot) => {
      calls.push('publish');
      published.push(snapshot);
      return true;
    }),
  };
  let clock = NOW.getTime();
  const view = render(<WidgetUpkeep publisher={publisher} now={() => new Date(clock)} />);
  const update = () =>
    view.rerender(<WidgetUpkeep publisher={publisher} now={() => new Date(clock)} />);
  return { published, calls, publisher, view, update, tick: (ms: number) => (clock += ms) };
}

describe('WidgetUpkeep', () => {
  it('opens the account before its first publish', () => {
    expect(harness().calls).toEqual([`open:${USER}`, 'publish']);
  });

  it('publishes nothing until the records on the phone have been read', () => {
    mockMember = member({ ready: false });
    const { published } = harness();
    expect(published).toHaveLength(0);
  });

  it('publishes a committed meal at once', () => {
    const { published, update } = harness();
    mockMember = member({ data: memberData({ meals: [meal(30)] }) });
    update();
    expect(published.at(-1)?.protein?.grams).toBe(30);
  });

  it('publishes a committed set at once', () => {
    mockMember = member({ data: memberData({ sessions: [session({ setCount: 1 })] }) });
    const { published, update } = harness();
    mockMember = member({ data: memberData({ sessions: [session({ setCount: 2 })] }) });
    update();
    expect(published.at(-1)?.workout).toMatchObject({ state: 'active', sets: 2 });
  });

  it('does not redraw for a change that shows nothing different', () => {
    const { published, update, tick } = harness();
    tick(60_000);
    mockMember = member({ data: memberData() });
    update();
    expect(published).toHaveLength(1);
  });

  it('restamps the time when the member leaves and when they return', async () => {
    const { published, tick } = harness();
    tick(60_000);
    await act(async () => listener?.('background'));
    tick(60_000);
    await act(async () => listener?.('active'));
    await act(async () => listener?.('inactive'));
    expect(published.map((s) => s.asOf)).toEqual([
      NOW.toISOString(),
      new Date(NOW.getTime() + 60_000).toISOString(),
      new Date(NOW.getTime() + 120_000).toISOString(),
    ]);
  });

  it('publishes the lock-screen choice as soon as it changes', () => {
    const { published, update } = harness();
    mockLock = true;
    update();
    expect(published.at(-1)?.lockDetails).toBe(true);
  });

  it('publishes the new day at midnight with the app open', () => {
    const { published, update, tick } = harness();
    tick(4 * 60 * 60 * 1000);
    mockDate = '2026-12-25';
    update();
    expect(published.map((s) => s.date)).toEqual(['2026-12-24', '2026-12-25']);
  });

  it('publishes as soon as the records have been read', () => {
    mockMember = member({ ready: false });
    const { published, update } = harness();
    mockMember = member();
    update();
    expect(published).toHaveLength(1);
  });

  it('opens and publishes again for another account', () => {
    const { calls, update } = harness();
    mockMember = member({
      profile: { id: 'other', timezone: ZONE, locale: 'en', weeklyGoal: 3 },
    });
    update();
    expect(calls).toEqual([`open:${USER}`, 'publish', 'open:other', 'publish']);
  });

  it('tries the same figures again after a write that failed', async () => {
    const { publisher, published, update } = harness();
    publisher.publish.mockResolvedValueOnce(false);
    mockMember = member({ data: memberData({ meals: [meal(30)] }) });
    await act(async () => update());
    mockMember = member({ data: memberData({ meals: [meal(30)] }) });
    await act(async () => update());
    expect(published).toHaveLength(2);
    expect(publisher.publish).toHaveBeenCalledTimes(3);
  });

  it('stops listening when the workspace closes', () => {
    harness().view.unmount();
    expect(remove).toHaveBeenCalled();
  });
});
