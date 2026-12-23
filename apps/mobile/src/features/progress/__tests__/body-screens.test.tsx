/** I-01 body view, I-02 log body (I-02a offline draft), I-03 weight, I-04 measurement and I-06 fields (SC-3). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { BodyEntryScreen } from '../BodyEntryScreen';
import { BodyTrendScreen } from '../BodyTrendScreen';
import { BodyFieldsScreen } from '../BodyFieldsScreen';
import { ProgressScreen } from '../ProgressScreen';
import { body, memberFixture, TODAY, type MemberFixture } from './member-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage.set(key, value);
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-00000000c0de' }));
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
const mockSaveBody = jest.fn(async (..._args: unknown[]) => {});
const mockDeleteBody = jest.fn(async (..._args: unknown[]) => {});
jest.mock('@/data/api', () => ({
  saveBody: (...args: unknown[]) => mockSaveBody(...args),
  deleteBody: (...args: unknown[]) => mockDeleteBody(...args),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockStorage.clear();
  mockParams = {};
  mockBack.mockClear();
  mockPush.mockClear();
  mockSaveBody.mockReset().mockResolvedValue(undefined);
  mockDeleteBody.mockReset().mockResolvedValue(undefined);
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

async function settle() {
  await act(async () => {
    jest.advanceTimersByTime(400);
  });
}

describe('BodyEntryScreen (I-02, I-02a)', () => {
  it('saves a weight through the body command with a new operation id kept in the draft', async () => {
    await renderKit(<BodyEntryScreen />);
    await settle();
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '78.4');
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(mockMember.store.onlineWrite).toHaveBeenCalled();
    expect(mockSaveBody).toHaveBeenCalledWith(
      expect.objectContaining({ weightKg: 78.4, localDate: TODAY, revision: 1 }),
      { baseRevision: 0, operationId: '00000000-0000-4000-8000-00000000c0de' },
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it('says which health app an imported weight came from, and keeps it an edit', async () => {
    const imported = body('2026-12-04', 70.2, {
      source: 'health_connect',
      externalId: 'hc-1',
      sourceApp: 'com.example.scale',
    });
    mockMember = memberFixture({ data: { body: [imported] } });
    mockParams = { id: imported.id };
    await renderKit(<BodyEntryScreen />);
    await settle();
    expect(screen.getByText('From Health Connect')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(mockSaveBody).toHaveBeenCalledWith(expect.objectContaining({ id: imported.id }), {
      baseRevision: 1,
      operationId: '00000000-0000-4000-8000-00000000c0de',
    });
  });

  it('shows no source for a weight typed in FitLog', async () => {
    const typed = body('2026-12-04', 70.2);
    mockMember = memberFixture({ data: { body: [typed] } });
    mockParams = { id: typed.id };
    await renderKit(<BodyEntryScreen />);
    await settle();
    expect(screen.queryByText(/^From /)).toBeNull();
  });

  it('refuses an empty entry and a weight out of range, without sending', async () => {
    await renderKit(<BodyEntryScreen />);
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(screen.getByText('Enter a measurement or a note.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '600');
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(screen.getByText('Weight must be above 0 and at most 500 kg.')).toBeOnTheScreen();
    expect(mockSaveBody).not.toHaveBeenCalled();
  });

  it('keeps an offline entry as a draft on the phone and never sends it (I-02a)', async () => {
    mockMember = memberFixture({ offline: true });
    await renderKit(<BodyEntryScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '72.4');
    await settle();
    expect(screen.getByText('Draft kept on this phone')).toBeOnTheScreen();
    expect(screen.getByText('Save record · connect first')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Save record · connect first')));
    expect(mockSaveBody).not.toHaveBeenCalled();
    expect(mockMember.store.saveDraft).toHaveBeenCalledWith(
      'body-entry',
      expect.objectContaining({ weight: '72.4' }),
    );
  });

  it('shows a changed-elsewhere refusal in plain words and keeps the draft', async () => {
    mockSaveBody.mockRejectedValue({ code: '40001', message: 'stale revision 3' });
    await renderKit(<BodyEntryScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '78');
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(
      screen.getByText(
        'This was changed on another device. Go back to see the latest, then try again.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/stale revision/)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('warns about a large change from the last weight before saving it', async () => {
    mockMember = memberFixture({ data: { body: [body('2026-12-04', 78)] } });
    await renderKit(<BodyEntryScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '92');
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(screen.getByText('That is a big change from 78 kg. Save it anyway?')).toBeOnTheScreen();
    expect(mockSaveBody).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByText('Save anyway')));
    expect(mockSaveBody).toHaveBeenCalled();
  });

  it('edits an entry at its revision and deletes it at its revision', async () => {
    const entry = body('2026-12-04', 78, { revision: 3 });
    mockMember = memberFixture({ data: { body: [entry] } });
    mockParams = { id: entry.id };
    await renderKit(<BodyEntryScreen />);
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('78');
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '77.5');
    await act(async () => fireEvent.press(screen.getByText('Save')));
    expect(mockSaveBody).toHaveBeenCalledWith(
      expect.objectContaining({ id: entry.id, weightKg: 77.5, measuredAt: entry.measuredAt }),
      expect.objectContaining({ baseRevision: 3 }),
    );
    await act(async () => fireEvent.press(screen.getByText('Delete entry')));
    await act(async () => fireEvent.press(screen.getByText('Delete')));
    expect(mockDeleteBody).toHaveBeenCalledWith(
      expect.objectContaining({ id: entry.id, revision: 3 }),
      expect.objectContaining({ operationId: expect.any(String) }),
    );
  });
});

describe('BodyTrendScreen (I-03, I-04)', () => {
  it('says nothing is logged yet for a new member, with no zero and no line', async () => {
    mockParams = { metric: 'weight' };
    await renderKit(<BodyTrendScreen />);
    expect(screen.getByText('No weight logged yet')).toBeOnTheScreen();
    expect(screen.queryByText(/\b0 kg/)).toBeNull();
    expect(screen.queryByTestId('trend-chart')).toBeNull();
  });

  it('shows start, now and change, gaps as not measured, and a read-out for a touched day', async () => {
    mockParams = { metric: 'weight' };
    mockMember = memberFixture({
      data: { body: [body('2026-12-01', 80), body('2026-12-03', 79), body(TODAY, 78)] },
    });
    await renderKit(<BodyTrendScreen />);
    fireEvent.press(screen.getByText('7 days'));
    expect(screen.getByTestId('body-change')).toHaveTextContent('−2 kg');
    expect(screen.getByLabelText('Wednesday, 2 December 2026: not measured')).toBeOnTheScreen();
    fireEvent.press(
      screen.getByLabelText(
        'Thursday, 3 December 2026: 79 kg · 7-day average 79.5 kg · 2 days measured',
      ),
    );
    expect(screen.getByTestId('trend-readout')).toHaveTextContent(
      'Thursday, 3 December 2026: 79 kg · 7-day average 79.5 kg · 2 days measured',
    );
  });

  it('shows the chart as a table on request, every day listed', async () => {
    mockParams = { metric: 'weight' };
    mockMember = memberFixture({ data: { body: [body('2026-12-04', 79), body(TODAY, 78)] } });
    await renderKit(<BodyTrendScreen />);
    fireEvent.press(screen.getByText('7 days'));
    fireEvent.press(screen.getByText('Show as table'));
    expect(screen.getAllByTestId(/^trend-row-/)).toHaveLength(7);
    expect(screen.getByTestId('trend-row-2026-12-01')).toHaveTextContent(/Not measured$/);
  });

  it('shows a waist measurement in centimetres', async () => {
    mockParams = { metric: 'waist' };
    mockMember = memberFixture({
      data: { body: [body(TODAY, null, { measurements: { waist: 84 } })] },
    });
    await renderKit(<BodyTrendScreen />);
    expect(screen.getByText('Waist')).toBeOnTheScreen();
    expect(screen.getByTestId('body-latest')).toHaveTextContent('84 cm');
  });

  it('opens an entry for editing from the list', async () => {
    const entry = body(TODAY, 78);
    mockParams = { metric: 'weight' };
    mockMember = memberFixture({ data: { body: [entry] } });
    await renderKit(<BodyTrendScreen />);
    fireEvent.press(screen.getByTestId(`entry-${entry.id}`));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/body-add', params: { id: entry.id } });
  });

  it('refuses an unknown metric in the link', async () => {
    mockParams = { metric: '../etc' };
    await renderKit(<BodyTrendScreen />);
    expect(screen.getByText('Page not found')).toBeOnTheScreen();
  });
});

describe('BodyFieldsScreen (I-06)', () => {
  it('switches a field on and keeps it on this device', async () => {
    await renderKit(<BodyFieldsScreen />);
    await act(async () => {});
    expect(screen.getByLabelText('Track Chest')).not.toBeChecked();
    await act(async () => fireEvent(screen.getByLabelText('Track Chest'), 'valueChange', true));
    expect(JSON.parse(mockStorage.get(`fitlog.body.fields.v1.${mockMember.profile.id}`)!)).toEqual([
      'weight',
      'bodyFat',
      'waist',
      'chest',
    ]);
  });
});

describe('Progress body view (I-01)', () => {
  it('shows nothing invented to a new member', async () => {
    await renderKit(<ProgressScreen />);
    fireEvent.press(screen.getByText('Body'));
    expect(screen.getAllByText('Not measured yet').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('progress-weight-latest')).toBeNull();
    expect(screen.queryByText(/\b0 kg/)).toBeNull();
  });

  it('shows the latest weight and the seven-day mean with its days', async () => {
    mockMember = memberFixture({ data: { body: [body('2026-12-03', 79), body(TODAY, 78)] } });
    await renderKit(<ProgressScreen />);
    fireEvent.press(screen.getByText('Body'));
    expect(screen.getByTestId('progress-weight-latest')).toHaveTextContent('78 kg');
    expect(screen.getByText('7-day average 78.5 kg · 2 days measured')).toBeOnTheScreen();
  });
});
