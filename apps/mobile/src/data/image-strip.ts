// I-05 (SC-3): a progress photo leaves the phone with nothing but the picture (PRD 11.1 "metadata stripping as for food",
// 18.1). The file is rewritten keeping only what the server's own check allows (supabase/functions/personal-image-url-v1/
// image-check.ts): for a JPEG the frame, table and scan segments plus APP0 JFIF/JFXX, APP2 ICC_PROFILE and APP14 Adobe; for a
// PNG the picture chunks. Every other segment or chunk (Exif and its GPS block, XMP, IPTC, comments, text, vendor data) is
// dropped, and anything after the end of the image is cut off. Nothing is decoded or re-encoded, so the picture is unchanged.
// A file it cannot walk from start to end is refused (null), never passed on as it is.

export type StrippableType = 'image/jpeg' | 'image/png';

const ascii = (bytes: Uint8Array, at: number, length: number) => {
  let text = '';
  const end = Math.min(at + length, bytes.length);
  for (let i = at; i < end; i += 1) text += String.fromCharCode(bytes[i]!);
  return text;
};
const u16 = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
const u32 = (bytes: Uint8Array, at: number) =>
  ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!;

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
const JPEG_TABLES = new Set([0xc4, 0xcc, 0xda, 0xdb, 0xdc, 0xdd]);
const JPEG_ALLOWED_APP: Readonly<Record<number, readonly string[]>> = {
  0xe0: ['JFIF\0', 'JFXX\0'],
  0xe2: ['ICC_PROFILE\0'],
  0xee: ['Adobe'],
};
const keepSegment = (bytes: Uint8Array, at: number, marker: number) =>
  isFrame(marker) ||
  JPEG_TABLES.has(marker) ||
  (JPEG_ALLOWED_APP[marker] ?? []).some((id) => ascii(bytes, at + 4, id.length) === id);

/** Where the entropy-coded data after a scan header ends: the next marker that is not stuffing, a restart or fill. */
function scanEnd(bytes: Uint8Array, from: number): number {
  for (let i = from; i + 1 < bytes.length; i += 1) {
    if (bytes[i] !== 0xff) continue;
    const next = bytes[i + 1]!;
    if (next !== 0x00 && next !== 0xff && !isRestart(next)) return i;
  }
  return -1;
}

function stripJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  let frame = false;
  let scan = false;
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte, not needed
      continue;
    }
    if (marker === 0xd9) return frame && scan ? join([...kept, bytes.subarray(at, at + 2)]) : null;
    if (marker === 0x01 || isRestart(marker)) {
      kept.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }
    if (at + 4 > bytes.length) return null;
    const length = u16(bytes, at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return null;
    const end = at + 2 + length;
    if (keepSegment(bytes, at, marker)) kept.push(bytes.subarray(at, end));
    frame ||= isFrame(marker);
    at = end;
    if (marker === 0xda) {
      if (!frame) return null;
      scan = true;
      const after = scanEnd(bytes, at);
      if (after < 0) return null;
      kept.push(bytes.subarray(at, after));
      at = after;
    }
  }
  return null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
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

function stripPng(bytes: Uint8Array): Uint8Array | null {
  if (PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) return null;
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + u32(bytes, at);
    if (end > bytes.length) return null;
    const type = ascii(bytes, at + 4, 4);
    if ((at === 8) !== (type === 'IHDR')) return null;
    if (PNG_ALLOWED.has(type)) kept.push(bytes.subarray(at, end));
    if (type === 'IEND') return join(kept);
    at = end;
  }
  return null;
}

/** The picture without its metadata, as a new array; null when the file is not a whole image of this type. */
export function stripImageMetadata(bytes: Uint8Array, type: StrippableType): Uint8Array | null {
  return type === 'image/jpeg' ? stripJpeg(bytes) : stripPng(bytes);
}
