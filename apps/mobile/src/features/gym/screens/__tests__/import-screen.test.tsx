import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { GYM_ID, mockPush, mockReplace, resetScreenState, show } from './harness';
import { t, tf } from '@/lib/i18n';
import { commitImport, previewImport } from '@/data/gym-register-api';
import { ImportScreen } from '../ImportScreen';

jest.mock('@/data/gym-register-api', () => ({
  previewImport: jest.fn(),
  commitImport: jest.fn(),
}));
jest.mock('../../import/native-picker', () => ({
  nativePicker: { pick: jest.fn(), open: jest.fn(), isTemporary: jest.fn() },
}));
jest.mock('../../import/native-picker', () => ({
  nativePicker: { pick: jest.fn(), open: jest.fn(), isTemporary: jest.fn() },
}));

const BATCH = '99999999-9999-4999-8999-999999999999';
const CSV = [
  'external_member_id,name,phone,joined_on,age_status',
  'E1,Asha Rao,+919876500001,2026-01-01,adult',
  'E2,,+919876500002,2026-01-01,adult',
  'E3,Ravi Kumar,+919876500001,2026-01-01,adult',
  'E4,Meena Iyer,+919876500004,2026-01-01,adult',
].join('\n');

const row = (
  n: number,
  status: 'valid' | 'error' | 'duplicate' | 'update',
  errors: string[] = [],
  name = `Name ${n}`,
) => ({
  row: n,
  status,
  errors,
  warnings: [],
  normalized: { name },
  duplicate: null,
});
const PREVIEW = {
  batchId: BATCH,
  status: 'previewed' as const,
  mode: 'create' as const,
  previewHash: 'hash-1',
  summary: { rows: 4, valid: 2, errors: 1, duplicates: 1, updates: 0 },
  rows: [
    row(2, 'valid', [], 'Asha Rao'),
    row(3, 'error', ['NAME_REQUIRED']),
    row(4, 'duplicate', [], 'Ravi Kumar'),
    row(5, 'valid', [], 'Meena Iyer'),
  ],
};

beforeEach(() => {
  resetScreenState();
  jest.mocked(previewImport).mockResolvedValue(PREVIEW);
  jest.mocked(commitImport).mockResolvedValue({
    batchId: BATCH,
    status: 'committed',
    saved: 2,
    updated: 0,
    skipped: 0,
    errors: 0,
    rows: [],
  });
});

async function checkFile(locale: 'en' | 'hi' = 'en', scheme: 'dark' | 'light' = 'dark') {
  await show(<ImportScreen />, { locale, scheme });
  fireEvent.press(screen.getByText(t('ownImportPasteInstead', locale)));
  fireEvent.changeText(screen.getByLabelText(t('ownImportPaste', locale)), CSV);
  fireEvent.press(screen.getByText(t('ownImportCheck', locale)));
  await waitFor(() => expect(previewImport).toHaveBeenCalled());
}

describe('O-06 import: preview first, then save only what was selected (AC06)', () => {
  test('sends the parsed rows with spreadsheet row numbers and creates nothing yet', async () => {
    await checkFile();
    const [gym, input] = jest.mocked(previewImport).mock.calls[0]!;
    expect(gym).toBe(GYM_ID);
    expect(input.rows.map((r) => r.row)).toEqual([2, 3, 4, 5]);
    expect(input.mode).toBe('create');
    expect(commitImport).not.toHaveBeenCalled();
  });

  test('shows the summary, the row error in words and the duplicate warning', async () => {
    await checkFile();
    expect(
      await screen.findByText(
        tf('ownImportSummary', { rows: 4, valid: 2, errors: 1, duplicates: 1 }),
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText(t('ownRowErr_NAME_REQUIRED'))).toBeOnTheScreen();
    expect(screen.getByText(t('ownImportReviewDuplicate'))).toBeOnTheScreen();
    expect(screen.queryByText('NAME_REQUIRED')).toBeNull();
  });

  test('the commit needs the notice confirmed, then sends only the selected rows (not the error, not the duplicate)', async () => {
    await checkFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    expect(commitImport).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    const [, payload] = jest.mocked(commitImport).mock.calls[0]!;
    expect(payload).toEqual({
      batchId: BATCH,
      previewHash: 'hash-1',
      selectedRows: [2, 5],
      noticeVersion: 'development-notice:v1',
    });
  });

  test('a duplicate is saved only after it is selected on purpose, and is then sent as reviewed', async () => {
    await checkFile();
    await screen.findByText(t('ownImportReviewDuplicate'));
    const toggles = screen.getAllByText(t('selected'));
    // rows 2, 4 and 5 can be selected; the duplicate is the second.
    fireEvent.press(toggles[1]!);
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 3 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalled());
    expect(jest.mocked(commitImport).mock.calls[0]![1]).toMatchObject({
      selectedRows: [2, 4, 5],
      reviewedDuplicates: [4],
    });
  });

  test('a file the reader refuses never reaches the server', async () => {
    await show(<ImportScreen />);
    fireEvent.press(screen.getByText(t('ownImportPasteInstead')));
    fireEvent.changeText(screen.getByLabelText(t('ownImportPaste')), 'phone\n123');
    fireEvent.press(screen.getByText(t('ownImportCheck')));
    expect(await screen.findByText(t('ownCsvNoName'))).toBeOnTheScreen();
    expect(previewImport).not.toHaveBeenCalled();
  });

  test('a server refusal shows words, never the server message', async () => {
    jest
      .mocked(commitImport)
      .mockRejectedValue(
        Object.assign(new Error('The preview changed; preview the file again'), { code: 'PT409' }),
      );
    await checkFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    expect(await screen.findByText(t('ownImportStale'))).toBeOnTheScreen();
    expect(screen.queryByText(/preview changed/)).toBeNull();
  });

  test('after saving it reports the counts and opens the register', async () => {
    await checkFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    expect(
      await screen.findByText(tf('ownImportDone', { saved: 2, updated: 0, skipped: 0, errors: 0 })),
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('ownImportOpenRegister')));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/members',
      params: { gymId: GYM_ID },
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  test.each([
    ['en', 'dark'],
    ['en', 'light'],
    ['hi', 'dark'],
    ['hi', 'light'],
  ] as const)('works in %s and the %s theme', async (locale, scheme) => {
    await checkFile(locale, scheme);
    expect(await screen.findByText(t('ownRowErr_NAME_REQUIRED', locale))).toBeOnTheScreen();
    expect(
      screen.getByText(t('ownImportCommit', locale).replace('{count}', '2')),
    ).toBeOnTheScreen();
  });
});
