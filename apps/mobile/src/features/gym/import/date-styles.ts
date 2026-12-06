import { scanXml } from './xml-scan';

/**
 * Which cell styles of an .xlsx are date formats. A number in a spreadsheet is a date only because its cell has a date
 * format; the same 25000 in a General cell is an amount or an id. The import reads a number as a date only when the
 * cell's style says so, and otherwise leaves it as written for the server to refuse, so a number is never silently
 * turned into a day the owner does not see.
 *
 * The styles part lists number formats (`numFmts`) and the cell styles (`cellXfs`); a cell's `s` attribute is its index
 * in `cellXfs`. The `xf` entries under `cellStyleXfs` are named styles, not cell styles, and are not counted.
 */

/**
 * Number formats that Excel defines without writing them into the file, and that show a date: 14 to 17 (dates), 22
 * (date and time), and 27 to 36 and 50 to 58 (the East Asian date formats). The times of day and elapsed times, 18 to 21
 * (h:mm and h:mm:ss, with and without AM/PM) and 45 to 47 (mm:ss, [h]:mm:ss, mmss.0), are not dates.
 */
const BUILT_IN_DATE_FORMATS: ReadonlySet<number> = new Set([
  ...range(14, 17),
  22,
  ...range(27, 36),
  ...range(50, 58),
]);

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const QUOTED = /"[^"]*"?/g;
const ESCAPED = /\\[\s\S]/g;
const PADDING = /[_*][\s\S]/g;
const BRACKETED = /\[[^\]]*\]?/g;
const ELAPSED = /\[(h+|m+|s+)\]/i;
const AM_PM = /am\/pm|a\/p/gi;

/**
 * Whether a custom format code shows a date: it has a day, month or year letter that is not inside quotes, square
 * brackets or an escape, and it is not an elapsed time ([h]:mm) or a time of day alone (h:mm, mm:ss).
 */
export function isDateFormatCode(code: string): boolean {
  if (ELAPSED.test(code)) return false;
  const letters = code
    .replace(QUOTED, '')
    .replace(ESCAPED, '')
    .replace(PADDING, '')
    .replace(BRACKETED, '')
    .replace(AM_PM, '')
    .toLowerCase();
  const hasDay = letters.includes('d');
  const hasYear = letters.includes('y');
  const hasMonth = letters.includes('m');
  if (!hasDay && !hasYear && !hasMonth) return false;
  const hasTime = letters.includes('h') || letters.includes('s');
  // mm after an hour or before a second is minutes, so a format with time letters and no day or year is a time.
  return hasDay || hasYear || !hasTime;
}

const WHOLE_NUMBER = /^\d+$/;

/**
 * For each cell style (its index in cellXfs), whether it is a date format. Throws XmlError when the XML is refused or
 * malformed: the caller decides what that means.
 */
export function readDateStyles(xml: string): readonly boolean[] {
  const formats = new Map<number, boolean>();
  const styles: boolean[] = [];
  const path: string[] = [];
  scanXml(xml, {
    open: (name, attrs) => {
      const [root, parent] = path;
      if (path.length === 2 && parent === 'numFmts' && name === 'numFmt') {
        const id = attrs.numFmtId;
        if (id !== undefined && WHOLE_NUMBER.test(id)) {
          // A format defined twice is a damaged file: it is not guessed at, so it is not a date.
          const date = !formats.has(Number(id)) && isDateFormatCode(attrs.formatCode ?? '');
          formats.set(Number(id), date);
        }
      } else if (
        root === 'styleSheet' &&
        path.length === 2 &&
        parent === 'cellXfs' &&
        name === 'xf'
      ) {
        const id = attrs.numFmtId;
        const known = id !== undefined && WHOLE_NUMBER.test(id) ? Number(id) : undefined;
        // The file's own definition of a format counts first; otherwise only Excel's built-in date formats do.
        styles.push(
          known !== undefined && (formats.get(known) ?? BUILT_IN_DATE_FORMATS.has(known)),
        );
      }
      path.push(name);
    },
    close: () => {
      path.pop();
    },
  });
  return styles;
}
