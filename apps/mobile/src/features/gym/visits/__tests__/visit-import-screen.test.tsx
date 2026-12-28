import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { gymCommand } from '@/data/gym-api';
import { previewVisitImport } from '@/data/gym-visits-api';
import { nativePicker } from '../../import/native-picker';
import { VisitImportScreen } from '../VisitImportScreen';

// O-13 (G19.app): a device file is read on the phone, previewed by the server, and only then imported, once.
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
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-svg', () => {
  const Nothing = () => null;
  return {
    __esModule: true,
    default: Nothing,
    SvgXml: Nothing,
    Circle: Nothing,
    Line: Nothing,
    Path: Nothing,
  };
});
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '4')}`,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
}));
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('@/data/gym-visits-api', () => ({ previewVisitImport: jest.fn() }));
jest.mock('../../import/native-picker', () => ({
  nativePicker: { pick: jest.fn(), open: jest.fn(), isTemporary: jest.fn(() => false) },
}));
jest.mock('../../GymProvider', () => ({
  useGym: () => ({
    gym: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Iron Works',
      timezone: 'Asia/Kolkata',
    },
    plans: [],
    role: 'owner',
    can: () => true,
    refresh: jest.fn(),
  }),
}));

const GYM = '11111111-1111-4111-8111-111111111111';
const counts = (over: Record<string, number> = {}) => ({
  new: 2,
  sameDay: 1,
  duplicateEvent: 0,
  unknownMember: 1,
  invalidTime: 0,
  futureTime: 0,
  invalidRow: 0,
  ...over,
});
const FILE =
  'eventId,memberNumber,occurredAt\ne1,12,2026-12-20 18:30\ne2,13,2026-12-20 18:31\ne3,x,2026-12-20 18:32\n';
function pickFile(text: string, name = 'door.csv') {
  const bytes = new TextEncoder().encode(text);
  jest
    .mocked(nativePicker.pick)
    .mockResolvedValue({ uri: `file:///cache/${name}`, name, size: bytes.length });
  jest.mocked(nativePicker.open).mockReturnValue({
    exists: true,
    size: bytes.length,
    bytes: async () => bytes,
    delete: jest.fn(),
  });
}
async function show(scheme: 'dark' | 'light' = 'dark', fontScale = 1) {
  const view = await renderKit(<VisitImportScreen />, { scheme, fontScale });
  await act(async () => {});
  return view;
}
async function choose() {
  fireEvent.changeText(screen.getByLabelText(t('visitImportDeviceLabel')), 'door-1');
  await act(async () => {
    fireEvent.press(screen.getByText(t('visitImportPick')));
  });
}

beforeEach(() => {
  setCurrentLocale('en');
  mockUuid = 0;
  jest.mocked(gymCommand).mockReset();
  jest.mocked(previewVisitImport).mockReset();
  jest.mocked(previewVisitImport).mockResolvedValue({ rows: [], counts: counts() } as never);
  pickFile(FILE);
});

it('shows the preview of the server and what the phone set aside, and sends nothing to commit yet', async () => {
  await show();
  await choose();
  expect(previewVisitImport).toHaveBeenCalledWith(GYM, 'door-1', [
    { externalEventId: 'e1', memberNumber: 12, occurredAt: '2026-12-20T13:00:00.000Z' },
    { externalEventId: 'e2', memberNumber: 13, occurredAt: '2026-12-20T13:01:00.000Z' },
  ]);
  expect(screen.getByText(tf('visitImportNew', { count: 2 }))).toBeOnTheScreen();
  expect(screen.getByText(tf('visitImportSameDay', { count: 1 }))).toBeOnTheScreen();
  expect(screen.getByText(tf('visitImportUnknown', { count: 1 }))).toBeOnTheScreen();
  expect(screen.getByText(tf('visitImportSetAside', { count: 1 }))).toBeOnTheScreen();
  expect(gymCommand).not.toHaveBeenCalled();
});

it('confirming imports the same rows under the same device once, and says the outcome', async () => {
  jest.mocked(gymCommand).mockResolvedValue({
    created: 3,
    counted: 2,
    duplicateEvents: 0,
    unknownMembers: 0,
    invalid: 0,
  } as never);
  await show();
  await choose();
  await act(async () => {
    fireEvent.press(screen.getByText(tf('visitImportConfirm', { count: 3 })));
  });
  expect(gymCommand).toHaveBeenCalledTimes(1);
  const [gym, kind, payload, operation] = jest.mocked(gymCommand).mock.calls[0]!;
  expect([gym, kind]).toEqual([GYM, 'visit.import']);
  expect(payload).toEqual({
    deviceId: 'door-1',
    rows: [
      { externalEventId: 'e1', memberNumber: 12, occurredAt: '2026-12-20T13:00:00.000Z' },
      { externalEventId: 'e2', memberNumber: 13, occurredAt: '2026-12-20T13:01:00.000Z' },
    ],
  });
  expect(typeof operation).toBe('string');
  expect(screen.getByText(tf('visitImportDone', { created: 3, counted: 2 }))).toBeOnTheScreen();
});

it('a failed import can be tried again and replays the same operation, so the server counts it once', async () => {
  jest
    .mocked(gymCommand)
    .mockRejectedValueOnce(Object.assign(new Error('Network request failed'), { code: '' }));
  jest.mocked(gymCommand).mockResolvedValue({
    created: 2,
    counted: 2,
    duplicateEvents: 0,
    unknownMembers: 0,
    invalid: 0,
  } as never);
  await show();
  await choose();
  await act(async () => {
    fireEvent.press(screen.getByText(tf('visitImportConfirm', { count: 3 })));
  });
  expect(screen.getByText(t('visitImportFailed'))).toBeOnTheScreen();
  await act(async () => {
    fireEvent.press(screen.getByText(tf('visitImportConfirm', { count: 3 })));
  });
  const ids = jest.mocked(gymCommand).mock.calls.map((call) => call[3]);
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
});

it('a bad device name is refused before the file is read', async () => {
  await show();
  fireEvent.changeText(screen.getByLabelText(t('visitImportDeviceLabel')), 'door 1/../x');
  await act(async () => {
    fireEvent.press(screen.getByText(t('visitImportPick')));
  });
  expect(screen.getByText(t('visitImportDeviceBad'))).toBeOnTheScreen();
  expect(nativePicker.pick).not.toHaveBeenCalled();
});

it.each([
  ['a spreadsheet', 'x', 'door.xlsx', 'visitImportProblemUnsupported'],
  [
    'a file with no rows',
    'eventId,memberNumber,occurredAt\n',
    'door.csv',
    'visitImportProblemEmpty',
  ],
  [
    'a file with a missing column',
    'eventId,memberNumber\ne1,5\n',
    'door.csv',
    'visitImportProblemMissing',
  ],
  [
    'a file with a location column',
    'eventId,memberNumber,occurredAt,latitude\ne1,5,2026-12-20 10:00,1\n',
    'door.csv',
    'visitImportProblemCoordinates',
  ],
] as const)('%s is refused on the phone, with nothing sent', async (_name, text, name, key) => {
  pickFile(text, name);
  await show();
  await choose();
  expect(screen.getByText(t(key))).toBeOnTheScreen();
  expect(previewVisitImport).not.toHaveBeenCalled();
  expect(gymCommand).not.toHaveBeenCalled();
});

it('backing out of the picker changes nothing', async () => {
  jest.mocked(nativePicker.pick).mockResolvedValue(null);
  await show();
  await choose();
  expect(previewVisitImport).not.toHaveBeenCalled();
});

it('a preview that fails says so in words and keeps the screen usable', async () => {
  jest.mocked(previewVisitImport).mockRejectedValue(new Error('raw words'));
  await show();
  await choose();
  expect(screen.getByText(t('visitImportFailed'))).toBeOnTheScreen();
  expect(screen.queryByText(/raw words/)).toBeNull();
});

it('nothing from the file other than counts is shown after the preview', async () => {
  await show();
  await choose();
  expect(JSON.stringify(screen.toJSON())).not.toMatch(/e1|e2|door\.csv/);
});

describe('both themes, 200% text, Hindi', () => {
  it.each(schemes.flatMap((scheme) => [1, 2].map((scale) => [scheme, scale] as const)))(
    'draws in the %s theme at %sx text',
    async (scheme, scale) => {
      await show(scheme, scale);
      await choose();
      expect(screen.getByText(tf('visitImportNew', { count: 2 }))).toBeOnTheScreen();
    },
  );
  it('speaks Hindi', async () => {
    setCurrentLocale('hi');
    await show();
    expect(screen.getByText(t('visitImportTitle'))).toBeOnTheScreen();
    expect(t('visitImportTitle')).toMatch(/[\u0900-\u097F]/);
  });
});

it('the columns wait behind their question, and open when the file lacks one', async () => {
  pickFile('eventId,memberNumber\ne1,5\n', 'door.csv');
  await show();
  expect(screen.queryByText(t('visitImportColumnsHelp'))).toBeNull();
  await choose();
  expect(screen.getByText(t('visitImportColumnsHelp'))).toBeOnTheScreen();
});

it('the columns stay open while the owner picks the corrected file', async () => {
  pickFile('eventId,memberNumber\ne1,5\n', 'door.csv');
  await show();
  await choose();
  jest.mocked(nativePicker.pick).mockResolvedValue(null);
  await choose();
  expect(screen.queryByText(t('visitImportProblemMissing'))).toBeNull();
  expect(screen.getByText(t('visitImportColumnsHelp'))).toBeOnTheScreen();
});

it('the columns are said in a sentence, not as a bare list', async () => {
  await show();
  fireEvent.press(screen.getByRole('button', { name: t('ownImportColumnsTitle') }));
  expect(screen.getByText('Every visit needs: event_id, member_number, time')).toBeOnTheScreen();
});
