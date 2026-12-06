import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { nativePicker } from '../native-picker';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///data/user/0/app/cache/' } },
  File: jest.fn(),
}));

const getDocument = jest.mocked(DocumentPicker.getDocumentAsync);

beforeEach(() => {
  getDocument.mockReset();
  jest.mocked(File).mockReset();
});

describe('the real picker and file system', () => {
  test('asks for any file type, one file, and no copy of it', async () => {
    getDocument.mockResolvedValue({ canceled: true, assets: null });
    await nativePicker.pick();
    expect(getDocument).toHaveBeenCalledWith({
      type: '*/*',
      copyToCacheDirectory: false,
      multiple: false,
    });
  });

  test('backing out gives null, and an empty answer gives null', async () => {
    getDocument.mockResolvedValue({ canceled: true, assets: null });
    expect(await nativePicker.pick()).toBeNull();
    getDocument.mockResolvedValue({ canceled: false, assets: [] });
    expect(await nativePicker.pick()).toBeNull();
  });

  test('returns the address, the name and the size the system reports', async () => {
    getDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'content://docs/1', name: 'members.csv', size: 1234, lastModified: 0 }],
    });
    expect(await nativePicker.pick()).toEqual({
      uri: 'content://docs/1',
      name: 'members.csv',
      size: 1234,
    });
  });

  test('leaves the size out when the system does not report one (it is not guessed as 0)', async () => {
    getDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'content://docs/2', name: 'members.csv', lastModified: 0 }],
    });
    expect(await nativePicker.pick()).toEqual({ uri: 'content://docs/2', name: 'members.csv' });
  });

  test('only a copy inside this app’s own cache counts as temporary', () => {
    expect(nativePicker.isTemporary('file:///data/user/0/app/cache/DocumentPicker/a.csv')).toBe(
      true,
    );
    expect(nativePicker.isTemporary('content://com.android.providers.downloads/doc/1')).toBe(
      false,
    );
    expect(nativePicker.isTemporary('file:///storage/emulated/0/Download/a.csv')).toBe(false);
    expect(nativePicker.isTemporary('file:///data/user/0/app/files/a.csv')).toBe(false);
    expect(nativePicker.isTemporary('file:///data/user/0/app/cache')).toBe(false);
  });

  test('opens the file lazily and reads its state when asked', async () => {
    const file = {
      exists: true,
      size: 99,
      bytes: jest.fn(async () => new Uint8Array([1, 2])),
      delete: jest.fn(),
    };
    jest.mocked(File).mockImplementation(() => file as unknown as File);
    const handle = nativePicker.open('content://docs/1');
    expect(File).toHaveBeenCalledWith('content://docs/1');
    expect(handle.exists).toBe(true);
    expect(handle.size).toBe(99);
    expect(await handle.bytes()).toEqual(new Uint8Array([1, 2]));
    expect(file.bytes).toHaveBeenCalledTimes(1);
    expect(file.delete).not.toHaveBeenCalled();
    handle.delete();
    expect(file.delete).toHaveBeenCalledTimes(1);
  });
});
