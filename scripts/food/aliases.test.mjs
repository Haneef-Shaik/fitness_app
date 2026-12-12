import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aliasesFor } from './aliases.mjs';
import { TERMS } from './alias-terms.mjs';

test('Dal answers to its other English spellings, its Hinglish forms and its Hindi word', () => {
  const a = aliasesFor('Dal');
  assert.ok(a.en.includes('daal') && a.en.includes('dhal'));
  assert.ok(a.hinglish.includes('daal'));
  assert.deepEqual(a.hi, ['दाल']);
});

test('roti and chapati name each other, and a word that is a later comma part is also put first', () => {
  const a = aliasesFor('Bread, chappatti or roti');
  assert.ok(
    a.en.includes('Bread, chapati') &&
      a.en.includes('chapati, Bread') &&
      a.en.includes('roti, Bread'),
  );
  assert.ok(a.hinglish.includes('rotee, Bread'));
  assert.ok(a.hi.includes('रोटी, Bread') && a.hi.includes('चपाती, Bread'));
});

test('rice, paneer and biryani have Hindi and Hinglish forms that keep the rest of the name', () => {
  assert.ok(
    aliasesFor('Rice, white, cooked, no added fat').hi.includes(
      'चावल, white, cooked, no added fat',
    ),
  );
  assert.ok(aliasesFor('Rice, white, cooked').hinglish.includes('chawal, white, cooked'));
  assert.ok(aliasesFor('Cheese, paneer').hi.includes('पनीर, Cheese'));
  assert.ok(aliasesFor('Cheese, paneer').en.includes('indian cottage cheese, Cheese'));
  assert.ok(aliasesFor('Biryani with chicken').hi.includes('बिरयानी with chicken'));
  assert.ok(aliasesFor('Biryani with chicken').hinglish.includes('biriyani with chicken'));
});

test('a word inside a longer part is swapped in place, never put first', () => {
  const a = aliasesFor('Chicken curry with rice');
  assert.ok(a.hinglish.includes('Chicken curry with chawal'));
  assert.ok(a.hi.every((alias) => !alias.startsWith('चावल')));
});

test('words match whole words only: roti is not rotisserie, oats is not goats, tea is not steak', () => {
  assert.equal(
    aliasesFor('Chicken, rotisserie').hi.some((a) => a.includes('रोटी')),
    false,
  );
  assert.equal(
    aliasesFor('Goats cheese').hi.some((a) => a.includes('ओट्स')),
    false,
  );
  assert.equal(
    aliasesFor('Steak').hi.some((a) => a.includes('चाय')),
    false,
  );
});

test('a name with no known word gets no aliases at all (nothing is invented)', () => {
  assert.deepEqual(aliasesFor('Quinoa chips, plain'), { en: [], hinglish: [], hi: [] });
});

test('an alias never repeats the name, is at most 100 characters and no list is longer than 12', () => {
  for (const name of [
    'Dal',
    'Rice, white',
    'Bread, chappatti or roti',
    'Chicken biryani with rice and dal and paneer and roti',
  ]) {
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
    for (const form of [...en.split(','), ...hinglish.split(',')])
      assert.doesNotMatch(form, /[ऀ-ॿ]/, `${pattern}: ${form}`);
  }
});
