import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPages, fillPage, PAGES } from './store-pages.mjs';

const ROOT = new URL('../../', import.meta.url);
const source = (page) => readFileSync(new URL(`web/store/${page}`, ROOT), 'utf8');
const json = (path) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));
const GIVEN = { contact: 'help@example.invalid', date: '2026-12-28' };

function inFolder(work) {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-pages-'));
  try {
    return work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the built pages have the contact and the date, and no blank is left', () =>
  inFolder((dir) => {
    buildPages({ ...GIVEN, out: dir });
    for (const page of PAGES) {
      const text = readFileSync(join(dir, page), 'utf8');
      assert.match(text, /help@example\.invalid/);
      assert.doesNotMatch(text, /__[A-Z_]+__/);
    }
    assert.match(readFileSync(join(dir, 'privacy/index.html'), 'utf8'), /28 December 2026/);
  }));

test('a missing or wrong value stops the build and writes nothing', () =>
  inFolder((dir) => {
    for (const wrong of [
      { contact: undefined },
      { contact: '"><script>@x.y' },
      { date: undefined },
      { date: '2026-02-30' },
    ])
      assert.throws(() => buildPages({ ...GIVEN, ...wrong, out: dir }));
    assert.deepEqual(readdirSync(dir), []);
    assert.throws(() => fillPage('__SOMETHING_NEW__', GIVEN), /blank/);
  }));

test('a folder that holds something is never written over', () =>
  inFolder((dir) => {
    writeFileSync(join(dir, 'mine.txt'), 'x');
    assert.throws(() => buildPages({ ...GIVEN, out: dir }), /not empty/);
  }));

test('no address is committed: the source keeps the blank', () => {
  for (const page of PAGES) {
    assert.match(source(page), /__CONTACT_EMAIL__/);
    assert.doesNotMatch(source(page), /[\w.+-]+@[\w-]+\.[\w.]+/);
  }
});

test('the policy says what Google Play requires it to say', () => {
  const text = source('privacy/index.html').replace(/\s+/g, ' ');
  for (const needed of [
    /<title>FitLog privacy policy<\/title>/,
    /com\.haneefshaik\.fitlog/,
    /HaneefShaik/,
    /Health Connect/,
    /How long we keep it/,
    /How we protect it/,
    /delete-account\//,
    /not a medical device and does not diagnose, treat, cure or prevent any medical condition/,
  ])
    assert.match(text, needed);
});

test('the pages promise no time for erasure while the hosted service cannot keep it (QA-12 H4)', () => {
  for (const page of ['privacy/index.html', 'delete-account/index.html'])
    assert.doesNotMatch(source(page), /within \d+ days/i);
});

test('the app and the listing use the addresses the pages are built for', () => {
  const { privacyPolicyUrl } = json('apps/mobile/src/lib/legal-links.json');
  const listing = readFileSync(new URL('docs/release/STORE-LISTING.md', ROOT), 'utf8');
  assert.ok(PAGES.includes('privacy/index.html') && PAGES.includes('delete-account/index.html'));
  assert.match(privacyPolicyUrl, /^https:\/\/.+\/privacy\/$/);
  for (const url of [privacyPolicyUrl, new URL('../delete-account/', privacyPolicyUrl).href])
    assert.ok(listing.includes(`\`${url}\``), url);
});

test('the pages say what a single delete and a backup really do', () => {
  for (const page of ['privacy/index.html', 'delete-account/index.html']) {
    const text = source(page).replace(/\s+/g, ' ');
    assert.match(text, /hidden copy stays on our servers/);
    assert.match(text, /up to 90 days/);
  }
});
