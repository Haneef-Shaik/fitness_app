// The server's check of an uploaded personal image (PRD 9.2 "the server validates media signature", 11.1 "metadata
// stripping as for food"; MB-6). The phone strips metadata before upload; this refuses a file that is not the image type it
// was reserved as, or that still embeds Exif or XMP (where GPS location lives), so no location is ever stored. It reads only
// the head of the file: everything checked sits before the image data.
// No Deno or Node API is used, so scripts/backend/image-check.test.mjs runs it under Node.

/** How many leading bytes the Edge Function reads. Metadata segments come before the image data. */
export const HEAD_BYTES = 262_144;

export type ImageCheck =
  | { ok: true }
  | { ok: false; reason: 'signature' | 'metadata' | 'unreadable' };

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, Math.min(at + length, bytes.length)));
const u16 = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
const u32 = (bytes: Uint8Array, at: number) =>
  ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!;
const has = (bytes: Uint8Array, text: string, from: number, to: number) =>
  ascii(bytes, from, to - from).includes(text);

/** JPEG: SOI, then marker segments up to the scan. An APP1 Exif or XMP segment, or an APP13 (IPTC) segment, is metadata. */
function checkJpeg(bytes: Uint8Array): ImageCheck {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    return { ok: false, reason: 'signature' };
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return { ok: false, reason: 'unreadable' };
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return { ok: true }; // start of scan, or end of image
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = u16(bytes, at + 2);
    if (length < 2) return { ok: false, reason: 'unreadable' };
    if (
      marker === 0xe1 &&
      (ascii(bytes, at + 4, 6) === 'Exif\0\0' ||
        ascii(bytes, at + 4, 28) === 'http://ns.adobe.com/xap/1.0/')
    )
      return { ok: false, reason: 'metadata' };
    if (marker === 0xed) return { ok: false, reason: 'metadata' };
    at += 2 + length;
  }
  return { ok: false, reason: 'unreadable' };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** PNG: signature, then chunks up to the image data. eXIf, or a text chunk carrying Exif or XMP, is metadata. */
function checkPng(bytes: Uint8Array): ImageCheck {
  if (PNG.some((value, i) => bytes[i] !== value)) return { ok: false, reason: 'signature' };
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = u32(bytes, at);
    const type = ascii(bytes, at + 4, 4);
    if (type === 'IDAT' || type === 'IEND') return { ok: true };
    if (type === 'eXIf') return { ok: false, reason: 'metadata' };
    if (
      (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') &&
      /exif|xmp/i.test(ascii(bytes, at + 8, Math.min(length, 80)))
    )
      return { ok: false, reason: 'metadata' };
    at += 12 + length;
  }
  return { ok: false, reason: 'unreadable' };
}

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
/** HEIC: an ftyp box with a HEIF brand; an Exif item, or an XMP (rdf+xml) item, in the meta box is metadata. */
function checkHeic(bytes: Uint8Array): ImageCheck {
  if (ascii(bytes, 4, 4) !== 'ftyp' || !HEIF_BRANDS.has(ascii(bytes, 8, 4)))
    return { ok: false, reason: 'signature' };
  let at = 0;
  while (at + 8 <= bytes.length) {
    const size = u32(bytes, at);
    const type = ascii(bytes, at + 4, 4);
    if (size < 8) return { ok: false, reason: 'unreadable' };
    if (type === 'meta') {
      if (at + size > bytes.length) return { ok: false, reason: 'unreadable' };
      return has(bytes, 'Exif', at, at + size) || has(bytes, 'application/rdf+xml', at, at + size)
        ? { ok: false, reason: 'metadata' }
        : { ok: true };
    }
    at += size;
  }
  return { ok: false, reason: 'unreadable' };
}

/** Checks the head of an uploaded file against the content type it was reserved as. */
export function checkImage(head: Uint8Array, contentType: string): ImageCheck {
  if (contentType === 'image/jpeg') return checkJpeg(head);
  if (contentType === 'image/png') return checkPng(head);
  if (contentType === 'image/heic') return checkHeic(head);
  return { ok: false, reason: 'signature' };
}
