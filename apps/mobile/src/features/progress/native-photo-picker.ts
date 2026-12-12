import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { uprightJpeg } from './native-upright';
import { photoPicker } from './photo-picker';

/**
 * The real photo picker: the system picker limited to photos. Android hands back a content:// URI, read in place. iOS
 * always copies the pick into this app's container (tmp/<bundle>-Inbox, a file:// URI) with its Exif and GPS intact, so
 * any file:// pick is this app's own copy and is deleted after reading.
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
  upright: uprightJpeg,
  async remove(uri) {
    new File(uri).delete();
  },
  isTemporary: (uri) => uri.startsWith('file://'),
});
