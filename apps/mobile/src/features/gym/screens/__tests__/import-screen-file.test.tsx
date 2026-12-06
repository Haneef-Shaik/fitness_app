import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { GYM_IMPORT_BYTES_MAX, GYM_IMPORT_CELL_MAX, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { GYM_ID, resetScreenState, show } from './harness';
import { t, tf } from '@/lib/i18n';
import { commitImport, previewImport } from '@/data/gym-register-api';
import { nativePicker } from '../../import/native-picker';
import {
  DATE_STYLE,
  HEADER,
  PNG_BYTES,
  XLS_BYTES,
  buildXlsx,
  randomBytes,
  sheetXml,
  textRows,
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
  jest.mocked(previewImport).mockReset();
  jest.mocked(commitImport).mockReset();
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

  describe.each(['en', 'hi'] as const)('phone numbers as people write them (%s)', (locale) => {
    const withPhone = (phone: string) =>
      [HEADER, `E1,Asha Rao,${phone},,adult,2026-01-01,,,,,`].join('\r\n');

    test('a phone with spaces and +91 is reshaped before sending, and the preview shows what will be saved', async () => {
      jest.mocked(previewImport).mockResolvedValue({
        ...PREVIEW,
        summary: { rows: 1, valid: 1, errors: 0, duplicates: 0, updates: 0 },
        rows: [
          {
            ...row(2, 'valid', [], 'Asha Rao'),
            normalized: { name: 'Asha Rao', phone: '+919876543210' },
          },
        ],
      });
      choose({ name: 'members.csv', bytes: utf8(withPhone('+91 98765 43210')) });
      await pickFile(locale);
      expect(
        await screen.findByText(tf('ownImportRowPhone', { phone: '+919876543210' }, locale)),
      ).toBeOnTheScreen();
      expect(jest.mocked(previewImport).mock.calls[0]![1].rows[0]?.phone).toBe('9876543210');
    });

    test('a phone that cannot be read is refused on its row with its reason, and cannot be saved', async () => {
      jest.mocked(previewImport).mockResolvedValue({
        ...PREVIEW,
        summary: { rows: 1, valid: 1, errors: 0, duplicates: 0, updates: 0 },
        rows: [row(2, 'valid', [], 'Asha Rao')],
      });
      choose({ name: 'members.csv', bytes: utf8(withPhone('98765')) });
      await pickFile(locale);
      expect(await screen.findByText(t('ownRowErr_PHONE_TOO_SHORT', locale))).toBeOnTheScreen();
      expect(t('ownRowErr_PHONE_TOO_SHORT', locale)).not.toBe(t('ownRowErr_PHONE_INVALID', locale));
      expect(screen.queryByText(t('selected', locale))).toBeNull();
      expect(jest.mocked(previewImport).mock.calls[0]![1].rows[0]?.phone).toBe('');
    });

    test.each([
      ['PHONE_TOO_LONG', '98765432101'],
      ['PHONE_BAD_START', '5876543210'],
      ['PHONE_NOT_DIGITS', '98765abc10'],
    ] as const)('%s is said in its own words and not as a generic error', async (code, phone) => {
      jest.mocked(previewImport).mockResolvedValue({
        ...PREVIEW,
        summary: { rows: 1, valid: 1, errors: 0, duplicates: 0, updates: 0 },
        rows: [row(2, 'valid', [], 'Asha Rao')],
      });
      choose({ name: 'members.csv', bytes: utf8(withPhone(phone)) });
      await pickFile(locale);
      const key = `ownRowErr_${code}` as const;
      expect(await screen.findByText(t(key, locale))).toBeOnTheScreen();
      expect(t(key, locale)).not.toBe(t('ownRowErrorUnknown', locale));
      expect(t(key, locale)).not.toBe(t('ownRowErr_PHONE_INVALID', locale));
      expect(screen.queryByText(t('selected', locale))).toBeNull();
    });
  });

  describe('files it refuses, in words, without contacting the server', () => {
    type CaseArgs = readonly [string, Picked, Parameters<typeof t>[0], number?];
    const cases: readonly CaseArgs[] = [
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
      [
        'a sheet that declares an entity',
        {
          name: 'bomb.xlsx',
          bytes: buildXlsx({
            sheets: [
              sheetXml(textRows([['name'], ['Asha']])).replace(
                '<worksheet',
                '<!DOCTYPE x [<!ENTITY a "b">]><worksheet',
              ),
            ],
          }),
        },
        'ownFileUnsafe',
      ],
      [
        'an .xlsx cut short',
        {
          name: 'cut.xlsx',
          bytes: buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] }).slice(0, 200),
        },
        'ownFileUnreadable',
      ],
      [
        'more than 2,000 rows',
        {
          name: 'many.csv',
          bytes: utf8(
            ['name', ...Array.from({ length: GYM_IMPORT_ROW_MAX + 1 }, (_, i) => `M${i}`)].join(
              '\n',
            ),
          ),
        },
        'ownCsvTooMany',
      ],
      [
        'two columns with one name',
        { name: 'dup.csv', bytes: utf8('name,Name\nAsha,Asha') },
        'ownCsvDuplicateColumn',
      ],
      [
        'a row with more cells than the header',
        { name: 'wide.csv', bytes: utf8('name\nAsha\nRavi,9876500002') },
        'ownCsvRagged',
        3,
      ],
      [
        'a cell over 500 characters',
        { name: 'long.csv', bytes: utf8(`name\nAsha\n${'x'.repeat(GYM_IMPORT_CELL_MAX + 1)}`) },
        'ownCsvCell',
        3,
      ],
    ];

    const words = (key: Parameters<typeof t>[0], locale: 'en' | 'hi', rowNumber?: number) =>
      rowNumber === undefined ? t(key, locale) : tf(key, { row: rowNumber }, locale);

    // Two items per table row (label, case): a longer callback would be handed a `done` callback by jest.
    const table = cases.map((c) => [c[0], c] as const);

    test.each(table)('%s', async (_label, [, picked, key, rowNumber]) => {
      choose(picked);
      await pickFile();
      expect(await screen.findByText(words(key, 'en', rowNumber))).toBeOnTheScreen();
      expect(previewImport).not.toHaveBeenCalled();
    });

    test.each(table)('%s, in Hindi', async (_label, [, picked, key, rowNumber]) => {
      choose(picked);
      await pickFile('hi');
      const hindi = words(key, 'hi', rowNumber);
      expect(hindi).not.toBe(words(key, 'en', rowNumber));
      expect(await screen.findByText(hindi)).toBeOnTheScreen();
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

  test('a ready row can be left out, and “select all ready” puts it back', async () => {
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    // Rows 2 and 4 are ready and selected; row 3 has an error and offers no choice.
    expect(screen.getAllByText(t('selected'))).toHaveLength(2);
    fireEvent.press(screen.getAllByText(t('selected'))[0]!);
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 1 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    expect(jest.mocked(commitImport).mock.calls[0]![1]).toMatchObject({ selectedRows: [4] });
  });

  test('“select all ready” after clearing selects every ready row again', async () => {
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getAllByText(t('selected'))[0]!);
    fireEvent.press(screen.getAllByText(t('selected'))[0]!);
    fireEvent.press(screen.getByText(t('ownImportSelectReady')));
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    expect(jest.mocked(commitImport).mock.calls[0]![1]).toMatchObject({ selectedRows: [2, 4] });
  });

  test('the owner’s confirmation does not carry over to the next file', async () => {
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(t('cancel')));
    fireEvent.press(await screen.findByText(t('ownImportPick')));
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    // Saving without confirming again does nothing.
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    expect(commitImport).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
  });

  test('a retry of the same save replays one operation; a different selection is a new one', async () => {
    jest.mocked(commitImport).mockRejectedValue(new Error('Network request failed'));
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    await screen.findByText(t('ownErrOffline'));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(2));
    const [first, second] = jest.mocked(commitImport).mock.calls;
    expect(second![2]).toBe(first![2]);
    expect(second![1]).toEqual(first![1]);

    jest.mocked(commitImport).mockClear();
    fireEvent.press(screen.getAllByText(t('selected'))[0]!);
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 1 })));
    await waitFor(() => expect(commitImport).toHaveBeenCalledTimes(1));
    expect(jest.mocked(commitImport).mock.calls[0]![2]).not.toBe(first![2]);
  });

  test('an unexpected failure while reading is told in words, not lost', async () => {
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    jest.mocked(nativePicker.isTemporary).mockImplementation(() => {
      throw new Error('Asha Rao 9876500001');
    });
    await pickFile();
    expect(await screen.findByText(t('ownFileUnreadable'))).toBeOnTheScreen();
    expect(screen.queryByText(/Asha Rao 9876/)).toBeNull();
    expect(screen.getByText(t('ownImportPick'))).toBeOnTheScreen();
  });

  test('a server that is offline or has changed the rows is told as such, and another file can be chosen', async () => {
    jest.mocked(previewImport).mockRejectedValueOnce(new Error('Network request failed'));
    choose({ name: 'members.csv', bytes: utf8(MEMBERS) });
    await pickFile();
    expect(await screen.findByText(t('ownErrOffline'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('ownImportPick')));
    await screen.findByText(t('ownRowErr_NAME_REQUIRED'));
    jest.mocked(commitImport).mockRejectedValueOnce({ code: 'PT409', message: 'changed' });
    fireEvent.press(screen.getByText(t('ownImportNotice')));
    fireEvent.press(screen.getByText(tf('ownImportCommit', { count: 2 })));
    expect(await screen.findByText(t('ownImportStale'))).toBeOnTheScreen();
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

describe('a number in a date column is shown to the owner, never saved as a date (G17.app)', () => {
  const DATE_CODES = ['JOINED_ON_INVALID', 'STARTS_ON_INVALID', 'ENDS_ON_INVALID'] as const;
  const ISO = /^\d{4}-\d{2}-\d{2}$/;

  /** A workbook with one member whose three date cells hold `serial`, with or without a date format. */
  const withDates = (serial: string, style?: number) =>
    buildXlsx({
      sheets: [
        sheetXml([
          {
            r: 1,
            cells: [
              { i: 'name' },
              { i: 'phone' },
              { i: 'joined_on' },
              { i: 'plan_code' },
              { i: 'starts_on' },
              { i: 'ends_on' },
            ],
          },
          {
            r: 2,
            cells: [
              { i: 'Asha Rao' },
              { i: '9876500001' },
              { n: serial, style },
              { i: 'MON' },
              { n: serial, style },
              { n: serial, style },
            ],
          },
        ]),
      ],
    });

  /** Stands in for the server: a date that is not YYYY-MM-DD is refused with that column's code. */
  function serverFlagsBadDates() {
    jest.mocked(previewImport).mockImplementation(async (_gym, input) => {
      const sent = input.rows[0] as unknown as Record<string, string | undefined>;
      const errors = (
        [
          ['joined_on', 'JOINED_ON_INVALID'],
          ['starts_on', 'STARTS_ON_INVALID'],
          ['ends_on', 'ENDS_ON_INVALID'],
        ] as const
      ).flatMap(([column, code]) => (ISO.test(sent[column] ?? '') ? [] : [code]));
      const bad = errors.length > 0;
      return {
        ...PREVIEW,
        summary: {
          rows: 1,
          valid: bad ? 0 : 1,
          errors: bad ? 1 : 0,
          duplicates: 0,
          updates: 0,
        },
        rows: [row(2, bad ? 'error' : 'valid', [...errors], 'Asha Rao')],
      };
    });
  }

  test.each(['en', 'hi'] as const)(
    'a General-formatted 25000 is sent as written and the row says which date and how to write it (%s)',
    async (locale) => {
      serverFlagsBadDates();
      choose({ name: 'members.xlsx', bytes: withDates('25000') });
      await pickFile(locale);
      for (const code of DATE_CODES) {
        expect(await screen.findByText(t(`ownRowErr_${code}`, locale))).toBeOnTheScreen();
      }
      const sent = jest.mocked(previewImport).mock.calls[0]![1].rows[0];
      expect(sent).toMatchObject({ joined_on: '25000', starts_on: '25000', ends_on: '25000' });
      expect(screen.queryByText(t('selected', locale))).toBeNull();
      expect(commitImport).not.toHaveBeenCalled();
    },
  );

  test.each(['en', 'hi'] as const)(
    'the sentence names the column, says YYYY-MM-DD and says a date-formatted cell also works (%s)',
    (locale) => {
      const column = {
        JOINED_ON_INVALID: 'joined',
        STARTS_ON_INVALID: 'start',
        ENDS_ON_INVALID: 'end',
      };
      for (const code of DATE_CODES) {
        const sentence = t(`ownRowErr_${code}`, locale);
        expect(sentence).toContain('YYYY-MM-DD');
        expect(sentence).toMatch(locale === 'en' ? /formatted as a date/ : /फ़ॉर्मैट/);
        const named =
          locale === 'en'
            ? column[code]
            : { JOINED_ON_INVALID: 'जुड़ने', STARTS_ON_INVALID: 'शुरू', ENDS_ON_INVALID: 'खत्म' }[
                code
              ];
        expect(sentence.toLowerCase()).toContain(named);
      }
    },
  );

  test('a date-formatted serial is sent as a date and the row is clean', async () => {
    serverFlagsBadDates();
    choose({ name: 'members.xlsx', bytes: withDates('46027', DATE_STYLE) });
    await pickFile();
    expect(await screen.findByText(t('selected'))).toBeOnTheScreen();
    expect(jest.mocked(previewImport).mock.calls[0]![1].rows[0]).toMatchObject({
      joined_on: '2026-01-05',
      starts_on: '2026-01-05',
      ends_on: '2026-01-05',
    });
    for (const code of DATE_CODES) expect(screen.queryByText(t(`ownRowErr_${code}`))).toBeNull();
  });
});
