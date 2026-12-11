import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkImage,
  HEAD_BYTES,
} from '../../supabase/functions/personal-image-url-v1/image-check.ts';

// The Edge Function's media check (MB-6), run under Node: the signature must match the reserved type and no Exif or XMP
// (where GPS location lives) may be embedded. scripts/backend/verify-photos.mjs proves it through the real finalize.

const bytes = (...parts) =>
  Buffer.concat(
    parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
  );
const u16 = (n) => [n >> 8, n & 0xff];
const u32 = (n) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const segment = (marker, payload) => bytes([0xff, marker, ...u16(payload.length + 2)], payload);
const jpeg = (...segments) =>
  bytes(
    [0xff, 0xd8],
    ...segments,
    segment(0xda, bytes([1, 1, 0, 0, 0x3f, 0])),
    Buffer.alloc(64, 0xab),
    [0xff, 0xd9],
  );
const JFIF = segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const chunk = (type, data) => bytes(u32(data.length), type, data, [0, 0, 0, 0]);
const png = (...chunks) =>
  bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    chunk('IHDR', Buffer.alloc(13, 1)),
    ...chunks,
    chunk('IDAT', Buffer.alloc(20, 7)),
    chunk('IEND', Buffer.alloc(0)),
  );
const box = (type, data) => bytes(u32(data.length + 8), type, data);
const heic = (meta, brand = 'heic') =>
  bytes(
    box('ftyp', bytes(brand, [0, 0, 0, 0], 'mif1heic')),
    box('meta', meta),
    box('mdat', Buffer.alloc(40, 3)),
  );

test('a plain JPEG, PNG and HEIC of the reserved type pass', () => {
  assert.deepEqual(checkImage(jpeg(JFIF), 'image/jpeg'), { ok: true });
  assert.deepEqual(
    checkImage(jpeg(JFIF, segment(0xe2, bytes('ICC_PROFILE\0', Buffer.alloc(100)))), 'image/jpeg'),
    { ok: true },
  );
  assert.deepEqual(checkImage(png(chunk('tEXt', bytes('Software\0FitLog'))), 'image/png'), {
    ok: true,
  });
  assert.deepEqual(checkImage(heic(bytes('hdlr pict iinf infe hvc1')), 'image/heic'), { ok: true });
  assert.deepEqual(checkImage(heic(bytes('iinf infe hvc1'), 'mif1'), 'image/heic'), { ok: true });
});

test('Exif or XMP metadata, where GPS lives, is refused in every format', () => {
  const exif = bytes('Exif\0\0', 'MM\0*', Buffer.alloc(40, 0)); // a TIFF header that would carry the GPS IFD
  assert.deepEqual(checkImage(jpeg(JFIF, segment(0xe1, exif)), 'image/jpeg'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(
    checkImage(
      jpeg(segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'))),
      'image/jpeg',
    ),
    { ok: false, reason: 'metadata' },
  );
  assert.deepEqual(checkImage(jpeg(JFIF, segment(0xed, bytes('Photoshop 3.0\0'))), 'image/jpeg'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(checkImage(png(chunk('eXIf', exif)), 'image/png'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(
    checkImage(png(chunk('iTXt', bytes('XML:com.adobe.xmp\0\0\0\0\0<x/>'))), 'image/png'),
    { ok: false, reason: 'metadata' },
  );
  assert.deepEqual(
    checkImage(png(chunk('zTXt', bytes('Raw profile type exif\0\0x'))), 'image/png'),
    { ok: false, reason: 'metadata' },
  );
  assert.deepEqual(checkImage(heic(bytes('iinf infe Exif')), 'image/heic'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(checkImage(heic(bytes('iinf infe mime application/rdf+xml')), 'image/heic'), {
    ok: false,
    reason: 'metadata',
  });
});

test('a file that is not the reserved type, or not an image, is refused by its signature', () => {
  assert.deepEqual(checkImage(png(), 'image/jpeg'), { ok: false, reason: 'signature' });
  assert.deepEqual(checkImage(jpeg(JFIF), 'image/png'), { ok: false, reason: 'signature' });
  assert.deepEqual(checkImage(heic(bytes('x'), 'avif'), 'image/heic'), {
    ok: false,
    reason: 'signature',
  });
  assert.deepEqual(checkImage(bytes('GIF89a', Buffer.alloc(40)), 'image/jpeg'), {
    ok: false,
    reason: 'signature',
  });
  assert.deepEqual(checkImage(jpeg(JFIF), 'image/gif'), { ok: false, reason: 'signature' });
  assert.deepEqual(checkImage(Buffer.alloc(0), 'image/png'), { ok: false, reason: 'signature' });
});

test('a header that is cut off or malformed before the image data is refused, never passed', () => {
  assert.deepEqual(
    checkImage(bytes([0xff, 0xd8, 0xff, 0xe0], Buffer.alloc(100, 0xab)), 'image/jpeg'),
    { ok: false, reason: 'unreadable' },
  );
  assert.deepEqual(checkImage(bytes([0xff, 0xd8], segment(0xe0, Buffer.alloc(10))), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(checkImage(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 1]), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(checkImage(png(chunk('IHDR', Buffer.alloc(13))).subarray(0, 20), 'image/png'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(
    checkImage(bytes(box('ftyp', bytes('heic', [0, 0, 0, 0])), u32(4), 'meta'), 'image/heic'),
    { ok: false, reason: 'unreadable' },
  );
  assert.deepEqual(
    checkImage(
      bytes(box('ftyp', bytes('heic', [0, 0, 0, 0])), u32(100000), 'meta', Buffer.alloc(10)),
      'image/heic',
    ),
    { ok: false, reason: 'unreadable' },
  );
  assert.equal(HEAD_BYTES, 262_144);
});
