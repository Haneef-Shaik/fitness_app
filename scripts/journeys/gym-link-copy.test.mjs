import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  GYM_LINK_COPY,
  GYM_LINK_WORDS,
  escapeForMaestro,
  gymLinkWords,
} from './gym-link-copy.mjs';

const SOURCE = readFileSync(
  join(import.meta.dirname, '../../apps/mobile/src/lib/i18n/gym-join-copy.ts'),
  'utf8',
);

/** The `key: 'text'` pairs of one exported object of the app's copy file (both languages use single quotes on one or two lines). */
function copyOf(name) {
  const start = SOURCE.indexOf(`export const ${name} = {`);
  assert.ok(start >= 0, `${name} is not in gym-join-copy.ts`);
  const body = SOURCE.slice(start, SOURCE.indexOf('} as const;', start));
  return Object.fromEntries(
    [...body.matchAll(/^\s{2}(\w+):\s*\n?\s*'((?:[^'\\]|\\.)*)',?$/gm)].map(([, key, text]) => [
      key,
      text.replaceAll("\\'", "'"),
    ]),
  );
}

test('every word a gym-link flow selects on is the text the app shows, in English and in Hindi', () => {
  for (const [locale, name] of [['en', 'gymJoinEn'], ['hi', 'gymJoinHi']]) {
    const app = copyOf(name);
    assert.ok(Object.keys(app).length > 50, `${name} was not read`);
    for (const [key, text] of Object.entries(GYM_LINK_COPY[locale]))
      assert.equal(text, app[key], `${locale} ${key} no longer matches the app`);
  }
});

test('both languages give every flow variable, and the gym name goes only where the text has {gym}', () => {
  const needed = new Set(Object.values(GYM_LINK_WORDS).map(([key]) => key));
  for (const locale of ['en', 'hi']) {
    assert.deepEqual(new Set(Object.keys(GYM_LINK_COPY[locale])), needed);
    const words = gymLinkWords(locale, 'Iron Works');
    assert.deepEqual(Object.keys(words), Object.keys(GYM_LINK_WORDS));
    assert.match(words.T_CONFIRM, /Iron Works/);
    assert.doesNotMatch(words.T_HAVE_INVITE, /Iron Works/);
  }
  for (const [name, [key, kind]] of Object.entries(GYM_LINK_WORDS))
    for (const locale of ['en', 'hi']) {
      const text = GYM_LINK_COPY[locale][key];
      assert.equal(text.includes('{gym}'), kind === 'gym', `${locale} ${name}`);
      assert.equal(text.includes('{number}'), kind === 'number', `${locale} ${name}`);
    }
  assert.equal(gymLinkWords('en', 'x').T_CARD_MEMBER, 'Member \\#.*');
  assert.throws(() => gymLinkWords('fr', 'x'), /no gym-link words/);
});

test('a text is escaped for Maestro, which reads it as a regular expression, so a title with a question mark still matches itself', () => {
  assert.equal(escapeForMaestro('Join Iron Works?'), 'Join Iron Works\\?');
  assert.equal(escapeForMaestro('Member #12 (new)'), 'Member \\#12 \\(new\\)');
  assert.equal(new RegExp(`^${gymLinkWords('en', 'A.B').T_CONFIRM}$`).test('Join A.B'), true);
  assert.equal(new RegExp(`^${gymLinkWords('en', 'A.B').T_CONFIRM}$`).test('Join AxB'), false);
});
