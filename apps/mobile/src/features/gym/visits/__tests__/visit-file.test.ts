import { visitRowsFromBytes } from '../visit-file';

// O-13: a door or fingerprint device's file, read on the phone before anything is sent (G19.api: at most 500 rows; the server
// validates every cell again). Times without a zone are the gym's own clock.
const bytes = (text: string) => new TextEncoder().encode(text);
const ZONE = 'Asia/Kolkata';
const read = (text: string, name = 'door.csv') => visitRowsFromBytes(bytes(text), name, ZONE);

test('reads the three columns by any of their usual names, in any order', () => {
  const result = read('Time,Member No,Event ID\n2026-12-20T18:30:00+05:30,12,e-1\n');
  expect(result).toMatchObject({
    ok: true,
    rows: [
      {
        file: 2,
        row: { externalEventId: 'e-1', memberNumber: 12, occurredAt: '2026-12-20T13:00:00.000Z' },
      },
    ],
  });
});

test('a time with no zone is the gym’s clock; seconds are kept', () => {
  const result = read('eventId,memberNumber,occurredAt\ne1,5,2026-12-20 18:30:15\n');
  expect(result).toMatchObject({
    ok: true,
    rows: [{ row: { occurredAt: '2026-12-20T13:00:15.000Z' } }],
  });
});

test('a Z time is read as UTC', () => {
  const result = read('eventId,memberNumber,occurredAt\ne1,5,2026-12-20T13:00:00Z\n');
  expect(result).toMatchObject({
    ok: true,
    rows: [{ row: { occurredAt: '2026-12-20T13:00:00.000Z' } }],
  });
});

test.each([
  ['a member number that is not a whole number', 'e1,5.5,2026-12-20 10:00'],
  ['a member number of zero', 'e1,0,2026-12-20 10:00'],
  ['a member number with letters', 'e1,A12,2026-12-20 10:00'],
  ['an empty event id', ',5,2026-12-20 10:00'],
  ['an event id with a space in it', 'e 1,5,2026-12-20 10:00'],
  ['an event id longer than a hundred characters', `${'x'.repeat(101)},5,2026-12-20 10:00`],
  ['a time that is not a time', 'e1,5,yesterday'],
  ['a date that does not exist', 'e1,5,2026-02-31 10:00'],
])('a row with %s is set aside with its row number, and not sent', (_name, row) => {
  const result = read(`eventId,memberNumber,occurredAt\n${row}\ne2,6,2026-12-20 11:00\n`);
  expect(result).toMatchObject({
    ok: true,
    issues: [{ file: 2 }],
    rows: [{ file: 3, row: { externalEventId: 'e2' } }],
  });
});

test('a coordinate column is refused outright; the file never leaves the phone', () => {
  expect(read('eventId,memberNumber,occurredAt,latitude\ne1,5,2026-12-20 10:00,12.9\n')).toEqual({
    ok: false,
    problem: 'coordinates',
  });
  expect(read('eventId,memberNumber,occurredAt,GPS\ne1,5,2026-12-20 10:00,x\n')).toMatchObject({
    ok: false,
    problem: 'coordinates',
  });
});

test.each([
  ['a missing column', 'eventId,memberNumber\ne1,5\n', 'missingColumns'],
  ['no rows under the header', 'eventId,memberNumber,occurredAt\n', 'empty'],
  ['an empty file', '', 'empty'],
])('%s is refused with a reason', (_name, text, problem) => {
  expect(read(text)).toMatchObject({ ok: false, problem });
});

test('more than 500 rows is refused, and exactly 500 is allowed', () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => `e${i},5,2026-12-20 10:00`).join('\n');
  expect(read(`eventId,memberNumber,occurredAt\n${rows(501)}\n`)).toMatchObject({
    ok: false,
    problem: 'tooManyRows',
  });
  expect(read(`eventId,memberNumber,occurredAt\n${rows(500)}\n`)).toMatchObject({ ok: true });
});

test('a file type the phone cannot read is said so before it is opened (a spreadsheet keeps only the day, so it is not read)', () => {
  expect(read('x', 'door.pdf')).toMatchObject({ ok: false, problem: 'unsupportedType' });
  expect(read('x', 'door.XLSX')).toMatchObject({ ok: false, problem: 'unsupportedType' });
});

test('a semicolon-separated file works', () => {
  expect(read('eventId;memberNumber;occurredAt\ne1;5;2026-12-20 10:00\n')).toMatchObject({
    ok: true,
  });
});
