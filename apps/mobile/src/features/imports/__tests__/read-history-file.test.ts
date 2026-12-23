import { GYM_IMPORT_BYTES_MAX, parseWorkoutImport } from '@fitlog/domain';
import {
  PNG_BYTES,
  XLS_BYTES,
  buildXlsx,
  sheetXml,
  stylesXml,
  textRows,
  utf8,
} from '@/features/gym/import/__tests__/fixtures';
import { readHistoryBytes } from '../read-history-file';

const units = { weight: 'kg', distance: 'km' } as const;

describe('readHistoryBytes', () => {
  it('reads a CSV into rows that keep their place in the file', () => {
    const out = readHistoryBytes(utf8('Date,Exercise\n\n2026-11-02,"Curl, EZ"\n'), 'a.csv');
    expect(out).toEqual({
      ok: true,
      table: [
        { row: 1, cells: ['Date', 'Exercise'] },
        { row: 3, cells: ['2026-11-02', 'Curl, EZ'] },
      ],
    });
  });

  it('reads a semicolon-separated export', () => {
    const out = readHistoryBytes(utf8('Date;Workout Name\n2026-11-02;Push\n'), 'strong.csv');
    expect(out.ok && out.table[1]?.cells).toEqual(['2026-11-02', 'Push']);
  });

  it('turns a spreadsheet’s date and time cells back into the text a CSV would hold', () => {
    // Excel stores 2 Nov 2026 18:04 as day 46328 and a fraction, and a 0:29:00 duration as a fraction alone.
    const bytes = buildXlsx({
      stylesXml: stylesXml([0, 14, 21]),
      sheets: [
        sheetXml([
          ...textRows([
            ['Date', 'Exercise', 'Category', 'Reps', 'Distance', 'Distance Unit', 'Time'],
          ]),
          {
            r: 2,
            cells: [
              { n: '46328', style: 1 },
              { i: 'Run' },
              { i: 'Cardio' },
              null,
              { n: '5.8000000000000007' },
              { i: 'km' },
              { n: '2.013888888888889E-2', style: 2 },
            ],
          },
          {
            r: 3,
            cells: [{ n: '46328.752777777778', style: 1 }, { i: 'Row' }, { i: 'Back' }, { n: '8' }],
          },
        ]),
      ],
    });
    const out = readHistoryBytes(bytes, 'fitnotes.xlsx');
    expect(out.ok && out.table.slice(1).map((r) => r.cells)).toEqual([
      ['2026-11-02', 'Run', 'Cardio', '', '5.800000000000001', 'km', '0:29:00'],
      ['2026-11-02 18:04:00', 'Row', 'Back', '8'],
    ]);
    const parsed = out.ok ? parseWorkoutImport(out.table, units) : null;
    expect(parsed?.errors).toEqual([]);
    expect(parsed?.workouts[0]?.exercises[0]?.sets[0]).toMatchObject({ durationSeconds: 1740 });
  });

  it('refuses a spreadsheet cell it would have to cut short, rather than save part of a note', () => {
    const bytes = buildXlsx({
      sheets: [
        sheetXml(
          textRows([
            ['Date', 'Comment'],
            ['2026-11-02', 'x'.repeat(600)],
          ]),
        ),
      ],
    });
    expect(readHistoryBytes(bytes, 'long.xlsx')).toEqual({ ok: false, problem: 'cellTooLong' });
  });

  it.each([
    ['a picture', PNG_BYTES, 'a.csv', 'unsupportedType'],
    ['an old .xls', XLS_BYTES, 'a.xls', 'unsupportedType'],
    ['a PDF by its name', utf8('Date,Exercise'), 'a.pdf', 'unsupportedType'],
    ['nothing', new Uint8Array(), 'a.csv', 'empty'],
    ['blank lines only', utf8('\n\n'), 'a.csv', 'empty'],
    ['an open quote', utf8('Date,Exercise\n2026-11-02,"Curl'), 'a.csv', 'badQuote'],
    ['too much', new Uint8Array(GYM_IMPORT_BYTES_MAX + 1), 'a.csv', 'tooLarge'],
  ])('refuses %s', (_what, bytes, name, problem) => {
    expect(readHistoryBytes(bytes, name)).toEqual({ ok: false, problem });
  });
});
