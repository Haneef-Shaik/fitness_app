import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { GYM_IMPORT_BYTES_MAX } from '@fitlog/domain';
import { GYM_ID, resetScreenState, show } from './harness';
import { t, tf } from '@/lib/i18n';
import { commitImport, previewImport } from '@/data/gym-register-api';
import { nativePicker } from '../../import/native-picker';
import {
  HEADER,
  PNG_BYTES,
  XLS_BYTES,
  buildXlsx,
  randomBytes,
  sheetXml,
  utf16,
  utf8,
} from '../../import/__tests__/fixtures';
import { ImportScreen } from '../ImportScreen';

jest.mock('@/data/gym-register-api', () => ({
  previewImport: jest.fn(),
  commitImport: jest.fn(),
}));
jest.mock('../../import/native-picker', () => ({
  nativePicker: { pick: jest.fn(), open: jest.fn(), isTemporary: jest.fn() },
}));

const BATCH = '99999999-9999-4999-8999-999999999999';
const row = (
  n: number,
  status: 'valid' | 'error' | 'duplicate' | 'update',
  errors: string[] = [],
  name = `Name ${n}`,
) => ({ row: n, status, errors, warnings: [], normalized: { name }, duplicate: null });

const PREVIEW = {
  batchId: BATCH,
  status: 'previewed' as const,
  mode: 'create' as const,
  previewHash: 'hash-1',
  summary: { rows: 3, valid: 2, errors: 1, duplicates: 0, updates: 0 },
  rows: [
    row(2, 'valid', [], 'Asha Rao'),
    row(3, 'error', ['NAME_REQUIRED']),
    row(4, 'valid', [], 'Meena Iyer'),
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

interface Picked {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly size?: number;
  readonly fails?: boolean;
}

/** Makes the system picker return this file; returns the handle so a test can see what was read and deleted. */
function choose(picked: Picked | null) {
  const handle = {
    exists: true,
    size: picked?.bytes.length ?? 0,
    bytes: jest.fn(async () => {
      if (picked?.fails) throw new Error('gone');
      return picked?.bytes ?? new Uint8Array();
    }),
    delete: jest.fn(),
  };
  jest.mocked(nativePicker.pick).mockResolvedValue(
    picked
      ? {
          uri: `file:///cache/${picked.name}`,
          name: picked.name,
          size: picked.size ?? picked.bytes.length,
        }
      : null,
  );
  jest.mocked(nativePicker.open).mockReturnValue(handle);
  jest.mocked(nativePicker.isTemporary).mockReturnValue(true);
  return handle;
}

const MEMBERS = [
  HEADER,
  'E1,Asha Rao,9876500001,,adult,2026-01-01,,,,,',
  'E2,,9876500002,,adult,2026-01-01,,,,,',
  'E3,Meena Iyer,9876500003,,adult,2026-01-01,,,,,',
].join('\r\n');

async function pickFile(locale: 'en' | 'hi' = 'en', scheme: 'dark' | 'light' = 'dark') {
  await show(<ImportScreen />, { locale, scheme });
  fireEvent.press(screen.getByText(t('ownImportPick', locale)));
}

describe('O-06 import takes a picked file (G17.app)', () => {
  test('choosing a file is the main action; pasting is a small secondary link', async () => {
    await show(<ImportScreen />);
    expect(screen.getByText(t('ownImportPick'))).toBeOnTheScreen();
    expect(screen.queryByLabelText(t('ownImportPaste'))).toBeNull();
    fireEvent.press(screen.getByText(t('ownImportPasteInstead')));
    expect(screen.getByLabelText(t('ownImportPaste'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('ownImportPickInstead')));
    expect(screen.queryByLabelText(t('ownImportPaste'))).toBeNull();
  });

  test('a picked CSV is read on the phone and its rows are previewed, with nothing saved', async () => {
    const handle = choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    await waitFor(() => expect(previewImport).toHaveBeenCalledTimes(1));
    const [gym, input] = jest.mocked(previewImport).mock.calls[0]!;
    expect(gym).toBe(GYM_ID);
    expect(input.rows.map((r) => r.row)).toEqual([2, 3, 4]);
    expect(input.rows[0]).toMatchObject({ name: 'Asha Rao', phone: '9876500001' });
    expect(input.fileName).toBe('members.csv');
    expect(commitImport).not.toHaveBeenCalled();
    expect(handle.delete).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(tf('ownImportSelected', { count: 2 }))).toBeOnTheScreen();
  });

  test('a picked .xlsx keeps its own row numbers, and a UTF-16 file reads the same way', async () => {
    const xlsx = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }, { i: 'phone' }] },
          { r: 5, cells: [{ i: 'Asha Rao' }, { i: '9876500001' }] },
        ]),
      ],
    });
    choose({ name: 'members.xlsx', bytes: xlsx });
    await pickFile();
    await waitFor(() => expect(previewImport).toHaveBeenCalledTimes(1));
    expect(jest.mocked(previewImport).mock.calls[0]![1].rows).toEqual([
      { row: 5, name: 'Asha Rao', phone: '9876500001' },
    ]);
    jest.mocked(previewImport).mockClear();
    fireEvent.press(await screen.findByText(t('cancel')));
    choose({ name: 'unicode.txt', bytes: utf16(MEMBERS, 'le', true) });
    fireEvent.press(screen.getByText(t('ownImportPick')));
    await waitFor(() => expect(previewImport).toHaveBeenCalledTimes(1));
    expect(jest.mocked(previewImport).mock.calls[0]![1].rows).toHaveLength(3);
  });

  test('the chosen mode applies to the picked file', async () => {
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await show(<ImportScreen />);
    fireEvent.press(screen.getByText(t('ownImportModeUpdate')));
    fireEvent.press(screen.getByText(t('ownImportPick')));
    await waitFor(() => expect(previewImport).toHaveBeenCalled());
    expect(jest.mocked(previewImport).mock.calls[0]![1].mode).toBe('create_update');
  });

  test('only the selected rows are saved from a picked file', async () => {
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    expect(jest.mocked(commitImport).mock.calls[0]![1]).toMatchObject({ selectedRows: [2, 4] });
  });

  test('backing out of the picker is not an error and changes nothing', async () => {
    choose(null);
    await pickFile();
    await waitFor(() => expect(nativePicker.pick).toHaveBeenCalled());
    expect(previewImport).not.toHaveBeenCalled();
    expect(screen.getByText(t('ownImportPick'))).toBeOnTheScreen();
    for (const key of ['ownFileMissing', 'ownCsvEmpty', 'ownFileUnreadable'] as const) {
      expect(screen.queryByText(t(key))).toBeNull();
    }
  });

  test('a phone that the spreadsheet rounded is shown on its row and cannot be saved', async () => {
    const xlsx = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }, { i: 'phone' }] },
          { r: 2, cells: [{ i: 'Asha Rao' }, { n: '9.87654E+09' }] },
          { r: 3, cells: [{ i: 'Ravi Kumar' }, { n: '9876500002' }] },
        ]),
      ],
    });
    choose({ name: 'numbers.xlsx', bytes: xlsx });
    jest.mocked(previewImport).mockResolvedValue({
      ...PREVIEW,
      summary: { rows: 2, valid: 2, errors: 0, duplicates: 0, updates: 0 },
      rows: [row(2, 'valid', [], 'Asha Rao'), row(3, 'valid', [], 'Ravi Kumar')],
    });
    await pickFile();
    expect(await screen.findByText(t('ownRowErr_PHONE_STORED_AS_NUMBER'))).toBeOnTheScreen();
    expect(
      screen.getByText(tf('ownImportSummary', { rows: 2, valid: 1, errors: 1, duplicates: 0 })),
    ).toBeOnTheScreen();
    // The rounded phone went to the server blank, never as a wrong number.
    expect(jest.mocked(previewImport).mock.calls[0]![1].rows[0]?.phone).toBe('');
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 1 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalled());
    expect(jest.mocked(commitImport).mock.calls[0]![1]).toMatchObject({ selectedRows: [3] });
  });

  describe('files it refuses, in words, without contacting the server', () => {
    const cases: readonly [string, Picked, Parameters<typeof t>[0]][] = [
      ['an empty file', { name: 'empty.csv', bytes: new Uint8Array() }, 'ownCsvEmpty'],
      [
        'random binary named .csv',
        { name: 'photo.csv', bytes: randomBytes(3000) },
        'ownFileBinary',
      ],
      ['a PNG named .csv', { name: 'pic.csv', bytes: PNG_BYTES }, 'ownFileUnsupported'],
      ['an old .xls', { name: 'old.xls', bytes: XLS_BYTES }, 'ownFileUnsupported'],
      [
        'a file with no header',
        { name: 'plain.csv', bytes: utf8('Asha Rao,9876500001') },
        'ownCsvNoName',
      ],
      ['a quote that never closes', { name: 'q.csv', bytes: utf8('name\n"Asha') }, 'ownCsvQuote'],
      [
        'a file over 10 MB (by the picker’s size)',
        { name: 'big.csv', bytes: utf8('name'), size: GYM_IMPORT_BYTES_MAX + 1 },
        'ownCsvTooLarge',
      ],
      [
        'a file that vanished after it was chosen',
        { name: 'gone.csv', bytes: utf8('name'), fails: true },
        'ownFileMissing',
      ],
    ];

    test.each(cases)('%s', async (_label, picked, key) => {
      choose(picked);
      await pickFile();
      expect(await screen.findByText(t(key))).toBeOnTheScreen();
      expect(previewImport).not.toHaveBeenCalled();
    });

    test.each([
      ['en', 'dark'],
      ['en', 'light'],
      ['hi', 'dark'],
      ['hi', 'light'],
    ] as const)('an empty file in %s and the %s theme', async (locale, scheme) => {
      choose({ name: 'empty.csv', bytes: new Uint8Array() });
      await pickFile(locale, scheme);
      expect(await screen.findByText(t('ownCsvEmpty', locale))).toBeOnTheScreen();
    });
  });

  test('a server refusal of a picked file shows words, and the owner can choose another file', async () => {
    jest.mocked(previewImport).mockRejectedValue(new Error('boom: 9876500001'));
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    expect(await screen.findByText(t('ownErrGeneral'))).toBeOnTheScreen();
    expect(screen.queryByText(/boom/)).toBeNull();
    expect(screen.getByText(t('ownImportPick'))).toBeOnTheScreen();
  });
});
