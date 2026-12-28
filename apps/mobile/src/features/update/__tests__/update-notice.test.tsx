import type { ReactElement } from 'react';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { Dialog, Sheet } from '@/ui';
import type { NativeAppUpdate, UpdateResult } from '../app-update';
import { ASK_AGAIN_MS, UpdateNotice, isLanding } from '../UpdateNotice';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
let mockSegments: string[] = [];
jest.mock('expo-router', () => ({ useSegments: () => mockSegments }));

const TITLE = 'A new version is ready';
const HOME = ['(member)', 'today'];
let changed: ((state: AppStateStatus) => void) | undefined;
let now = 0;

beforeEach(() => {
  mockSegments = HOME;
  changed = undefined;
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    changed = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  setCurrentLocale('en');
});

function play(offered = true) {
  return {
    check: jest.fn(async () => offered),
    start: jest.fn(async (): Promise<UpdateResult> => 'cancelled'),
    openStore: jest.fn(async () => {}),
  };
}
const tree = (updates: NativeAppUpdate | null, other?: ReactElement) => (
  <ThemeProvider>
    {other}
    <UpdateNotice updates={updates} />
  </ThemeProvider>
);
async function openApp(updates: NativeAppUpdate | null) {
  const view = render(tree(updates));
  await act(async () => {});
  return view;
}
const comeBack = () => act(async () => changed?.('active'));
const press = (label: string) =>
  act(async () => {
    fireEvent.press(screen.getByRole('button', { name: label }));
  });

describe('the notice that a new version is ready', () => {
  it('shows when the app opens and Play has one', async () => {
    await openApp(play());
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Update now' })).toBeOnTheScreen();
  });

  it('shows in Hindi for a member who uses Hindi', async () => {
    setCurrentLocale('hi');
    await openApp(play());
    expect(screen.getByText('नया वर्शन तैयार है')).toBeOnTheScreen();
  });

  it('says nothing when there is none, or where Play cannot be asked', async () => {
    await openApp(play(false));
    expect(screen.queryByText(TITLE)).toBeNull();
    screen.unmount();
    await openApp(null);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('starts the update on Update now', async () => {
    const updates = play();
    await openApp(updates);
    await press('Update now');
    expect(updates.start).toHaveBeenCalledTimes(1);
  });

  it('starts one update however often the button is pressed', async () => {
    const updates = play();
    updates.start.mockImplementation(() => new Promise(() => {}));
    await openApp(updates);
    const button = screen.getByRole('button', { name: 'Update now' });
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(updates.start).toHaveBeenCalledTimes(1);
  });

  it('stays away after Later, then asks again some hours on', async () => {
    const updates = play();
    await openApp(updates);
    await press('Later');
    expect(screen.queryByText(TITLE)).toBeNull();
    now += ASK_AGAIN_MS - 1;
    await comeBack();
    expect(screen.queryByText(TITLE)).toBeNull();
    now += 1;
    await comeBack();
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
  });

  it('asks again the next time the app is opened after Later', async () => {
    const updates = play();
    await openApp(updates);
    await press('Later');
    screen.unmount();
    await openApp(updates);
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
  });

  it('does not ask again straight after No on Play’s own screen, which brings the app back to the front', async () => {
    const updates = play();
    let answer: (result: UpdateResult) => void = () => {};
    updates.start.mockImplementation(() => new Promise((done) => (answer = done)));
    await openApp(updates);
    await press('Update now');
    await comeBack();
    await act(async () => answer('cancelled'));
    await comeBack();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('drops an answer from Play that arrives after Later', async () => {
    const updates = play();
    await openApp(updates);
    let late: (offered: boolean) => void = () => {};
    updates.check.mockImplementation(() => new Promise((done) => (late = done)));
    await comeBack();
    await press('Later');
    await act(async () => late(true));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('finds a release that came out while the app was still open in the background', async () => {
    const updates = play(false);
    await openApp(updates);
    updates.check.mockResolvedValue(true);
    await act(async () => changed?.('background'));
    expect(screen.queryByText(TITLE)).toBeNull();
    await comeBack();
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
  });

  it('waits for a main screen rather than cover a workout', async () => {
    mockSegments = ['session', '[id]'];
    const updates = play();
    const view = await openApp(updates);
    expect(screen.queryByText(TITLE)).toBeNull();
    mockSegments = HOME;
    view.rerender(tree(updates));
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
  });

  it.each([
    [
      'a sheet',
      (open: boolean) => (
        <Sheet visible={open} title="Oats" closeLabel="Close" onDismiss={() => {}}>
          <Text>120 g</Text>
        </Sheet>
      ),
    ],
    [
      'a dialog',
      (open: boolean) => (
        <Dialog
          visible={open}
          title="Remove?"
          message="Oats"
          confirmLabel="Remove"
          cancelLabel="Keep"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      ),
    ],
  ])(
    'waits for %s that is open on a main screen, where something may be half typed',
    async (_name, other) => {
      const updates = play();
      const view = render(tree(updates, other(true)));
      await act(async () => {});
      expect(screen.queryByText(TITLE)).toBeNull();
      view.rerender(tree(updates, other(false)));
      expect(screen.getByText(TITLE)).toBeOnTheScreen();
    },
  );

  it('does not ask Play again while Play’s own screen is up', async () => {
    const updates = play();
    updates.start.mockImplementation(() => new Promise(() => {}));
    await openApp(updates);
    await press('Update now');
    updates.check.mockResolvedValue(false);
    await comeBack();
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
  });

  it('takes Later as the last word when Play fails after it: no store page, and no old error next time', async () => {
    const updates = play();
    let answer: (result: UpdateResult) => void = () => {};
    updates.start.mockImplementation(() => new Promise((done) => (answer = done)));
    updates.openStore.mockRejectedValue(new Error('no store'));
    await openApp(updates);
    await press('Update now');
    await press('Later');
    expect(screen.queryByText(TITLE)).toBeNull();
    await act(async () => answer('failed'));
    expect(updates.openStore).not.toHaveBeenCalled();
    now += ASK_AGAIN_MS;
    await comeBack();
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
    expect(screen.queryByText(/Google Play didn’t open/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Update now' })).toBeEnabled();
  });

  it('keeps the notice open and says what to do when Google Play does not open', async () => {
    const updates = play();
    updates.start.mockResolvedValue('failed');
    updates.openStore.mockRejectedValue(new Error('no store'));
    await openApp(updates);
    await press('Update now');
    expect(
      screen.getByText('Google Play didn’t open. Open the Play Store and search for FitLog.'),
    ).toBeOnTheScreen();
  });
});

describe('the screens it may open over', () => {
  it.each([
    ['member tabs', ['(member)', 'food'], true],
    ['staff tabs', ['gym', '[gymId]', '(tabs)', 'today'], true],
    ['a member’s gym card', ['gym', '[gymId]', 'card'], true],
    ['the list of gyms', ['gyms'], true],
    ['a workout', ['workout', '[id]'], false],
    ['a payment form', ['gym', '[gymId]', 'payment'], false],
    ['a food form', ['food-custom'], false],
    ['before the first screen', [], false],
  ])('%s: %s → %s', (_name, segments, expected) => {
    expect(isLanding(segments)).toBe(expected);
  });
});
