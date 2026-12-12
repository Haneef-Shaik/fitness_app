import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distinctKey, sentenceCase, tidy } from './normalise.mjs';

test('tidy strips control characters and collapses white space', () => {
  assert.equal(tidy('  Toor\tDal \u0000 500 g\n'), 'Toor Dal 500 g');
  assert.equal(tidy(undefined), '');
});

test('sentenceCase lowers an all-caps name and leaves a mixed-case one alone', () => {
  assert.equal(sentenceCase('FLOUR, RICE, WHITE'), 'Flour, rice, white');
  assert.equal(sentenceCase('Bread, chappatti or roti'), 'Bread, chappatti or roti');
  assert.equal(sentenceCase('MTR'), 'Mtr');
  assert.equal(sentenceCase('AB'), 'AB');
});

test('distinctKey: the same food by case and punctuation is one key; a different brand is another; Devanagari survives', () => {
  assert.equal(distinctKey('Toor Dal', 'Tata'), distinctKey('toor  dal!', 'TATA'));
  assert.notEqual(distinctKey('Toor Dal', 'Tata'), distinctKey('Toor Dal', 'Aashirvaad'));
  assert.equal(distinctKey('दाल', ''), 'दाल');
});
