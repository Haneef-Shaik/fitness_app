import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEnvText, readNamed } from './env-file.mjs';

test('parseEnvText reads NAME=value lines, strips quotes and export, skips comments and expands nothing', () => {
  const text = '# c\n\nA=1\nexport B="two words"\nC=\'x\'\nD=$HOME\nnot a line\nE=a=b\n';
  assert.deepEqual(parseEnvText(text), { A: '1', B: 'two words', C: 'x', D: '$HOME', E: 'a=b' });
});

test('readNamed returns only the named values, so a production value in the same file is never loaded', () => {
  const read = () => 'STAGING_REF=aaa\nPRODUCTION_REF=bbb\n';
  assert.deepEqual(readNamed('f', ['STAGING_REF'], read), { STAGING_REF: 'aaa' });
});

test('readNamed names every missing or empty name and never a value', () => {
  const read = () => 'A=secretvalue\nB=\n';
  assert.throws(
    () => readNamed('f', ['A', 'B', 'C'], read),
    (error) => {
      assert.match(error.message, /f has no value for B, C/);
      assert.doesNotMatch(error.message, /secretvalue/);
      return true;
    },
  );
});
