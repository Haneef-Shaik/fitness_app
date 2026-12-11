/** SC-6: a ready export becomes one zip of the manifest and every file, written on the phone and handed to the share sheet. */
import { strFromU8, unzipSync } from 'fflate';
import { bundleFileName, saveExportBundle, type BundleDeps } from '../export-bundle';
import { SettingsFailure } from '../account-api';

jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({}) }));

const ID = '00000000-0000-4000-8000-000000000001';

function deps(over: Partial<BundleDeps> = {}) {
  const written: { name: string; bytes: Uint8Array }[] = [];
  const shared: string[] = [];
  const base: BundleDeps = {
    readFile: jest.fn(async (_id: string, name: string) => ({
      name,
      content: name === 'manifest.json' ? { schemaVersion: 1 } : [{ id: name }],
      sha256: 'x',
    })),
    write: jest.fn(async (name: string, bytes: Uint8Array) => {
      written.push({ name, bytes });
      return `file:///cache/${name}`;
    }),
    share: jest.fn(async (uri: string) => {
      shared.push(uri);
    }),
    remove: jest.fn(async () => {}),
    ...over,
  };
  return { base, written, shared };
}

describe('saveExportBundle', () => {
  it('reads the manifest and every file once, zips them as JSON, writes and shares the zip', async () => {
    const { base, written, shared } = deps();
    const name = await saveExportBundle(
      ID,
      ['meals.json', 'body_entries.json'],
      '2026-12-12',
      base,
    );
    expect(name).toBe('fitlog-export-2026-12-12.zip');
    expect((base.readFile as jest.Mock).mock.calls.map(([, file]) => file)).toEqual([
      'manifest.json',
      'meals.json',
      'body_entries.json',
    ]);
    const files = unzipSync(written[0]!.bytes);
    expect(Object.keys(files).sort()).toEqual(['body_entries.json', 'manifest.json', 'meals.json']);
    expect(JSON.parse(strFromU8(files['meals.json']!))).toEqual([{ id: 'meals.json' }]);
    expect(JSON.parse(strFromU8(files['manifest.json']!))).toEqual({ schemaVersion: 1 });
    expect(shared).toEqual(['file:///cache/fitlog-export-2026-12-12.zip']);
  });

  it('deletes the plaintext zip from the phone once the share sheet is done', async () => {
    const { base } = deps();
    await saveExportBundle(ID, ['meals.json'], '2026-12-12', base);
    expect(base.remove).toHaveBeenCalledWith('file:///cache/fitlog-export-2026-12-12.zip');
    expect((base.remove as jest.Mock).mock.invocationCallOrder[0]).toBeGreaterThan(
      (base.share as jest.Mock).mock.invocationCallOrder[0]!,
    );
  });

  it('deletes the zip even when sharing fails, and reports the failure', async () => {
    const { base } = deps({
      share: jest.fn(async () => {
        throw new Error('No share target');
      }),
    });
    await expect(saveExportBundle(ID, ['meals.json'], '2026-12-12', base)).rejects.toThrow(
      'No share target',
    );
    expect(base.remove).toHaveBeenCalledWith('file:///cache/fitlog-export-2026-12-12.zip');
  });

  it('refuses a file name that could leave the zip root', async () => {
    const { base, written } = deps();
    await expect(saveExportBundle(ID, ['../escape.json'], '2026-12-12', base)).rejects.toThrow();
    expect(written).toEqual([]);
  });

  it('an expired export stops before anything is written', async () => {
    const { base, written } = deps({
      readFile: jest.fn(async () => {
        throw new SettingsFailure('expired');
      }),
    });
    await expect(saveExportBundle(ID, ['meals.json'], '2026-12-12', base)).rejects.toMatchObject({
      kind: 'expired',
    });
    expect(written).toEqual([]);
  });

  it('names the file by the local date only', () => {
    expect(bundleFileName('2026-12-12')).toBe('fitlog-export-2026-12-12.zip');
    expect(() => bundleFileName('../x')).toThrow();
  });
});
