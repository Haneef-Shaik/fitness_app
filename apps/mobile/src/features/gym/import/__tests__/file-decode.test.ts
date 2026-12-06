import { decodeText, sniffContainer } from '../file-decode';
import { PNG_BYTES, XLS_BYTES, randomBytes, utf16, utf8, utf8Bom, windows1252 } from './fixtures';

const SAMPLE = 'name,phone\nआशा राव,9876543210\nRavi “Ray” Kumar – café,9876543211\n';

const text = (bytes: Uint8Array) => {
  const result = decodeText(bytes);
  if (!result.ok) throw new Error(`refused: ${result.problem}`);
  return result;
};

describe('decodeText', () => {
  test('UTF-8 with and without a byte order mark, Devanagari intact, the mark removed', () => {
    expect(text(utf8(SAMPLE))).toMatchObject({ text: SAMPLE, encoding: 'utf-8' });
    const withBom = text(utf8Bom(SAMPLE));
    expect(withBom.text).toBe(SAMPLE);
    expect(withBom.text.charCodeAt(0)).not.toBe(0xfeff);
  });

  test.each([
    ['le', true],
    ['be', true],
    ['le', false],
    ['be', false],
  ] as const)('UTF-16 %s, byte order mark %s', (order, bom) => {
    const result = text(utf16(SAMPLE, order, bom));
    expect(result.text).toBe(SAMPLE);
    expect(result.encoding).toBe(order === 'le' ? 'utf-16le' : 'utf-16be');
  });

  test('Windows-1252 is the fallback when the bytes are not valid UTF-8', () => {
    const result = text(windows1252('name,city\nRené,Zürich – “old”\n'));
    expect(result).toMatchObject({
      text: 'name,city\nRené,Zürich – “old”\n',
      encoding: 'windows-1252',
    });
  });

  test('a stray UTF-8 sequence is not mistaken for Windows-1252, and a truncated one falls back', () => {
    expect(text(utf8('name\nÄ😀')).encoding).toBe('utf-8');
    expect(text(Uint8Array.from([0x6e, 0x0a, 0xc3])).encoding).toBe('windows-1252');
    // An overlong two-byte form of "/" is invalid UTF-8.
    expect(text(Uint8Array.from([0x6e, 0x0a, 0xc0, 0xaf])).encoding).toBe('windows-1252');
    // A UTF-8 encoded surrogate is invalid UTF-8.
    expect(text(Uint8Array.from([0x6e, 0x0a, 0xed, 0xa0, 0x80])).encoding).toBe('windows-1252');
  });

  test('UTF-16 with a pair of surrogates keeps the character, a lone surrogate is unreadable', () => {
    expect(text(utf16('name\n😀', 'le', true)).text).toBe('name\n😀');
    expect(decodeText(utf16('name\n\ud800x', 'le', true))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('an empty file, or one that is only whitespace or a mark, is empty', () => {
    expect(decodeText(new Uint8Array())).toEqual({ ok: false, problem: 'empty' });
    expect(decodeText(utf8('  \r\n\t\n'))).toEqual({ ok: false, problem: 'empty' });
    expect(decodeText(Uint8Array.from([0xef, 0xbb, 0xbf]))).toEqual({
      ok: false,
      problem: 'empty',
    });
    expect(decodeText(Uint8Array.from([0xff, 0xfe]))).toEqual({ ok: false, problem: 'empty' });
  });

  test('random binary data is refused, not decoded into garbage', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(decodeText(randomBytes(2048, seed))).toEqual({ ok: false, problem: 'binary' });
    }
    expect(decodeText(Uint8Array.from([0x6e, 0x00, 0x01, 0x02, 0x6d]))).toEqual({
      ok: false,
      problem: 'binary',
    });
  });

  test('overlong UTF-8 forms are invalid, so the bytes fall back to Windows-1252', () => {
    expect(text(Uint8Array.from([0x6e, 0x0a, 0xe0, 0x80, 0xaf])).encoding).toBe('windows-1252');
    expect(text(Uint8Array.from([0x6e, 0x0a, 0xf0, 0x80, 0x80, 0xaf])).encoding).toBe(
      'windows-1252',
    );
  });

  test('a high surrogate that ends the text, with nothing after it, is unreadable', () => {
    expect(decodeText(utf16('name\n\ud800', 'le', true))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('control characters without a zero byte are binary too, a single stray one is not', () => {
    const noisy = utf8('name,phone\nAsha,1\n'.repeat(20));
    const withControls = Uint8Array.from(noisy, (byte, i) => (i % 9 === 4 ? 0x01 + (i % 7) : byte));
    expect(decodeText(withControls)).toEqual({ ok: false, problem: 'binary' });
    const oneStray = Uint8Array.from(noisy);
    oneStray[40] = 0x07;
    expect(decodeText(oneStray).ok).toBe(true);
  });

  test('UTF-16 without a mark and with an odd number of bytes is not read as UTF-16', () => {
    const bytes = utf16('name,phone\nAsha,9876543210', 'le', false);
    expect(decodeText(Uint8Array.from([...bytes, 0x41]))).toEqual({ ok: false, problem: 'binary' });
    expect(decodeText(bytes).ok).toBe(true);
  });

  test('UTF-32 is not guessed at', () => {
    expect(decodeText(Uint8Array.from([0xff, 0xfe, 0, 0, 0x6e, 0, 0, 0]))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('an odd number of bytes after a UTF-16 mark is unreadable', () => {
    expect(decodeText(Uint8Array.from([0xff, 0xfe, 0x6e, 0x00, 0x6d]))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });
});

describe('sniffContainer', () => {
  test('recognises a zip, an old Office file, a PDF and common images by their first bytes', () => {
    expect(sniffContainer(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2]))).toBe('zip');
    expect(sniffContainer(XLS_BYTES)).toBe('ole');
    expect(sniffContainer(utf8('%PDF-1.7\n...'))).toBe('pdf');
    expect(sniffContainer(PNG_BYTES)).toBe('image');
    expect(sniffContainer(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image');
    expect(sniffContainer(utf8('GIF89a....'))).toBe('image');
    expect(sniffContainer(utf8('RIFF\u0000\u0000\u0000\u0000WEBP'))).toBe('image');
  });

  test('a bitmap is recognised by its header, and a CSV that merely starts with “BM” is not a bitmap', () => {
    const header = new Uint8Array(30);
    header.set([0x42, 0x4d], 0);
    header[14] = 40; // the size of the info header that follows
    expect(sniffContainer(header)).toBe('image');
    expect(sniffContainer(utf8('BMI,name\nx,Asha Rao\n'))).toBeNull();
    expect(sniffContainer(utf8('BM'))).toBeNull();
    expect(decodeText(utf8('BMI,name\nx,Asha Rao\n'))).toMatchObject({ ok: true });
  });

  test('text and short input are not containers', () => {
    expect(sniffContainer(utf8('name,phone'))).toBeNull();
    expect(sniffContainer(new Uint8Array())).toBeNull();
    expect(sniffContainer(Uint8Array.from([0x50, 0x4b]))).toBeNull();
  });
});
