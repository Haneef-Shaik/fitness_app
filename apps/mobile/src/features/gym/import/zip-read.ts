import { Inflate, strFromU8 } from 'fflate';

/**
 * A small, bounded reader for the zip inside an .xlsx. It reads the central directory (the list of entries with their
 * declared sizes) without expanding anything, and it expands an entry only through a streaming inflate that is fed a
 * few hundred bytes at a time and stops the moment the output passes the size the entry declared. A file that lies about
 * a size therefore never causes more work than a small multiple of what it declared, however small it makes the lie.
 * (A one-shot inflate decodes everything the compressed bytes hold: a megabyte of compressed zeros is a gigabyte of work,
 * which on a phone is minutes of a frozen app.)
 */

export type ZipFailure = 'unsafe' | 'unreadable';

export class ZipError extends Error {
  constructor(readonly failure: ZipFailure) {
    super(`The zip is ${failure}`);
  }
}

export interface ZipEntry {
  readonly name: string;
  readonly method: number;
  /** Bytes stored in the file for this entry. */
  readonly compressedSize: number;
  /** Bytes the entry says it holds once expanded. */
  readonly size: number;
  readonly offset: number;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const EOCD_MIN = 22;
const SEARCH_BACK = EOCD_MIN + 0xffff;
/** Compressed bytes handed to the inflate at a time. Small, so one step can only expand a little (at most ~1032x). */
export const INFLATE_STEP = 512;

const u16 = (bytes: Uint8Array, at: number): number => {
  if (at < 0 || at + 2 > bytes.length) throw new ZipError('unreadable');
  return (bytes[at] as number) | ((bytes[at + 1] as number) << 8);
};
const u32 = (bytes: Uint8Array, at: number): number =>
  u16(bytes, at) + u16(bytes, at + 2) * 0x10000;

function findEndRecord(bytes: Uint8Array): number {
  const last = bytes.length - EOCD_MIN;
  for (let at = last; at >= 0 && at >= bytes.length - SEARCH_BACK; at -= 1) {
    if (u32(bytes, at) === EOCD) return at;
  }
  throw new ZipError('unreadable');
}

/** Lists the entries from the central directory. Refuses a file with more than `maxEntries` before reading them. */
export function readZipEntries(bytes: Uint8Array, maxEntries: number): readonly ZipEntry[] {
  const end = findEndRecord(bytes);
  const count = u16(bytes, end + 10);
  const directoryAt = u32(bytes, end + 16);
  // 0xFFFF and 0xFFFFFFFF are the zip64 markers: a spreadsheet of at most 10 MB never needs them.
  if (count === 0xffff || directoryAt === 0xffffffff) throw new ZipError('unsafe');
  if (count > maxEntries) throw new ZipError('unsafe');
  const entries: ZipEntry[] = [];
  let at = directoryAt;
  for (let i = 0; i < count; i += 1) {
    if (u32(bytes, at) !== CENTRAL) throw new ZipError('unreadable');
    const flags = u16(bytes, at + 8);
    const compressedSize = u32(bytes, at + 20);
    const size = u32(bytes, at + 24);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    if (compressedSize === 0xffffffff || size === 0xffffffff) throw new ZipError('unsafe');
    if (at + 46 + nameLength > bytes.length) throw new ZipError('unreadable');
    // An encrypted entry cannot be read; it is not a spreadsheet Excel saved.
    if ((flags & 1) !== 0) throw new ZipError('unreadable');
    entries.push({
      name: strFromU8(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: u16(bytes, at + 10),
      compressedSize,
      size,
      offset: u32(bytes, at + 42),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function dataRange(bytes: Uint8Array, entry: ZipEntry): { start: number; end: number } {
  if (u32(bytes, entry.offset) !== LOCAL) throw new ZipError('unreadable');
  const start = entry.offset + 30 + u16(bytes, entry.offset + 26) + u16(bytes, entry.offset + 28);
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new ZipError('unreadable');
  return { start, end };
}

/**
 * The bytes of one entry. The entry's declared size is the most it may expand to: more than that is a file that lies
 * about its size ('unsafe'); less is a damaged file ('unreadable'). The caller has already limited the declared size.
 */
export function readZipEntry(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const { start, end } = dataRange(bytes, entry);
  if (entry.method === 0) {
    if (entry.compressedSize !== entry.size) throw new ZipError('unreadable');
    return bytes.slice(start, end);
  }
  if (entry.method !== 8) throw new ZipError('unreadable');
  const out = new Uint8Array(entry.size);
  let written = 0;
  let over = false;
  const inflater = new Inflate((chunk) => {
    if (over || written + chunk.length > entry.size) over = true;
    else {
      out.set(chunk, written);
      written += chunk.length;
    }
  });
  for (let at = start; at < end; at += INFLATE_STEP) {
    const stop = Math.min(at + INFLATE_STEP, end);
    try {
      inflater.push(bytes.subarray(at, stop), stop === end);
    } catch {
      throw new ZipError('unreadable');
    }
    if (over) throw new ZipError('unsafe');
  }
  if (written !== entry.size) throw new ZipError('unreadable');
  return out;
}
