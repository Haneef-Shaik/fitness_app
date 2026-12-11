import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { photoPicker } from './photo-picker';

/**
 * The real photo picker: the system picker limited to photos, read in place (no copy is asked for; a copy the system makes
 * anyway sits in this app's cache and is deleted after reading).
 */
export const nativePhotoPicker = photoPicker({
  async choose() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['image/jpeg', 'image/png', 'image/heic', 'image/heif'],
      copyToCacheDirectory: false,
      multiple: false,
    });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) return null;
    return { uri: asset.uri, ...(asset.size === undefined ? {} : { size: asset.size }) };
  },
  read: (uri) => new File(uri).bytes(),
  async remove(uri) {
    new File(uri).delete();
  },
  isTemporary: (uri) => uri.startsWith(Paths.cache.uri),
});
