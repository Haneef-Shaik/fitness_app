/** AI-3: what leaves the phone is a JPEG of at most 2048 px with no metadata, and no cached original is left behind. */
import { pickPhoto, preparePhoto } from '../photo-prepare';

const mockResize = jest.fn();
const mockDeleted: string[] = [];
let mockSize = { width: 4000, height: 3000 };
let mockBytes = new Uint8Array();
let mockReadFails = false;
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      renderAsync: async () => ({
        ...mockSize,
        release: jest.fn(),
        saveAsync: async () => ({ uri: 'file://cache/out.jpg' }),
      }),
      resize: mockResize,
      release: jest.fn(),
    }),
  },
}));
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(value: string) {
      this.uri = value;
    }
    bytes = async () => {
      if (mockReadFails) throw new Error('read failed');
      return mockBytes;
    };
    delete() {
      mockDeleted.push(this.uri);
    }
  },
}));
const mockPick = jest.fn();
jest.mock('expo-document-picker', () => ({ getDocumentAsync: () => mockPick() }));

/** SOI, an Exif APP1 segment carrying a marker string, then the image segments. */
const jpegWithExif = () => {
  const exif = [...'Exif\0\0GPS-SECRET'].map((c) => c.charCodeAt(0));
  return new Uint8Array([
    ...[0xff, 0xd8],
    ...[0xff, 0xe1, 0x00, exif.length + 2, ...exif],
    ...[0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00],
    ...[0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00],
    ...[0x11, 0xff, 0xd9],
  ]);
};

beforeEach(() => {
  mockResize.mockReset();
  mockDeleted.length = 0;
  mockSize = { width: 4000, height: 3000 };
  mockBytes = jpegWithExif();
  mockReadFails = false;
});

describe('preparePhoto', () => {
  it('shrinks the longer edge to 2048 and strips the metadata', async () => {
    const out = await preparePhoto('file://cache/in.heic');
    expect(mockResize).toHaveBeenCalledWith({ width: 2048 });
    expect(Buffer.from(out.bytes).toString('latin1')).not.toContain('GPS-SECRET');
    expect([out.bytes[0], out.bytes[1]]).toEqual([0xff, 0xd8]);
    // The original still carries its metadata, so it is deleted; the preview stays until disposed.
    expect(mockDeleted).toEqual(['file://cache/in.heic']);
    out.dispose();
    expect(mockDeleted).toContain('file://cache/out.jpg');
  });

  it('shrinks by height for a tall picture, and leaves a small one its size', async () => {
    mockSize = { width: 3000, height: 4000 };
    await preparePhoto('file://cache/tall.jpg');
    expect(mockResize).toHaveBeenCalledWith({ height: 2048 });
    mockResize.mockReset();
    mockSize = { width: 2048, height: 1000 };
    await preparePhoto('file://cache/small.jpg');
    expect(mockResize).not.toHaveBeenCalled();
  });

  it('refuses an output it cannot read, leaving no file behind', async () => {
    mockBytes = new Uint8Array([1, 2, 3]);
    await expect(preparePhoto('file://cache/in.jpg')).rejects.toThrow();
    expect(mockDeleted).toEqual(
      expect.arrayContaining(['file://cache/in.jpg', 'file://cache/out.jpg']),
    );
  });

  it('leaves no file behind when its output cannot be opened either', async () => {
    mockReadFails = true;
    await expect(preparePhoto('file://cache/in.jpg')).rejects.toThrow('read failed');
    expect(mockDeleted).toEqual(
      expect.arrayContaining(['file://cache/in.jpg', 'file://cache/out.jpg']),
    );
  });

  it('never deletes a file that is not its own copy', async () => {
    await preparePhoto('content://media/external/1');
    expect(mockDeleted).toEqual([]);
  });
});

describe('pickPhoto', () => {
  it('returns the chosen file, or null when the member backs out', async () => {
    mockPick.mockResolvedValueOnce({ canceled: true });
    await expect(pickPhoto()).resolves.toBeNull();
    mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file://cache/a.png' }] });
    await expect(pickPhoto()).resolves.toBe('file://cache/a.png');
  });
});
