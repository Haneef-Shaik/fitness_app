/** K-07 data and privacy, the export list and one export: every job state, retries keep their identity, expiry is honest. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { AccountJob } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { DataPrivacyScreen } from '../DataPrivacyScreen';
import { ExportDetailScreen } from '../ExportDetailScreen';
import { ExportsScreen } from '../ExportsScreen';
import { expectSupportReference, memberFixture, uuid } from './settings-fixtures';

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
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${++mockUuid}` }));
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: mockPush,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
}));
const mockList = jest.fn();
const mockRequest = jest.fn();
const mockGet = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  listExports: (...args: unknown[]) => mockList(...args),
  requestExport: (...args: unknown[]) => mockRequest(...args),
  getExport: (...args: unknown[]) => mockGet(...args),
}));
const mockBundle = jest.fn();
jest.mock('../export-bundle', () => ({
  saveExportBundle: (...args: unknown[]) => mockBundle(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const NOW = new Date('2026-12-12T06:00:00.000Z');
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(NOW);
  mockMember = memberFixture();
  mockUuid = 0;
  mockParams = {};
  [mockPush, mockReplace, mockList, mockRequest, mockGet, mockBundle].forEach((m) => m.mockReset());
});
afterEach(() => jest.useRealTimers());

const flush = () => act(async () => {});
function job(over: Partial<AccountJob> = {}): AccountJob {
  return {
    jobId: uuid(1),
    kind: 'account.export',
    status: 'queued',
    requestedAt: '2026-12-12T05:00:00.000Z',
    dueBy: '2026-12-13T05:00:00.000Z',
    updatedAt: '2026-12-12T05:00:00.000Z',
    exportId: null,
    expiresAt: null,
    ...over,
  };
}

describe('DataPrivacyScreen (K-07)', () => {
  it('explains the export and the gym connection and opens exports and deletion', async () => {
    await renderKit(<DataPrivacyScreen />);
    expect(screen.getByText('Get a copy of your data')).toBeOnTheScreen();
    expect(screen.getByText(/It never sees your workouts, food or body data/)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Get a copy' }));
    expect(mockPush).toHaveBeenCalledWith('/account-exports');
    fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    expect(mockPush).toHaveBeenCalledWith('/account-delete');
    expect(screen.getByRole('link', { name: 'Read the privacy policy' })).toBeOnTheScreen();
  });
});

describe('ExportsScreen', () => {
  it('shows the empty state with a way to request', async () => {
    mockList.mockResolvedValueOnce([]);
    await renderKit(<ExportsScreen />);
    await flush();
    expect(screen.getByText('No copies yet')).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: 'Ask for a copy' }).length).toBeGreaterThan(0);
  });

  it('shows each job state in words; only a ready, unexpired export opens', async () => {
    mockList.mockResolvedValueOnce([
      job({ jobId: uuid(1), status: 'queued' }),
      job({
        jobId: uuid(2),
        status: 'succeeded',
        exportId: uuid(20),
        expiresAt: '2026-12-13T05:00:00.000Z',
      }),
      job({
        jobId: uuid(3),
        status: 'succeeded',
        exportId: uuid(30),
        expiresAt: '2026-12-11T05:00:00.000Z',
      }),
      job({ jobId: uuid(4), status: 'failed' }),
      job({ jobId: uuid(5), status: 'cancelled' }),
    ]);
    await renderKit(<ExportsScreen />);
    await flush();
    expect(screen.getByText('Preparing')).toBeOnTheScreen();
    expect(screen.getByText('Couldn’t prepare this copy')).toBeOnTheScreen();
    expect(screen.getByText('Cancelled')).toBeOnTheScreen();
    expect(screen.getByText('Expired')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Expired/ })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: /^Ready to download/ }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/account-export/[id]',
      params: { id: uuid(20) },
    });
  });

  it('requests with one operation id, keeps it for a retry, and a new id after success', async () => {
    mockList.mockResolvedValueOnce([]);
    mockRequest.mockRejectedValueOnce(new SettingsFailure('offline'));
    mockRequest.mockResolvedValueOnce(job({ jobId: uuid(9) }));
    await renderKit(<ExportsScreen />);
    await flush();
    const request = () =>
      act(async () =>
        fireEvent.press(screen.getAllByRole('button', { name: 'Ask for a copy' })[0]!),
      );
    await request();
    expect(screen.getByText(/That didn’t work/)).toBeOnTheScreen();
    expectSupportReference();
    await request();
    expect(mockRequest.mock.calls.map(([id]) => id)).toEqual(['op-1', 'op-1']);
    expect(screen.getByText(/We’re preparing your copy\. It will be ready by/)).toBeOnTheScreen();
    expect(screen.getByText('Preparing')).toBeOnTheScreen();
    mockRequest.mockResolvedValueOnce(job({ jobId: uuid(9) }));
    await request();
    // op-2 went to the failure's support reference; the request after a success gets the next fresh id.
    expect(mockRequest.mock.calls[2]![0]).toBe('op-3');
  });

  it('a failed refresh keeps the list it had and says it may be out of date', async () => {
    mockList.mockResolvedValueOnce([job()]);
    mockList.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<ExportsScreen />);
    await flush();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Refresh' })));
    expect(screen.getByText('Preparing')).toBeOnTheScreen();
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
  });
});

describe('ExportDetailScreen', () => {
  const bundle = {
    exportId: uuid(20),
    status: 'ready' as const,
    createdAt: '2026-12-12T05:30:00.000Z',
    expiresAt: '2026-12-14T05:30:00.000Z',
    manifest: {
      entities: [
        { entity: 'meals', file: 'meals.json', rows: 12, sha256: 'a' },
        { entity: 'workout_sessions', file: 'workout_sessions.json', rows: 3, sha256: 'b' },
      ],
    },
    files: ['meals.json', 'workout_sessions.json'],
  };

  it('lists the files with their row counts and saves a copy', async () => {
    mockParams = { id: uuid(20) };
    mockGet.mockResolvedValueOnce(bundle);
    mockBundle.mockResolvedValueOnce('fitlog-export-2026-12-12.zip');
    await renderKit(<ExportDetailScreen />);
    await flush();
    expect(mockGet).toHaveBeenCalledWith(uuid(20));
    expect(screen.getByText('Files: 3')).toBeOnTheScreen();
    expect(screen.getByText('Rows: 12')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Save a copy' })));
    expect(mockBundle).toHaveBeenCalledWith(uuid(20), bundle.files, '2026-12-12');
    expect(
      screen.getByText(
        'fitlog-export-2026-12-12.zip was passed to the app you chose. This phone keeps no other copy.',
      ),
    ).toBeOnTheScreen();
  });

  it('an expired export says so and offers a new request', async () => {
    mockParams = { id: uuid(20) };
    mockGet.mockResolvedValueOnce({ ...bundle, status: 'expired' });
    await renderKit(<ExportDetailScreen />);
    await flush();
    expect(screen.getByText('This copy has expired')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save a copy' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Ask for a new copy' }));
    expect(mockReplace).toHaveBeenCalledWith('/account-exports');
  });

  it('an export that expired before the screen opened (PT410) shows the expired panel', async () => {
    mockParams = { id: uuid(20) };
    mockGet.mockRejectedValueOnce(new SettingsFailure('expired'));
    await renderKit(<ExportDetailScreen />);
    await flush();
    expect(screen.getByText('This copy has expired')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save a copy' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Ask for a new copy' }));
    expect(mockReplace).toHaveBeenCalledWith('/account-exports');
  });

  it('names the files as they are in the zip, and dates the zip in the member’s zone', async () => {
    // 20:00 UTC on 12 Dec is already 13 Dec in Asia/Kolkata.
    jest.setSystemTime(new Date('2026-12-12T20:00:00.000Z'));
    mockParams = { id: uuid(20) };
    mockGet.mockResolvedValueOnce(bundle);
    mockBundle.mockResolvedValueOnce('fitlog-export-2026-12-13.zip');
    await renderKit(<ExportDetailScreen />);
    await flush();
    expect(screen.getByText('meals.json')).toBeOnTheScreen();
    expect(screen.getByText('workout_sessions.json')).toBeOnTheScreen();
    expect(screen.queryByText('workout_sessions')).toBeNull();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Save a copy' })));
    expect(mockBundle).toHaveBeenCalledWith(uuid(20), bundle.files, '2026-12-13');
  });

  it('expiry during the save turns into the expired state', async () => {
    mockParams = { id: uuid(20) };
    mockGet.mockResolvedValueOnce(bundle);
    mockBundle.mockRejectedValueOnce(new SettingsFailure('expired'));
    await renderKit(<ExportDetailScreen />);
    await flush();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Save a copy' })));
    expect(screen.getByText('This copy has expired')).toBeOnTheScreen();
  });

  it('another failure keeps the screen and offers to try again', async () => {
    mockParams = { id: uuid(20) };
    mockGet.mockResolvedValueOnce(bundle);
    mockBundle.mockRejectedValueOnce(new Error('disk full'));
    await renderKit(<ExportDetailScreen />);
    await flush();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Save a copy' })));
    expect(screen.getByText('Couldn’t save your copy. Try again.')).toBeOnTheScreen();
    expectSupportReference(/disk full/);
    expect(screen.getByRole('button', { name: 'Save a copy' })).toBeOnTheScreen();
  });

  it('an export that is not this account’s, or a bad id, is not found', async () => {
    mockParams = { id: 'not-a-uuid' };
    await renderKit(<ExportDetailScreen />);
    await flush();
    expect(mockGet).not.toHaveBeenCalled();
    expect(screen.getByTestId('export-not-found')).toBeOnTheScreen();
    mockParams = { id: uuid(21) };
    mockGet.mockRejectedValueOnce(new SettingsFailure('notFound'));
    await renderKit(<ExportDetailScreen />);
    await flush();
    expect(screen.getAllByTestId('export-not-found').length).toBeGreaterThan(0);
  });
});
