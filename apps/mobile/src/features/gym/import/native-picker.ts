import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import type { FileHandle, PickerDeps } from './pick-import-file';

/**
 * The real picker and file system for the member import. It opens the system file picker (any type, so a wrong file
 * can be explained rather than hidden) and does not ask for a copy: the file is read in place, so its size is known
 * before anything is read. A copy the system makes anyway (iOS) sits in this app's cache and is deleted after reading.
 */
export const nativePicker: PickerDeps = {
  async pick() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: false,
      multiple: false,
    });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) return null;
    return {
      uri: asset.uri,
      name: asset.name,
      ...(asset.size === undefined ? {} : { size: asset.size }),
    };
  },
  open(uri): FileHandle {
    const file = new File(uri);
    return {
      get exists() {
        return file.exists;
      },
      get size() {
        return file.size;
      },
      bytes: () => file.bytes(),
      delete: () => file.delete(),
    };
  },
  isTemporary: (uri) => uri.startsWith(Paths.cache.uri),
};
