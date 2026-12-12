import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv, splitLine } from './csv.mjs';

test('parseCsv reads quoted fields, embedded commas, doubled quotes and line breaks', () => {
  const rows = parseCsv('"id","name"\r\n"1","Rice, white"\n"2","He said ""hi"""\n"3","a\nb"\n');
  assert.deepEqual(rows, [
    { id: '1', name: 'Rice, white' },
    { id: '2', name: 'He said "hi"' },
    { id: '3', name: 'a\nb' },
  ]);
});

test('parseCsv keeps an empty field empty (never a zero) and tolerates a missing final newline', () => {
  assert.deepEqual(parseCsv('"a","b"\n"","0"'), [{ a: '', b: '0' }]);
});

test('parseCsv refuses a row whose width differs from the header', () => {
  assert.throws(() => parseCsv('"a","b"\n"1"\n'), /row 2 has 1 fields, header has 2/);
});

test('splitLine splits the Open Food Facts tab-separated format without treating quotes as syntax', () => {
  assert.deepEqual(splitLine('a\t"b c"\t\td'), ['a', '"b c"', '', 'd']);
});
