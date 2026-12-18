/** CR-H4: the native upright step re-encodes through expo-image-manipulator, reads the result and cleans up (SC-3.exif). */
import { fixture } from '../../../data/__tests__/jpeg-fixtures';
import { uprightJpeg, UPRIGHT_JPEG_QUALITY } from '../native-upright';

const mockEvents: string[] = [];
let mockSaved: jest.Mock;
let mockRender: jest.Mock;
const mockFiles = new Map<string, Uint8Array>();

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (uri: string) => {
      mockEvents.push(`manipulate ${uri}`);
      return { renderAsync: () => mockRender(), release: () => mockEvents.push('release context') };
    },
  },
}));
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    async bytes() {
      mockEvents.push(`read ${this.uri}`);
      const bytes = mockFiles.get(this.uri);
      if (!bytes) throw new Error('no such file');
      return bytes;
    }
    delete() {
      mockEvents.push(`delete ${this.uri}`);
      if (this.uri.includes('locked')) throw new Error('cannot delete');
    }
  },
}));

beforeEach(() => {
  mockEvents.length = 0;
  mockFiles.clear();
  mockFiles.set('file:///cache/out.jpg', fixture('upright-o6'));
  mockSaved = jest.fn(async () => ({ uri: 'file:///cache/out.jpg' }));
  mockRender = jest.fn(async () => ({
    saveAsync: (options: unknown) => mockSaved(options),
    release: () => mockEvents.push('release image'),
  }));
});

describe('uprightJpeg', () => {
  it('saves a plain JPEG at the set quality with no resize, crop or rotate, and returns its bytes', async () => {
    const bytes = await uprightJpeg('content://picked/1');
    expect(mockSaved).toHaveBeenCalledWith({ format: 'jpeg', compress: UPRIGHT_JPEG_QUALITY });
    expect(UPRIGHT_JPEG_QUALITY).toBe(0.9);
    expect(bytes).toEqual(fixture('upright-o6'));
  });

  it('deletes the cache copy and releases both native objects, in order, after reading', async () => {
    await uprightJpeg('content://picked/1');
    expect(mockEvents).toEqual([
      'manipulate content://picked/1',
      'read file:///cache/out.jpg',
      'release image',
      'release context',
      'delete file:///cache/out.jpg',
    ]);
  });

  it('does not fail the photo when the cache copy cannot be deleted', async () => {
    mockFiles.set('file:///cache/locked.jpg', fixture('upright-o6'));
    mockSaved.mockResolvedValue({ uri: 'file:///cache/locked.jpg' });
    await expect(uprightJpeg('content://picked/1')).resolves.toEqual(fixture('upright-o6'));
  });

  it('passes a load failure on, after releasing the context', async () => {
    mockRender.mockRejectedValue(new Error('decode failed'));
    await expect(uprightJpeg('content://picked/1')).rejects.toThrow('decode failed');
    expect(mockEvents).toEqual(['manipulate content://picked/1', 'release context']);
  });

  it('passes a save failure on and deletes nothing it never wrote', async () => {
    mockSaved.mockRejectedValue(new Error('disk full'));
    await expect(uprightJpeg('content://picked/1')).rejects.toThrow('disk full');
    expect(mockEvents).toEqual([
      'manipulate content://picked/1',
      'release image',
      'release context',
    ]);
  });

  it('deletes the cache copy even when reading it fails', async () => {
    mockFiles.clear();
    await expect(uprightJpeg('content://picked/1')).rejects.toThrow('no such file');
    expect(mockEvents).toContain('delete file:///cache/out.jpg');
  });
});
