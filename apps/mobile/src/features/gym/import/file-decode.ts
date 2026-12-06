/**
 * Bytes to text for the member import. Spreadsheet programs write CSV in several encodings, so the owner's file is
 * decoded here by its byte order mark, then by its shape, never by guessing from the file name. The decoders are plain
 * code (no TextDecoder), so they behave the same on Hermes, on Android and in the tests.
 */

export type TextEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';
export type DecodeProblem = 'empty' | 'binary' | 'unreadable';

export type DecodeResult =
  | { readonly ok: true; readonly text: string; readonly encoding: TextEncodingName }
  | { readonly ok: false; readonly problem: DecodeProblem };

export type ContainerKind = 'zip' | 'ole' | 'pdf' | 'image';

const startsWith = (bytes: Uint8Array, signature: readonly number[], at = 0) =>
  bytes.length >= at + signature.length && signature.every((byte, i) => bytes[at + i] === byte);

const ascii = (bytes: Uint8Array, text: string, at = 0) =>
  startsWith(
    bytes,
    [...text].map((c) => c.charCodeAt(0)),
    at,
  );

const BITMAP_INFO_HEADER_SIZES: readonly number[] = [12, 40, 52, 56, 64, 108, 124];

/** "BM" alone is also how a CSV can begin ("BMI,name"), so a bitmap must also have its reserved bytes and header size. */
function isBitmap(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 18 &&
    bytes[0] === 0x42 &&
    bytes[1] === 0x4d &&
    bytes[6] === 0 &&
    bytes[7] === 0 &&
    bytes[8] === 0 &&
    bytes[9] === 0 &&
    BITMAP_INFO_HEADER_SIZES.includes(bytes[14] as number) &&
    bytes[15] === 0 &&
    bytes[16] === 0 &&
    bytes[17] === 0
  );
}

/** What a file is by its first bytes: a zip (an .xlsx is one), an old Office file, a PDF or a picture. */
export function sniffContainer(bytes: Uint8Array): ContainerKind | null {
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    return 'zip';
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole';
  if (ascii(bytes, '%PDF-')) return 'pdf';
  if (
    startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) ||
    startsWith(bytes, [0xff, 0xd8, 0xff]) ||
    ascii(bytes, 'GIF8') ||
    isBitmap(bytes) ||
    (ascii(bytes, 'RIFF') && ascii(bytes, 'WEBP', 8))
  ) {
    return 'image';
  }
  return null;
}

const CHUNK = 8192;

/** Collects UTF-16 code units and turns them into a string a chunk at a time, so a 10 MB file is never a 10M-element array. */
class Sink {
  private readonly parts: string[] = [];
  private buffer: number[] = [];

  push(code: number): void {
    this.buffer.push(code);
    if (this.buffer.length >= CHUNK) this.flush();
  }

  private flush(): void {
    this.parts.push(String.fromCharCode(...this.buffer));
    this.buffer = [];
  }

  text(): string {
    this.flush();
    return this.parts.join('');
  }
}

/** Strict UTF-8: returns null for any invalid sequence (overlong, surrogate, past U+10FFFF, truncated). */
function decodeUtf8(bytes: Uint8Array, start: number): string | null {
  const sink = new Sink();
  let i = start;
  while (i < bytes.length) {
    const b0 = bytes[i] as number;
    if (b0 < 0x80) {
      sink.push(b0);
      i += 1;
      continue;
    }
    let need: number;
    let point: number;
    let min: number;
    if (b0 >= 0xc2 && b0 <= 0xdf) [need, point, min] = [1, b0 & 0x1f, 0x80];
    else if (b0 >= 0xe0 && b0 <= 0xef) [need, point, min] = [2, b0 & 0x0f, 0x800];
    else if (b0 >= 0xf0 && b0 <= 0xf4) [need, point, min] = [3, b0 & 0x07, 0x10000];
    else return null;
    for (let k = 1; k <= need; k += 1) {
      const next = bytes[i + k];
      if (next === undefined || (next & 0xc0) !== 0x80) return null;
      point = (point << 6) | (next & 0x3f);
    }
    if (point < min || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return null;
    if (point >= 0x10000) {
      const offset = point - 0x10000;
      sink.push(0xd800 + (offset >> 10));
      sink.push(0xdc00 + (offset & 0x3ff));
    } else sink.push(point);
    i += need + 1;
  }
  return sink.text();
}

function decodeUtf16(bytes: Uint8Array, start: number, littleEndian: boolean): string | null {
  if ((bytes.length - start) % 2 !== 0) return null;
  const sink = new Sink();
  let pendingHigh = false;
  for (let i = start; i < bytes.length; i += 2) {
    const a = bytes[i] as number;
    const b = bytes[i + 1] as number;
    const unit = littleEndian ? a | (b << 8) : (a << 8) | b;
    const high = unit >= 0xd800 && unit <= 0xdbff;
    const low = unit >= 0xdc00 && unit <= 0xdfff;
    // A high surrogate must be followed by a low one, and a low one must follow a high one.
    if (pendingHigh !== low || (pendingHigh && high)) return null;
    pendingHigh = high;
    sink.push(unit);
  }
  return pendingHigh ? null : sink.text();
}

// The Windows-1252 block 0x80-0x9F; the five bytes it leaves undefined keep their control code.
const WINDOWS_1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152,
  0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122,
  0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

function decodeWindows1252(bytes: Uint8Array): string {
  const sink = new Sink();
  for (const byte of bytes) {
    sink.push(byte >= 0x80 && byte <= 0x9f ? (WINDOWS_1252_HIGH[byte - 0x80] as number) : byte);
  }
  return sink.text();
}

const SAMPLE = 8192;
const isControl = (byte: number) =>
  byte === 0 ||
  (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x0c) ||
  byte === 0x7f;

/** UTF-16 without a mark: ASCII-heavy text has a zero byte in every second place. */
function guessUtf16Order(bytes: Uint8Array): 'le' | 'be' | null {
  if (bytes.length % 2 !== 0) return null;
  const length = Math.min(bytes.length, SAMPLE) - (Math.min(bytes.length, SAMPLE) % 2);
  const pairs = length / 2;
  if (pairs < 4) return null;
  let evenZero = 0;
  let oddZero = 0;
  for (let i = 0; i < length; i += 2) {
    const even = bytes[i] as number;
    const odd = bytes[i + 1] as number;
    if (even === 0) evenZero += 1;
    if (odd === 0) oddZero += 1;
  }
  // Text with ASCII in it has a zero in each ASCII character's high byte, and none in the other place.
  if (oddZero > pairs * 0.4 && evenZero === 0) return 'le';
  if (evenZero > pairs * 0.4 && oddZero === 0) return 'be';
  return null;
}

function looksBinary(bytes: Uint8Array): boolean {
  const length = Math.min(bytes.length, SAMPLE);
  let controls = 0;
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] as number;
    if (byte === 0) return true;
    if (isControl(byte)) controls += 1;
  }
  return controls > 0 && controls / length > 0.01;
}

function finish(text: string | null, encoding: TextEncodingName): DecodeResult {
  if (text === null) return { ok: false, problem: 'unreadable' };
  return text.trim() === '' ? { ok: false, problem: 'empty' } : { ok: true, text, encoding };
}

/** Decodes the bytes of a text file (CSV, TSV). Refuses empty and binary content rather than guessing. */
export function decodeText(bytes: Uint8Array): DecodeResult {
  if (bytes.length === 0) return { ok: false, problem: 'empty' };
  if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return finish(decodeUtf8(bytes, 3), 'utf-8');
  if (startsWith(bytes, [0xff, 0xfe, 0x00, 0x00])) return { ok: false, problem: 'unreadable' };
  if (startsWith(bytes, [0xff, 0xfe])) return finish(decodeUtf16(bytes, 2, true), 'utf-16le');
  if (startsWith(bytes, [0xfe, 0xff])) return finish(decodeUtf16(bytes, 2, false), 'utf-16be');
  const order = guessUtf16Order(bytes);
  if (order)
    return finish(decodeUtf16(bytes, 0, order === 'le'), order === 'le' ? 'utf-16le' : 'utf-16be');
  if (looksBinary(bytes)) return { ok: false, problem: 'binary' };
  const utf8 = decodeUtf8(bytes, 0);
  return utf8 === null ? finish(decodeWindows1252(bytes), 'windows-1252') : finish(utf8, 'utf-8');
}
