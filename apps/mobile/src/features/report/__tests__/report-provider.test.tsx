import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Keyboard, Text } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n/locale';
import { captureError } from '@/lib/monitoring';
import { ErrorState } from '@/states/ErrorState';
import { supportReference } from '@/states/support-reference';
import { flat, renderKit } from '@/ui/__tests__/kit-harness';
import { captureScreenshot } from '../capture';
import { ReportProvider } from '../ReportProvider';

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
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 24, left: 0 }),
  SafeAreaView: jest.requireActual('react-native').View,
}));
let mockSegments = ['(member)', 'gym', '[gymId]', 'member'];
jest.mock('expo-router', () => ({ useSegments: () => mockSegments }));
jest.mock('expo-crypto', () => {
  let made = 0;
  return { randomUUID: () => `report-${(made += 1)}` };
});
jest.mock('../capture', () => ({ captureScreenshot: jest.fn() }));
jest.mock('@/lib/monitoring', () => ({
  ...jest.requireActual('@/lib/monitoring'),
  captureError: jest.fn(),
}));

const URL = 'https://script.google.com/macros/s/test/exec';
const answers: { ok: boolean }[] = [];
const fetcher = jest.fn(
  async (_url: string, _init: RequestInit) =>
    ({ ok: true, json: async () => answers.shift() ?? { ok: true } }) as Response,
);
const bodies = () => fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
const realFetch = global.fetch;

beforeEach(() => {
  mockSegments = ['(member)', 'gym', '[gymId]', 'member'];
  process.env.EXPO_PUBLIC_REPORT_URL = URL;
  process.env.EXPO_PUBLIC_BUILD_ID = '41-e79987f5';
  global.fetch = fetcher as unknown as typeof fetch;
  answers.length = 0;
  jest.mocked(captureScreenshot).mockResolvedValue('QUJD');
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_REPORT_URL;
  delete process.env.EXPO_PUBLIC_BUILD_ID;
  global.fetch = realFetch;
});

const openReport = async (name = 'Report a problem') => {
  fireEvent.press(screen.getByRole('button', { name }));
  await screen.findByTestId('report-comment');
};
const write = (text: string) => fireEvent.changeText(screen.getByTestId('report-comment'), text);
const choice = (name: string) => screen.getByRole('radio', { name });
const pick = (name: string) => fireEvent.press(choice(name));
const send = () => fireEvent.press(screen.getByTestId('report-send'));

describe('ReportProvider', () => {
  it('draws only its children in a build without a report address', async () => {
    delete process.env.EXPO_PUBLIC_REPORT_URL;
    await renderKit(
      <ReportProvider>
        <ErrorState referenceId="op-1" onRetry={() => {}} />
      </ReportProvider>,
    );
    expect(screen.queryByTestId('report-button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Report this problem' })).toBeNull();
  });

  it('sends the words, the picture and the route pattern, then says thank you', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    expect(screen.getByTestId('report-picture').props.source.uri).toBe(
      'data:image/jpeg;base64,QUJD',
    );
    write('The total is wrong');
    send();
    await screen.findByText('Report sent');
    expect(bodies()[0]).toMatchObject({
      comment: 'The total is wrong',
      screen: '/gym/[gymId]/member',
      screenshot: 'QUJD',
      device: { build: '41-e79987f5', scheme: 'dark' },
    });
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('report-button')).toBeOnTheScreen();
  });

  it('takes the picture with its own button off the screen', async () => {
    jest.mocked(captureScreenshot).mockImplementation(async () => {
      expect(screen.queryByTestId('report-button')).toBeNull();
      return null;
    });
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    expect(captureScreenshot).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('report-picture')).toBeNull();
  });

  it('leaves the picture out once the tester removes it', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    fireEvent.press(screen.getByRole('button', { name: 'Remove the screenshot' }));
    write('Private');
    send();
    await screen.findByText('Report sent');
    expect(bodies()[0].screenshot).toBeNull();
  });

  it('will not send without words', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    write('   ');
    send();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('sends what the tester expected, the kind of problem and how often it happens', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    write('I added oats and the total stayed the same');
    fireEvent.changeText(screen.getByTestId('report-expected'), 'The total goes up');
    pick('Wrong information');
    pick('Doesn’t work');
    pick('Every time');
    expect(choice('Doesn’t work')).toBeChecked();
    expect(choice('Wrong information')).not.toBeChecked();
    send();
    await screen.findByText('Report sent');
    expect(bodies()[0].comment).toBe(
      'I added oats and the total stayed the same\n\nExpected: The total goes up\nKind: Doesn’t work\nHow often: Every time',
    );
  });

  it('leaves the room above the keyboard to the fields', async () => {
    const listeners: Record<string, (event: unknown) => void> = {};
    const listen = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      name: string,
      heard: (event: unknown) => void,
    ) => {
      listeners[name] = heard;
      return { remove: () => {} };
    }) as unknown as typeof Keyboard.addListener);
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    const showing = Object.keys(listeners).find((name) => /Show$/.test(name))!;
    act(() => listeners[showing]!({ endCoordinates: { height: 300 } }));
    expect(screen.queryByText(/Scroll down to check/)).toBeNull();
    expect(screen.getByTestId('report-send')).toBeOnTheScreen();
    act(() => listeners[showing.replace('Show', 'Hide')]!({}));
    expect(screen.getByText(/Scroll down to check/)).toBeOnTheScreen();
    listen.mockRestore();
  });

  it('names its button in the new language as soon as it changes', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    try {
      act(() => setCurrentLocale('hi'));
      expect(screen.getByTestId('report-button').props.accessibilityLabel).toBe('समस्या बताएँ');
    } finally {
      act(() => setCurrentLocale('en'));
    }
  });

  it('takes a choice back when it is pressed again', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    write('It froze');
    pick('Sometimes');
    pick('Sometimes');
    expect(choice('Sometimes')).not.toBeChecked();
    send();
    await screen.findByText('Report sent');
    expect(bodies()[0].comment).toBe('It froze');
  });

  it('needs words even when a choice is made', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    pick('Every time');
    send();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('says which screens were open before, by their pattern only', async () => {
    mockSegments = ['(member)', '(tabs)', 'today'];
    let redraw = () => {};
    const App = () => {
      const [, setMoves] = useState(0);
      redraw = () => setMoves((moves) => moves + 1);
      return (
        <ReportProvider>
          <Text>Home</Text>
        </ReportProvider>
      );
    };
    await renderKit(<App />);
    for (const segments of [
      ['(member)', 'gym', '[gymId]'],
      ['(member)', 'settings'],
    ]) {
      mockSegments = segments;
      act(() => redraw());
    }
    await openReport();
    write('The gym page was empty');
    send();
    await screen.findByText('Report sent');
    expect(bodies()[0]).toMatchObject({
      screen: '/settings',
      comment: 'The gym page was empty\n\nScreens before: /today > /gym/[gymId]',
    });
  });

  it('keeps the words after a failure and retries under the same id', async () => {
    answers.push({ ok: false });
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    write('It froze');
    pick('Just once');
    send();
    await screen.findByText(/That didn’t send/);
    expect(screen.getByTestId('report-comment').props.value).toBe('It froze');
    expect(choice('Just once')).toBeChecked();
    send();
    await screen.findByText('Report sent');
    const [first, second] = bodies();
    expect(second.id).toBe(first.id);
    expect(second.comment).toBe(first.comment);
  });

  it('cannot be closed while it is being sent, so a failure is always seen', async () => {
    let fail = (_reason: Error) => {};
    fetcher.mockImplementationOnce(
      () =>
        new Promise((_done, reject) => {
          fail = reject;
        }),
    );
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    write('Slow network');
    send();
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('report-comment')).toBeOnTheScreen();
    expect(choice('Every time')).toBeDisabled();
    await act(async () => fail(new Error('offline')));
    await screen.findByText(/That didn’t send/);
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('report-comment')).toBeNull();
  });

  it('says where a report goes and who reads it, with and without a screenshot', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    await openReport();
    expect(screen.getByText(/Scroll down to check the screenshot/)).toBeOnTheScreen();
    const notice = /the last few screens.*Google Sheets.*90 days.*AI assistant/;
    expect(screen.getByText(notice)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Remove the screenshot' }));
    expect(screen.getByText(notice)).toBeOnTheScreen();
    expect(screen.getByText(/Scroll down to see what is sent/)).toBeOnTheScreen();
  });

  it('offers the report on an error state, with its support reference', async () => {
    await renderKit(
      <ReportProvider>
        <ErrorState referenceId="op-1" onRetry={() => {}} />
      </ReportProvider>,
    );
    await openReport('Report this problem');
    write('Would not load');
    send();
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(bodies()[0].reference).toBe(supportReference('op-1'));
  });

  it('catches a screen that fails to draw, tells the monitor, and can report it or try again', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const Screen = () => {
      if (broken) throw new Error('bad row for asha@example.com');
      return <Text>Recovered</Text>;
    };
    await renderKit(
      <ReportProvider>
        <Screen />
      </ReportProvider>,
    );
    expect(screen.getByText('This screen stopped working')).toBeOnTheScreen();
    expect(captureError).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('report-button')).toBeNull();
    await openReport('Report this problem');
    // The crash itself says what kind of problem it is and that it was not expected.
    expect(screen.queryByTestId('report-expected')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Looks wrong' })).toBeNull();
    expect(choice('Every time')).toBeOnTheScreen();
    write('Crashed');
    send();
    await screen.findByText('Report sent');
    expect(bodies()[0].failure).toContain('Error: bad row for [email]');
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    broken = false;
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Recovered')).toBeOnTheScreen();
    quiet.mockRestore();
  });

  it('moves up and down with a drag, never off the screen, and stays a tap for a small wobble', async () => {
    await renderKit(
      <ReportProvider>
        <Text>Home</Text>
      </ReportProvider>,
    );
    const handle = () => screen.getByTestId('report-handle');
    const top = () => Number(flat(handle().props.style).top);
    const touch = (pageY: number) => ({ nativeEvent: { pageY } });
    const start = top();
    expect(handle().props.onStartShouldSetResponderCapture(touch(500))).toBe(false);
    expect(handle().props.onMoveShouldSetResponderCapture(touch(503))).toBe(false);
    expect(handle().props.onMoveShouldSetResponderCapture(touch(480))).toBe(true);
    act(() => handle().props.onResponderMove(touch(400)));
    expect(top()).toBe(start - 100);
    act(() => handle().props.onResponderMove(touch(-5000)));
    expect(top()).toBeGreaterThanOrEqual(0);
    act(() => handle().props.onResponderMove(touch(9000)));
    expect(top()).toBeLessThan(914);
  });
});
