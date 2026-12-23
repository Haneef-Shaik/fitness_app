// A meal photo as it may leave this machine (PRD 10.1: strip EXIF and location, longest edge at most 2,048 px). Everything
// that is not the picture is removed, and the result must then pass the server's own upload check.

import { readJpegOrientation } from '../../../apps/mobile/src/data/jpeg-orientation.ts';
import { AI_LIMITS } from '../../../supabase/functions/_shared/ai/models.ts';
import { imageSize, MAX_IMAGE_EDGE } from '../../../supabase/functions/_shared/ai/worker.ts';
import { checkImage } from '../../../supabase/functions/personal-image-url-v1/image-check.ts';

const KEPT_APP = { 0xe0: 'JFIF\0', 0xe2: 'ICC_PROFILE\0', 0xee: 'Adobe' };
const isRestart = (marker) => marker >= 0xd0 && marker <= 0xd7;
const bad = () => {
  throw new Error('not a complete JPEG');
};

/** Where the compressed picture data that starts at `from` ends: at the next real marker. */
function scanEnd(bytes, from) {
  for (let i = from; i + 1 < bytes.length; i += 1) {
    const next = bytes[i + 1];
    if (bytes[i] === 0xff && next !== 0x00 && next !== 0xff && !isRestart(next)) return i;
  }
  return bad();
}

/** Application segments (EXIF, XMP, IPTC, vendor data) and comments go, except the three that describe the picture. */
function isMetadata(bytes, at, marker) {
  if (marker === 0xfe) return true;
  if (marker < 0xe0 || marker > 0xef) return false;
  const kept = KEPT_APP[marker];
  return !kept || bytes.toString('latin1', at + 4, at + 4 + kept.length) !== kept;
}

/** The JPEG up to its own end, without metadata. Phones append video or depth data after the end, which goes too. */
function strip(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) bad();
  const parts = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) bad();
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) return Buffer.concat([...parts, bytes.subarray(at, at + 2)]);
    if (at + 4 > bytes.length) bad();
    const end = at + 2 + bytes.readUInt16BE(at + 2);
    if (end < at + 4 || end > bytes.length) bad();
    if (!isMetadata(bytes, at, marker)) parts.push(bytes.subarray(at, end));
    at = end;
    if (marker === 0xda) {
      at = scanEnd(bytes, end);
      parts.push(bytes.subarray(end, at));
    }
  }
  return bad();
}

export function preparePhoto(bytes) {
  // The app turns a photo upright before it drops the Exif note; this script cannot, so it asks for an upright one.
  if (readJpegOrientation(bytes) !== 1)
    throw new Error('the photo is stored rotated; convert it as step 4 of the protocol says');
  const picture = strip(Buffer.from(bytes));
  const size = imageSize(picture, 'image/jpeg');
  if (!size || !checkImage(picture, 'image/jpeg').ok) bad();
  if (size.width > MAX_IMAGE_EDGE || size.height > MAX_IMAGE_EDGE)
    throw new Error(`the photo is ${size.width} by ${size.height}; resize it to at most 2048`);
  if (Math.ceil(picture.length / 3) * 4 > AI_LIMITS.maxImageChars)
    throw new Error('the photo file is too large to send');
  return picture;
}
