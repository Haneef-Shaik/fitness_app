// QA-3.cold: a probe for "this screen is drawn", from the phone's own screenshot. QA-3.rest found that the old probe (a screenshot of at
// least 100,000 bytes) fires on the DS-6 splash, which is 105 KB. This one compares two bands of the picture with a reference picture of
// the same screen taken on the same phone once the screen was steady: the header (the date, the member's name and its buttons: content
// that only the screen's own code draws) and the tab bar (the icons and the selected tab). A splash, a spinner or a "Checking your
// account" panel has neither, and the reference itself must have both, so a blank reference can never match a blank frame.
// The status bar (a clock) and the gesture handle are outside both bands.
import { decodePng } from './contrast.mjs';

/** The bands, as a fraction of the picture's height. Order is the order problems are reported in. */
export const REGIONS = {
  header: { top: 0.06, bottom: 0.24 },
  'tab bar': { top: 0.89, bottom: 0.965 },
};

/** A pixel differs when its channels sum to more than this away from the reference's (anti-aliasing and a little banding stay under it). */
const PIXEL_TOLERANCE = 24;
/** A band matches when at most this fraction of its sampled pixels differ (a pill still sliding in changes a few). */
const BAND_TOLERANCE = 0.02;
/** A reference band must hold at least this fraction of pixels that are not its commonest colour, or it shows nothing. */
const MIN_DRAWN = 0.03;
const STEP = 6;

const distance = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);

/** The pixels of a band on a grid, as `[x, y, pixel]`. */
export function regionPixels(image, { top, bottom }, step = STEP) {
  const out = [];
  const [from, to] = [Math.floor(top * image.height), Math.floor(bottom * image.height)];
  for (let y = from; y < to; y += step)
    for (let x = 0; x < image.width; x += step) out.push([x, y, image.at(x, y)]);
  return out;
}

function commonest(pixels) {
  const counts = new Map();
  let best = pixels[0][2];
  let bestCount = 0;
  for (const [, , pixel] of pixels) {
    const key = pixel.join(',');
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > bestCount) [best, bestCount] = [pixel, count];
  }
  return best;
}

function decode(bytes) {
  try {
    return decodePng(bytes);
  } catch {
    return null;
  }
}

/**
 * A probe for one screen: `probe(pngBytes)` returns `{ matches, problems }`, the names of the bands that do not look like the
 * reference's. `bands` names the bands to compare (default: all). Throws when the reference cannot be read or one of its bands is blank.
 */
export function createScreenProbe(
  referencePng,
  { bands: names = Object.keys(REGIONS), extraRegions = {} } = {},
) {
  // G19.app: a screen's own band (the gym card's Check in button) can be named by the caller; the default bands never include one.
  const regions = { ...REGIONS, ...extraRegions };
  if (names.length === 0) throw new Error('A probe needs at least one band');
  for (const name of names)
    if (!(name in regions)) throw new Error(`There is no band called ${name}`);
  const reference = decode(referencePng);
  if (!reference) throw new Error('The reference is not a readable picture');
  const bands = names.map((name) => {
    const region = regions[name];
    const pixels = regionPixels(reference, region);
    const ground = commonest(pixels);
    const drawn = pixels.filter(([, , pixel]) => distance(pixel, ground) > PIXEL_TOLERANCE).length;
    if (drawn / pixels.length < MIN_DRAWN)
      throw new Error(`The reference shows nothing in its ${name}: it is not a drawn screen`);
    return { name, pixels };
  });
  return (png) => {
    const image = decode(png);
    if (!image) return { matches: false, problems: ['no picture'] };
    if (image.width !== reference.width || image.height !== reference.height)
      return { matches: false, problems: ['size'] };
    const problems = bands
      .filter(({ pixels }) => {
        const different = pixels.filter(
          ([x, y, pixel]) => distance(image.at(x, y), pixel) > PIXEL_TOLERANCE,
        ).length;
        return different / pixels.length > BAND_TOLERANCE;
      })
      .map(({ name }) => name);
    return { matches: problems.length === 0, problems };
  };
}
