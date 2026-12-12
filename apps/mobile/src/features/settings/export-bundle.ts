import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { strToU8, zipSync } from 'fflate';
import { getExportFile, type ExportFile } from './account-api';

/**
 * Saves a ready personal export (PRD 22.3) as one zip: manifest.json and every entity file, as JSON, written to the
 * app's cache and handed to the system share sheet so the member chooses where to keep it. Each file read is audited
 * on the server. Nothing is sent anywhere by the app itself. The zip is plaintext personal data, so it lives in its own
 * cache folder only while the share sheet needs it: it is deleted when sharing ends, and the folder is swept when the
 * account is signed out or deleted on this phone.
 */
export interface BundleDeps {
  readonly readFile: (id: string, name: string) => Promise<ExportFile>;
  readonly write: (name: string, bytes: Uint8Array) => Promise<string>;
  readonly share: (uri: string) => Promise<void>;
  readonly remove: (uri: string) => Promise<void>;
}

const EXPORT_FOLDER = 'fitlog-exports';
const exportFolder = () => new Directory(Paths.cache, EXPORT_FOLDER);

/** Deletes every export zip this app ever wrote to the phone. */
export async function clearExportFiles(): Promise<void> {
  const folder = exportFolder();
  if (folder.exists) folder.delete();
}

const SAFE_NAME = /^[a-z0-9_]+\.json$/;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function bundleFileName(localDate: string): string {
  if (!LOCAL_DATE.test(localDate)) throw new Error('Invalid export date');
  return `fitlog-export-${localDate}.zip`;
}

const deviceDeps: BundleDeps = {
  readFile: (id, name) => getExportFile(id, name),
  async write(name, bytes) {
    const folder = exportFolder();
    if (!folder.exists) folder.create({ intermediates: true });
    const file = new File(folder, name);
    if (file.exists) file.delete();
    file.create();
    file.write(bytes);
    return file.uri;
  },
  async share(uri) {
    await Sharing.shareAsync(uri, { mimeType: 'application/zip', UTI: 'public.zip-archive' });
  },
  async remove(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
};

export async function saveExportBundle(
  id: string,
  files: readonly string[],
  localDate: string,
  deps: BundleDeps = deviceDeps,
): Promise<string> {
  const names = ['manifest.json', ...files];
  if (names.some((name) => !SAFE_NAME.test(name))) throw new Error('Unexpected export file name');
  const name = bundleFileName(localDate);
  const entries: Record<string, Uint8Array> = {};
  for (const file of names) {
    const { content } = await deps.readFile(id, file);
    entries[file] = strToU8(JSON.stringify(content, null, 2));
  }
  const uri = await deps.write(name, zipSync(entries));
  try {
    await deps.share(uri);
  } finally {
    await deps.remove(uri).catch(() => undefined);
  }
  return name;
}
