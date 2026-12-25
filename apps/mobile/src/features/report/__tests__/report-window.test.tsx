import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform, Text } from 'react-native';
import { ErrorState } from '@/states/ErrorState';
import { Dialog, Sheet } from '@/ui';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { captureScreenshot } from '../capture';
import { ReportProvider } from '../ReportProvider';

// A sheet or a dialog is a window of its own above the screen: the screen's report button is under it, and a picture of the
// screen does not show it.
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
jest.mock('expo-router', () => ({ useSegments: () => ['(member)', 'food'] }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'report-1' }));
jest.mock('../capture', () => ({ captureScreenshot: jest.fn() }));

const platform = (os: typeof Platform.OS) => jest.replaceProperty(Platform, 'OS', os);

beforeEach(() => {
  process.env.EXPO_PUBLIC_REPORT_URL = 'https://script.google.com/macros/s/test/exec';
  jest.mocked(captureScreenshot).mockReset().mockResolvedValue('QUJD');
  platform('android');
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_REPORT_URL;
  jest.restoreAllMocks();
});

const filters = (visible = true) => (
  <ReportProvider>
    <Text>Library</Text>
    <Sheet visible={visible} title="Filters" closeLabel="Close" onDismiss={() => {}}>
      <ErrorState referenceId="op-1" onRetry={() => {}} />
    </Sheet>
  </ReportProvider>
);
/** Beside a view marked modal for VoiceOver, so the queries leave it out unless told; TalkBack has no such rule. */
const windowButton = () =>
  screen.queryByTestId('report-window-button', { includeHiddenElements: true });
const pictured = () => jest.mocked(captureScreenshot).mock.calls.map(([window]) => window);

describe('the report button over an open window', () => {
  it('is on an open sheet, and the picture is of that sheet without the button', async () => {
    jest.mocked(captureScreenshot).mockImplementation(async () => {
      expect(windowButton()).toBeNull();
      return 'QUJD';
    });
    await renderKit(filters());
    fireEvent.press(windowButton()!);
    await screen.findByTestId('report-comment');
    expect(pictured()).toEqual([expect.objectContaining({ current: expect.anything() })]);
    expect(screen.getByText('Filters')).toBeOnTheScreen();
  });

  it('is on a dialog', async () => {
    await renderKit(
      <ReportProvider>
        <Dialog
          visible
          title="Discard?"
          message="Your changes are lost."
          confirmLabel="Keep"
          cancelLabel="Discard"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </ReportProvider>,
    );
    fireEvent.press(windowButton()!);
    await screen.findByTestId('report-comment');
    expect(pictured()[0]).toBeTruthy();
  });

  it('pictures the window on top when one opened over another', async () => {
    let ask = () => {};
    const Page = () => {
      const [asking, setAsking] = useState(false);
      ask = () => setAsking(true);
      return (
        <ReportProvider>
          <Sheet visible title="Meal" closeLabel="Close" onDismiss={() => {}}>
            <Text>Oats</Text>
          </Sheet>
          <Dialog
            visible={asking}
            title="Delete?"
            message="It cannot be undone."
            confirmLabel="Keep"
            cancelLabel="Delete"
            onConfirm={() => {}}
            onCancel={() => {}}
          />
        </ReportProvider>
      );
    };
    await renderKit(<Page />);
    fireEvent.press(windowButton()!);
    await screen.findByTestId('report-comment');
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    act(() => ask());
    const buttons = screen.getAllByTestId('report-window-button', { includeHiddenElements: true });
    fireEvent.press(buttons.at(-1)!);
    await screen.findByTestId('report-comment');
    const [sheet, dialog] = pictured();
    expect(dialog).toBeTruthy();
    expect(dialog).not.toBe(sheet);
  });

  it('is not on the report itself', async () => {
    await renderKit(filters(false));
    fireEvent.press(screen.getByTestId('report-button'));
    await screen.findByTestId('report-comment');
    expect(windowButton()).toBeNull();
  });

  it('pictures the window an error was reported from, and the screen again once it closes', async () => {
    let close = () => {};
    const Page = () => {
      const [visible, setVisible] = useState(true);
      close = () => setVisible(false);
      return filters(visible);
    };
    await renderKit(<Page />);
    fireEvent.press(screen.getByRole('button', { name: 'Report this problem' }));
    await screen.findByTestId('report-comment');
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    act(() => close());
    fireEvent.press(screen.getByTestId('report-button'));
    await screen.findByTestId('report-comment');
    expect(pictured()).toEqual([expect.anything(), undefined]);
  });

  it('is not there in a build without a report address', async () => {
    delete process.env.EXPO_PUBLIC_REPORT_URL;
    await renderKit(filters());
    expect(windowButton()).toBeNull();
  });

  it('is not there on iOS, which cannot open the report over another window', async () => {
    platform('ios');
    await renderKit(filters());
    expect(windowButton()).toBeNull();
  });
});
