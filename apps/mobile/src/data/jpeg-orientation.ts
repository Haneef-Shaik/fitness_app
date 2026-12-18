// I-05 (SC-3.exif): which way up a camera JPEG is meant to be shown. A phone camera often stores a portrait photo as a
// landscape picture and notes the turn it needs in the Exif Orientation tag (1 to 8); image-strip.ts then drops the whole
// Exif block, so the stored picture would show sideways. This reads the tag from the original file, before that happens.
// It only reads: anything it cannot walk or make sense of counts as upright (1), never an error and never a guess.

export type JpegOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const UPRIGHT: JpegOrientation = 1;
const TAG_ORIENTATION = 0x0112;
const TYPE_SHORT = 3;
const ENTRY_BYTES = 12;
const EXIF_ID = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

const isExif = (bytes: Uint8Array, at: number) =>
  EXIF_ID.every((byte, i) => bytes[at + i] === byte);

/** The TIFF block inside an Exif segment starts after the six identifier bytes. */
function orientationIn(bytes: Uint8Array, tiff: number, end: number): JpegOrientation {
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
  const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d;
  if (!little && !big) return UPRIGHT;
  const u16 = (at: number) =>
    little ? bytes[at]! | (bytes[at + 1]! << 8) : (bytes[at]! << 8) | bytes[at + 1]!;
  const u32 = (at: number) =>
    little ? u16(at) + u16(at + 2) * 65536 : u16(at) * 65536 + u16(at + 2);
  if (tiff + 8 > end || u16(tiff + 2) !== 42) return UPRIGHT;
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return UPRIGHT;
  const count = u16(ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * ENTRY_BYTES;
    if (entry + ENTRY_BYTES > end) return UPRIGHT;
    if (u16(entry) !== TAG_ORIENTATION) continue;
    if (u16(entry + 2) !== TYPE_SHORT || u32(entry + 4) !== 1) return UPRIGHT;
    const value = u16(entry + 8);
    return value >= 1 && value <= 8 ? (value as JpegOrientation) : UPRIGHT;
  }
  return UPRIGHT;
}

const FRAMES = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/**
 * Visits each segment before the scan, in order: its marker, where it starts and where it ends (clamped to the file). Fill
 * bytes and the markers that carry no length (0x01, restarts) are skipped as image-strip.ts skips them. The visitor's first
 * non-undefined answer (null stops the walk with nothing) is returned; null when the file ends, a length is impossible or the scan starts first.
 */
function walkSegments<T>(
  bytes: Uint8Array,
  visit: (marker: number, at: number, end: number) => T | null | undefined,
): T | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 2 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null; // the Exif block and frame always come before the scan
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    if (at + 4 > bytes.length) return null;
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2) return null;
    const answer = visit(marker, at, Math.min(at + 2 + length, bytes.length));
    if (answer !== undefined) return answer;
    at += 2 + length;
  }
  return null;
}

/**
 * The Orientation of a JPEG (1 when it has none, or when its Exif block cannot be read); never throws. Only the first IFD,
 * and only a SHORT with count 1, counts: a writer that stores it any other way reads as upright (the old behaviour, never
 * a wrong turn).
 */
export function readJpegOrientation(bytes: Uint8Array): JpegOrientation {
  return (
    walkSegments(bytes, (marker, at, end) =>
      marker === 0xe1 && isExif(bytes, at + 4) ? orientationIn(bytes, at + 10, end) : undefined,
    ) ?? UPRIGHT
  );
}

/** The stored size of a JPEG from its start-of-frame segment, or null when there is none before the scan. */
export function readJpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  return walkSegments(bytes, (marker, at, end) => {
    if (!FRAMES.has(marker)) return undefined;
    if (at + 9 > end) return null;
    return {
      height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
      width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
    };
  });
}
