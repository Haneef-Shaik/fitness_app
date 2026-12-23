import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { GYM_LINK_COPY, GYM_LINK_WORDS, escapeForMaestro, gymLinkWords } from './gym-link-copy.mjs';

const I18N = join(import.meta.dirname, '../../apps/mobile/src/lib/i18n');
/** The copy files the flows' words come from: [file, English object, Hindi object]. */
const SOURCES = [
  ['gym-join-copy.ts', 'gymJoinEn', 'gymJoinHi'],
  ['auth-code-copy.ts', 'authCodeEn', 'authCodeHi'],
  ['auth-copy.ts', 'authEn', 'authHi'],
];

/** The `key: 'text'` pairs of one exported object of an app copy file (both languages use single quotes on one or two lines). */
function copyOf(file, name) {
  const source = readFileSync(join(I18N, file), 'utf8');
  const start = source.indexOf(`export const ${name} = {`);
  assert.ok(start >= 0, `${name} is not in ${file}`);
  const body = source.slice(start, source.indexOf('} as const', start));
  return Object.fromEntries(
    [...body.matchAll(/^\s{2}(\w+):\s*\n?\s*'((?:[^'\\]|\\.)*)',?$/gm)].map(([, key, text]) => [
      key,
      text.replaceAll("\\'", "'"),
    ]),
  );
}

test('every word a gym-link flow selects on is the text the app shows, in English and in Hindi', () => {
  for (const [locale, index] of [
    ['en', 1],
    ['hi', 2],
  ]) {
    const app = {};
    for (const source of SOURCES) {
      const found = copyOf(source[0], source[index]);
      assert.ok(Object.keys(found).length >= 15, `${source[index]} was not read`);
      Object.assign(app, found);
    }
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
