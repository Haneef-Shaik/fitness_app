// The server's check of an uploaded personal image (PRD 9.2 "the server validates media signature", 11.1 "metadata
// stripping as for food"; MB-6). The phone strips metadata before upload; this refuses a file that is not the image type it
// was reserved as, or that carries anything beyond the picture itself: only allow-listed JPEG segments, PNG chunks are
// accepted, and HEIF files with Exif or XMP items are refused, so no location (Exif, XMP, IPTC, comments) is ever stored.
// It walks the whole file: every JPEG segment (between scans too), every PNG chunk and every top-level HEIF box, up to an
// end that must be the end of the file. Anything cut off, overrunning its own structure or carrying bytes after its end is
// refused, never passed.
// No Deno or Node API is used, so scripts/backend/image-check.test.mjs runs it under Node.

/** How many bytes the Edge Function reads: one more than the 5 MiB cap, so a larger file reads as cut off (and finalize
 * refuses it for its size first). */
export const MAX_CHECK_BYTES = 5_242_881;

export type ImageCheck =
  | { ok: true }
  | { ok: false; reason: 'signature' | 'metadata' | 'unreadable' };

const OK: ImageCheck = { ok: true };
const METADATA: ImageCheck = { ok: false, reason: 'metadata' };
const UNREADABLE: ImageCheck = { ok: false, reason: 'unreadable' };
const SIGNATURE: ImageCheck = { ok: false, reason: 'signature' };

const ascii = (bytes: Uint8Array, at: number, length: number) => {
  let text = '';
  const end = Math.min(at + length, bytes.length);
  for (let i = at; i < end; i += 1) text += String.fromCharCode(bytes[i]!);
  return text;
};
const u16 = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
const u32 = (bytes: Uint8Array, at: number) =>
  ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!;

const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
/** Entropy-coded data after a scan header: 0xFF is followed by a stuffed 0x00, a restart marker or fill; any other marker
 * ends the scan. Returns where that marker starts, or -1 when the file ends first. */
function scanEnd(bytes: Uint8Array, from: number): number {
  for (let i = from; i + 1 < bytes.length; i += 1) {
    if (bytes[i] !== 0xff) continue;
    const next = bytes[i + 1]!;
    if (next !== 0x00 && next !== 0xff && !isRestart(next)) return i;
  }
  return -1;
}
/** Application segments and comments are allowed only in the forms an encoder writes for the picture itself: APP0 JFIF or
 * JFXX, APP2 ICC_PROFILE and APP14 Adobe. Every other one (Exif or XMP in APP1, MPF, IPTC in APP13, vendor segments, COM)
 * can carry location or other metadata and is refused. */
const JPEG_ALLOWED_APP: Record<number, readonly string[]> = {
  0xe0: ['JFIF\0', 'JFXX\0'],
  0xe2: ['ICC_PROFILE\0'],
  0xee: ['Adobe'],
};
/** Frame headers SOF0 to SOF15 (C4 is DHT, C8 is reserved, CC is DAC). */
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
/** The table and scan segments a decoder needs: DHT, DAC, SOS, DQT, DNL and DRI. */
const JPEG_TABLES = new Set([0xc4, 0xcc, 0xda, 0xdb, 0xdc, 0xdd]);
/** True for any segment that is not part of the picture: a disallowed application segment, a comment, or any other marker. */
function jpegMetadata(bytes: Uint8Array, at: number, marker: number): boolean {
  if (isFrame(marker) || JPEG_TABLES.has(marker)) return false;
  const allowed = JPEG_ALLOWED_APP[marker];
  return !allowed || !allowed.some((id) => ascii(bytes, at + 4, id.length) === id);
}

/** JPEG: SOI, then marker segments and scans up to an EOI that ends the file, with at least one frame and one scan. */
function checkJpeg(bytes: Uint8Array): ImageCheck {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return SIGNATURE;
  let at = 2;
  let frame = false;
  let scan = false;
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) return UNREADABLE;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0xd9) return at + 2 === bytes.length && frame && scan ? OK : UNREADABLE; // nothing may follow
    if (marker === 0x01 || isRestart(marker)) {
      at += 2;
      continue;
    }
    if (at + 4 > bytes.length) return UNREADABLE;
    const length = u16(bytes, at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return UNREADABLE;
    if (jpegMetadata(bytes, at, marker)) return METADATA;
    frame ||= isFrame(marker);
    at += 2 + length;
    if (marker === 0xda) {
      if (!frame) return UNREADABLE;
      scan = true;
      at = scanEnd(bytes, at);
      if (at < 0) return UNREADABLE;
    }
  }
  return UNREADABLE;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The chunks that describe the picture itself. Any other chunk (text, eXIf, private or unknown) can carry metadata and is
 * refused. */
const PNG_ALLOWED = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'cICP',
  'pHYs',
  'bKGD',
]);
/** PNG: signature, then every chunk up to an IEND that ends the file. Only PNG_ALLOWED chunks may appear. */
function checkPng(bytes: Uint8Array): ImageCheck {
  if (PNG.some((value, i) => bytes[i] !== value)) return SIGNATURE;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = u32(bytes, at);
    const end = at + 12 + length;
    if (end > bytes.length) return UNREADABLE;
    const type = ascii(bytes, at + 4, 4);
    if ((at === 8) !== (type === 'IHDR')) return UNREADABLE; // IHDR first, and only there
    if (!PNG_ALLOWED.has(type)) return METADATA;
    if (type === 'IEND') return end === bytes.length ? OK : UNREADABLE;
    at = end;
  }
  return UNREADABLE;
}

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
const HEIF_METADATA = ['Exif', 'application/rdf+xml', '<x:xmpmeta'];
/** Exif (a TIFF header after it) or an XMP packet left in the image data after its item was stripped. */
const MDAT_METADATA = ['Exif\0\0MM\0*', 'Exif\0\0II*\0', '<x:xmpmeta'];
/** A top-level box's extent: a 32-bit size, a 64-bit size (size 1) or "to the end of the file" (size 0). Null when invalid. */
function boxExtent(bytes: Uint8Array, at: number): { end: number; header: number } | null {
  if (at + 8 > bytes.length) return null;
  const size = u32(bytes, at);
  if (size === 0) return { end: bytes.length, header: 8 };
  if (size === 1) {
    if (at + 16 > bytes.length) return null;
    const high = u32(bytes, at + 8);
    const low = u32(bytes, at + 12);
    const end = at + high * 2 ** 32 + low;
    return high === 0 && low >= 16 && end <= bytes.length ? { end, header: 16 } : null;
  }
  return size >= 8 && at + size <= bytes.length ? { end: at + size, header: 8 } : null;
}
/** HEIC: an ftyp box with a HEIF brand, then top-level boxes that end exactly at the end of the file, one of them meta.
 * An Exif or XMP item (or XMP in any other box), or Exif or XMP bytes left in the image data, is metadata. */
function checkHeic(bytes: Uint8Array): ImageCheck {
  if (ascii(bytes, 4, 4) !== 'ftyp' || !HEIF_BRANDS.has(ascii(bytes, 8, 4))) return SIGNATURE;
  let at = 0;
  let meta = false;
  while (at < bytes.length) {
    const extent = boxExtent(bytes, at);
    if (!extent) return UNREADABLE;
    const type = ascii(bytes, at + 4, 4);
    const text = ascii(bytes, at + extent.header, extent.end - at - extent.header);
    const needles = type === 'mdat' ? MDAT_METADATA : HEIF_METADATA;
    if (needles.some((needle) => text.includes(needle))) return METADATA;
    if (type === 'meta') meta = true;
    at = extent.end;
  }
  return meta ? OK : UNREADABLE;
}

/** Checks a whole uploaded file against the content type it was reserved as. */
export function checkImage(file: Uint8Array, contentType: string): ImageCheck {
  if (contentType === 'image/jpeg') return checkJpeg(file);
  if (contentType === 'image/png') return checkPng(file);
  if (contentType === 'image/heic') return checkHeic(file);
  return SIGNATURE;
}
