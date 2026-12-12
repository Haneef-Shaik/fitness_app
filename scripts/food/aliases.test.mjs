import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aliasesFor } from './aliases.mjs';
import { TERMS } from './alias-terms.mjs';

test('Dal gets its English spellings, Hinglish forms and Hindi form', () => {
  const a = aliasesFor('Dal');
  assert.ok(a.en.includes('daal') && a.en.includes('dhal'));
  assert.ok(a.hinglish.includes('daal'));
  assert.deepEqual(a.hi, ['दाल']);
});

test('roti and chapati name each other in English, Hinglish and Hindi', () => {
  const a = aliasesFor('Bread, chappatti or roti');
  for (const alias of ['roti', 'chapati', 'chapatti']) assert.ok(a.en.includes(alias), alias);
  assert.ok(a.hinglish.includes('roti'));
  assert.ok(a.hi.includes('रोटी') && a.hi.includes('चपाती'));
});

test('rice, paneer and biryani have Hindi and Hinglish forms', () => {
  assert.ok(aliasesFor('Rice, white, cooked, no added fat').hi.includes('चावल'));
  assert.ok(aliasesFor('Rice, white, cooked, no added fat').hinglish.includes('chawal'));
  assert.ok(aliasesFor('Cheese, paneer').hi.includes('पनीर'));
  assert.ok(aliasesFor('Biryani with chicken').hi.includes('बिरयानी'));
  assert.ok(aliasesFor('Biryani with chicken').hinglish.includes('biriyani'));
});

test('a name with a Hinglish word swaps it into the name, so the alias keeps its context', () => {
  assert.ok(aliasesFor('Rice, white, cooked').hinglish.includes('chawal, white, cooked'));
});

test('words match whole words only: roti is not rotisserie, oats is not goats, tea is not steak', () => {
  assert.deepEqual(aliasesFor('Chicken, rotisserie').hi.includes('रोटी'), false);
  assert.equal(aliasesFor('Goats cheese').hi.includes('ओट्स'), false);
  assert.equal(aliasesFor('Steak').hi.includes('चाय'), false);
});

test('a name with no known word gets no aliases at all (nothing is invented)', () => {
  assert.deepEqual(aliasesFor('Quinoa chips, plain'), { en: [], hinglish: [], hi: [] });
});

test('an alias never repeats the name, is at most 100 characters and no list is longer than 12', () => {
  for (const name of ['Dal', 'Rice, white', 'Bread, chappatti or roti', 'Chicken biryani with rice and dal and paneer and roti']) {
    const a = aliasesFor(name);
    for (const list of Object.values(a)) {
      assert.ok(list.length <= 12);
      for (const alias of list) {
        assert.ok(alias.length <= 100);
        assert.notEqual(alias.toLowerCase(), name.toLowerCase());
      }
    }
  }
});

test('the term table has no empty cell and every Hindi form is Devanagari', () => {
  for (const [pattern, en, hinglish, hi] of TERMS) {
    assert.ok(pattern && en && hinglish && hi, pattern);
    for (const form of hi.split(',')) assert.match(form, /[ऀ-ॿ]/, `${pattern}: ${form}`);
    for (const form of [...en.split(','), ...hinglish.split(',')]) assert.doesNotMatch(form, /[ऀ-ॿ]/, `${pattern}: ${form}`);
  }
});
