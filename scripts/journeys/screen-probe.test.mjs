import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodePng } from './contrast.mjs';
import { png } from './png-fixture.mjs';
import { createScreenProbe, regionPixels, REGIONS } from './screen-probe.mjs';

// Real captures from the phone (QA-3.rest, build 676194c9 and 3a472a9e, 1080x2412): the DS-6 splash, the old spinner frames and a drawn Today.
const EV = new URL('../../docs/evidence/QA-3.rest/phone/', import.meta.url);
const read = (path) => readFileSync(new URL(path, EV));
const SPLASH = read(
  'f8-cold-reference/2026-12-20/014235Z-phone-CPH2381-android14/CS/cold-start-first-run-1.png',
);
const SPINNERS = [1, 2, 4].map((n) =>
  read(`e5-cold-start-reference/CS/cold-start-first-run-${n}.png`),
);
const TODAY = read('e5-cold-start-reference/CS/cold-start-first-run-7.png');
const TODAY_IMAGE = decodePng(TODAY);

test('the splash frame is as large as a drawn screen, so a size test cannot tell them apart (the QA-3.rest finding)', () => {
  assert.ok(SPLASH.length >= 100_000, `the splash is ${SPLASH.length} bytes`);
});

test('a drawn Today matches a reference of itself', () => {
  const probe = createScreenProbe(TODAY);
  assert.deepEqual(probe(TODAY), { matches: true, problems: [] });
});

test('the splash, which is as large as Today, is not Today', () => {
  const result = createScreenProbe(TODAY)(SPLASH);
  assert.equal(result.matches, false);
  assert.deepEqual(result.problems, ['header', 'tab bar']);
});

test('the old spinner frames are not Today', () => {
  for (const frame of SPINNERS) assert.equal(createScreenProbe(TODAY)(frame).matches, false);
});

test('a screen with only the header drawn is not Today: the tab bar has to be there', () => {
  const noBar = png(1080, 2412, (x, y) => {
    const pixel = TODAY_IMAGE.at(x, y);
    return y >= REGIONS['tab bar'].top * 2412 ? [254, 252, 244] : pixel;
  });
  const result = createScreenProbe(TODAY)(noBar);
  assert.equal(result.matches, false);
  assert.deepEqual(result.problems, ['tab bar']);
});

test('a screen with only the tab bar drawn is not Today: the header has to be there', () => {
  const noHeader = png(1080, 2412, (x, y) => {
    const pixel = TODAY_IMAGE.at(x, y);
    return y < REGIONS.header.bottom * 2412 && y > REGIONS.header.top * 2412
      ? [254, 252, 244]
      : pixel;
  });
  const result = createScreenProbe(TODAY)(noHeader);
  assert.equal(result.matches, false);
  assert.deepEqual(result.problems, ['header']);
});

test('a clock tick in the status bar does not stop Today from matching', () => {
  const image = TODAY_IMAGE;
  const ticked = png(1080, 2412, (x, y) => (y < 120 ? [10, 10, 10] : image.at(x, y)));
  assert.equal(createScreenProbe(TODAY)(ticked).matches, true);
});

test('a few moving pixels (a pill sliding in) are tolerated, a different screen is not', () => {
  const image = TODAY_IMAGE;
  const nearly = png(1080, 2412, (x, y) =>
    x < 20 && y > 2150 && y < 2300 ? [0, 0, 0] : image.at(x, y),
  );
  assert.equal(createScreenProbe(TODAY)(nearly).matches, true);
  const other = png(1080, 2412, (x, y) =>
    x > 540 && y > 2150 && y < 2300 ? [0, 0, 0] : image.at(x, y),
  );
  assert.equal(createScreenProbe(TODAY)(other).matches, false);
});

test('a picture the phone could not take, or one of another size, is not Today', () => {
  const probe = createScreenProbe(TODAY);
  assert.deepEqual(probe(Buffer.alloc(0)), { matches: false, problems: ['no picture'] });
  assert.deepEqual(probe(Buffer.from('not a png')), { matches: false, problems: ['no picture'] });
  const small = png(540, 1206, () => [254, 252, 244]);
  assert.deepEqual(probe(small), { matches: false, problems: ['size'] });
});

test('a reference that is itself the splash is refused: a blank reference would pass every blank frame', () => {
  assert.throws(() => createScreenProbe(SPLASH), /reference.*(header|tab bar)/);
  for (const frame of SPINNERS) assert.throws(() => createScreenProbe(frame), /reference/);
  assert.throws(() => createScreenProbe(Buffer.alloc(0)), /reference/);
});

test('regionPixels samples inside the region only and on a grid', () => {
  const image = { width: 100, height: 200, at: (x, y) => [x, y, 0] };
  const pixels = regionPixels(image, { top: 0.5, bottom: 0.6 }, 10);
  assert.ok(pixels.length > 0);
  assert.ok(pixels.every(([, y]) => y >= 100 && y < 120));
  assert.ok(pixels.length <= 10 * 2);
});

test('the tab bar of Train is told from the tab bar of Today by its selected tab, with the same probe', () => {
  const image = TODAY_IMAGE;
  // Move the selected pill from the first tab to the second: the picture of the tab bar changes where the pill was and is.
  const moved = png(1080, 2412, (x, y) => {
    if (y > 2150 && y < 2300 && x < 250) return [243, 243, 235];
    if (y > 2150 && y < 2300 && x >= 300 && x < 520) return [218, 229, 180];
    return image.at(x, y);
  });
  assert.equal(createScreenProbe(TODAY)(moved).matches, false);
  assert.equal(createScreenProbe(moved)(moved).matches, true);
  assert.equal(createScreenProbe(moved)(TODAY).matches, false);
});

test('a probe can look at chosen bands only: a screen whose header is blank can still be told by its tab bar', () => {
  const image = TODAY_IMAGE;
  const blankHeader = png(1080, 2412, (x, y) =>
    y < REGIONS.header.bottom * 2412 && y > REGIONS.header.top * 2412
      ? [254, 252, 244]
      : image.at(x, y),
  );
  assert.throws(() => createScreenProbe(blankHeader), /header/);
  const probe = createScreenProbe(blankHeader, { bands: ['tab bar'] });
  assert.equal(probe(blankHeader).matches, true);
  assert.equal(probe(SPLASH).matches, false);
  assert.deepEqual(probe(SPLASH).problems, ['tab bar']);
  assert.throws(() => createScreenProbe(TODAY, { bands: ['footer'] }), /no band called footer/);
  assert.throws(() => createScreenProbe(TODAY, { bands: [] }), /at least one band/);
});

test('a caller may name a band of its own (G19.app, the gym card button) and the default bands stay as they were', () => {
  const extraRegions = { mid: { top: 0.3, bottom: 0.5 } };
  const probe = createScreenProbe(TODAY, { bands: ['header', 'mid'], extraRegions });
  assert.deepEqual(probe(TODAY), { matches: true, problems: [] });
  assert.throws(() => createScreenProbe(TODAY, { bands: ['mid'] }), /no band called mid/);
  assert.ok(!('mid' in REGIONS));
});
