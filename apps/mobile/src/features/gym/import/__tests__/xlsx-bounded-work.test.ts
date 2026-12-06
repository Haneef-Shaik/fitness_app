import * as fflate from 'fflate';
import { XLSX_LIMITS, readXlsx } from '../xlsx';
import { INFLATE_STEP } from '../zip-read';
import { buildXlsx, forgeSizes, sheetXml, textRows } from './fixtures';

/**
 * The work bound, measured in what the inflater produced rather than in wall-clock time (a fast machine inflates a
 * bomb in about 100 ms either way; it was a phone's JavaScript engine, 300 times slower, that hung). Every byte the
 * streaming inflater hands out is counted, so a reader that stopped late fails here on any machine.
 */
jest.mock('fflate', () => {
  const actual = jest.requireActual<typeof import('fflate')>('fflate');
  const counter = { emitted: 0 };
  function CountingInflate(this: unknown, ondata: (chunk: Uint8Array, final: boolean) => void) {
    return new actual.Inflate((chunk, final) => {
      counter.emitted += chunk.length;
      ondata(chunk, final);
    });
  }
  return { ...actual, Inflate: CountingInflate, __counter: counter };
});

const counter = (fflate as unknown as { __counter: { emitted: number } }).__counter;
const MB = 1024 * 1024;

const withBomb = (zeros: number) =>
  buildXlsx({
    sheets: [sheetXml(textRows([['name'], ['Asha']]))],
    extra: { 'xl/sharedStrings.xml': new Uint8Array(zeros) },
  });

beforeEach(() => {
  counter.emitted = 0;
});

describe('a part that lies about its size stops after a bounded amount of output', () => {
  test('the step the inflater is fed is small', () => {
    expect(INFLATE_STEP).toBeLessThanOrEqual(1024);
  });

  test('64 MB of zeros declared as a legal 3 MB: output stops near 3 MB, not at 64 MB', () => {
    const bomb = forgeSizes(withBomb(64 * MB), 'xl/sharedStrings.xml', 3 * MB);
    expect(3 * MB).toBeLessThan(XLSX_LIMITS.openedBytes);
    expect(readXlsx(bomb)).toEqual({ ok: false, problem: 'unsafeFile' });
    expect(counter.emitted).toBeGreaterThan(3 * MB);
    expect(counter.emitted).toBeLessThan(3 * MB + 1 * MB);
  });

  test('1 MB of zeros declared as 2,000 bytes: output stops after the first small step', () => {
    const bomb = forgeSizes(withBomb(1 * MB), 'xl/sharedStrings.xml', 2000);
    expect(readXlsx(bomb)).toEqual({ ok: false, problem: 'unsafeFile' });
    expect(counter.emitted).toBeLessThan(600 * 1024);
  });

  test('an honest file is inflated in full, once (the counter really counts)', () => {
    const honest = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });
    expect(readXlsx(honest).ok).toBe(true);
    expect(counter.emitted).toBeGreaterThan(100);
  });
});
