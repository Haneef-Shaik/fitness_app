import { GYM_IMPORT_BYTES_MAX } from '@fitlog/domain';
import { pickImportFile, type FileHandle, type PickerDeps } from '../pick-import-file';
import { utf8 } from './fixtures';

const CSV = 'name,phone\nAsha Rao,9876543210\nRavi Kumar,9876543211';

interface Setup {
  readonly deps: PickerDeps;
  readonly handle: jest.Mocked<FileHandle>;
  readonly open: jest.Mock;
}

function setup(
  options: {
    asset?: { uri: string; name: string; size?: number } | null | 'throws';
    handle?: Partial<FileHandle>;
    temporary?: boolean;
  } = {},
): Setup {
  const handle: jest.Mocked<FileHandle> = {
    exists: true,
    size: CSV.length,
    bytes: jest.fn(async () => utf8(CSV)),
    delete: jest.fn(),
    ...options.handle,
  } as jest.Mocked<FileHandle>;
  const open = jest.fn(() => handle);
  const asset =
    options.asset === undefined
      ? { uri: 'file:///cache/m.csv', name: 'm.csv', size: CSV.length }
      : options.asset;
  const deps: PickerDeps = {
    pick: jest.fn(async () => {
      if (asset === 'throws') throw new Error('no picker');
      return asset;
    }),
    open,
    isTemporary: () => options.temporary ?? false,
  };
  return { deps, handle, open };
}

describe('pickImportFile', () => {
  test('a cancelled picker is not an error and reads nothing', async () => {
    const { deps, open } = setup({ asset: null });
    expect(await pickImportFile(deps)).toEqual({ kind: 'cancelled' });
    expect(open).not.toHaveBeenCalled();
  });

  test('reads the chosen file and returns its rows', async () => {
    const { deps } = setup();
    const outcome = await pickImportFile(deps);
    expect(outcome).toMatchObject({ kind: 'read', name: 'm.csv' });
    if (outcome.kind !== 'read' || !outcome.result.ok) throw new Error('expected rows');
    expect(outcome.result.rows.map((r) => r.name)).toEqual(['Asha Rao', 'Ravi Kumar']);
  });

  test('a file that the picker reports as over 10 MB is refused without reading a byte', async () => {
    const { deps, handle, open } = setup({
      asset: { uri: 'content://x/1', name: 'big.csv', size: GYM_IMPORT_BYTES_MAX + 1 },
    });
    expect(await pickImportFile(deps)).toEqual({
      kind: 'read',
      name: 'big.csv',
      result: { ok: false, problem: 'tooLarge' },
    });
    expect(handle.bytes).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  test('with no size from the picker, the file’s own size decides before it is read', async () => {
    const { deps, handle } = setup({
      asset: { uri: 'content://x/1', name: 'big.csv' },
      handle: { size: GYM_IMPORT_BYTES_MAX + 1 },
    });
    const outcome = await pickImportFile(deps);
    expect(outcome).toMatchObject({ result: { ok: false, problem: 'tooLarge' } });
    expect(handle.bytes).not.toHaveBeenCalled();
  });

  test('a type that cannot be read is refused by its name, without reading it', async () => {
    const { deps, handle } = setup({ asset: { uri: 'file:///c/a.xls', name: 'a.xls', size: 9 } });
    expect(await pickImportFile(deps)).toMatchObject({
      result: { ok: false, problem: 'unsupportedType' },
    });
    expect(handle.bytes).not.toHaveBeenCalled();
  });

  test('a file that vanished between choosing and reading is its own refusal', async () => {
    const gone = setup({ handle: { exists: false } });
    expect(await pickImportFile(gone.deps)).toMatchObject({
      result: { ok: false, problem: 'missing' },
    });
    const failing = setup({
      handle: {
        bytes: jest.fn(async () => {
          throw new Error('ENOENT');
        }),
      },
    });
    expect(await pickImportFile(failing.deps)).toMatchObject({
      result: { ok: false, problem: 'missing' },
    });
  });

  test('a picker that fails is unreadable, not a crash', async () => {
    const { deps } = setup({ asset: 'throws' });
    expect(await pickImportFile(deps)).toEqual({
      kind: 'read',
      name: '',
      result: { ok: false, problem: 'unreadable' },
    });
  });

  test('an empty file is refused as empty', async () => {
    const { deps } = setup({
      asset: { uri: 'file:///c/e.csv', name: 'e.csv', size: 0 },
      handle: { size: 0, bytes: jest.fn(async () => new Uint8Array()) },
    });
    expect(await pickImportFile(deps)).toMatchObject({ result: { ok: false, problem: 'empty' } });
  });

  describe('the temporary copy', () => {
    test('is deleted after a successful read', async () => {
      const { deps, handle } = setup({ temporary: true });
      await pickImportFile(deps);
      expect(handle.delete).toHaveBeenCalledTimes(1);
    });

    test('is deleted when the file is refused, when the read fails and when it is too large', async () => {
      const refused = setup({
        temporary: true,
        asset: { uri: 'file:///c/a.xls', name: 'a.xls', size: 1 },
      });
      await pickImportFile(refused.deps);
      expect(refused.handle.delete).toHaveBeenCalledTimes(1);

      const failing = setup({
        temporary: true,
        handle: {
          bytes: jest.fn(async () => {
            throw new Error('io');
          }),
        },
      });
      await pickImportFile(failing.deps);
      expect(failing.handle.delete).toHaveBeenCalledTimes(1);

      const big = setup({
        temporary: true,
        asset: { uri: 'file:///c/b.csv', name: 'b.csv', size: GYM_IMPORT_BYTES_MAX + 1 },
      });
      await pickImportFile(big.deps);
      expect(big.handle.delete).toHaveBeenCalledTimes(1);
    });

    test('the owner’s own file is never deleted', async () => {
      const { deps, handle } = setup({ temporary: false });
      await pickImportFile(deps);
      expect(handle.delete).not.toHaveBeenCalled();
    });

    test('a failed delete does not change the result', async () => {
      const { deps } = setup({
        temporary: true,
        handle: {
          delete: jest.fn(() => {
            throw new Error('busy');
          }),
        },
      });
      expect(await pickImportFile(deps)).toMatchObject({ kind: 'read', result: { ok: true } });
    });
  });

  describe('size at the limit, and no way to know the size', () => {
    test('a file of exactly the limit is read, one byte more is refused (by the picker and by the file)', async () => {
      const picker = setup({
        asset: { uri: 'content://x/1', name: 'edge.csv', size: GYM_IMPORT_BYTES_MAX },
      });
      expect(await pickImportFile(picker.deps)).toMatchObject({ result: { ok: true } });
      expect(picker.handle.bytes).toHaveBeenCalledTimes(1);

      const file = setup({
        asset: { uri: 'content://x/1', name: 'edge.csv' },
        handle: { size: GYM_IMPORT_BYTES_MAX },
      });
      expect(await pickImportFile(file.deps)).toMatchObject({ result: { ok: true } });
      expect(file.handle.bytes).toHaveBeenCalledTimes(1);
    });

    test('a file whose size neither the picker nor the file system can tell is refused unread', async () => {
      const { deps, handle } = setup({
        asset: { uri: 'content://x/1', name: 'huge.csv' },
        handle: { size: 0 },
      });
      expect(await pickImportFile(deps)).toEqual({
        kind: 'read',
        name: 'huge.csv',
        result: { ok: false, problem: 'unreadable' },
      });
      expect(handle.bytes).not.toHaveBeenCalled();
    });
  });

  describe('a file system that throws', () => {
    const boom = () => {
      throw new Error('Asha Rao 9876543210');
    };

    test('opening the file fails: unreadable, not an unhandled error', async () => {
      const { deps } = setup();
      const failing: PickerDeps = { ...deps, open: boom };
      expect(await pickImportFile(failing)).toMatchObject({
        kind: 'read',
        result: { ok: false, problem: 'unreadable' },
      });
    });

    test.each(['exists', 'size'] as const)(
      'reading its %s fails: unreadable, and a temporary copy is still deleted',
      async (property) => {
        // With no size from the picker, the file's own size is read as well.
        const { deps, handle } = setup({
          temporary: true,
          asset: { uri: 'file:///cache/m.csv', name: 'm.csv' },
        });
        Object.defineProperty(handle, property, { get: boom });
        expect(await pickImportFile(deps)).toMatchObject({
          result: { ok: false, problem: 'unreadable' },
        });
        expect(handle.delete).toHaveBeenCalledTimes(1);
      },
    );
  });

  test('a temporary copy is deleted when the file is missing and when it is refused by name', async () => {
    const missing = setup({ temporary: true, handle: { exists: false } });
    await pickImportFile(missing.deps);
    expect(missing.handle.delete).toHaveBeenCalledTimes(1);
    const named = setup({
      temporary: true,
      asset: { uri: 'file:///c/a.docx', name: 'a.docx', size: 1 },
    });
    await pickImportFile(named.deps);
    expect(named.handle.delete).toHaveBeenCalledTimes(1);
  });

  test('nothing from the file reaches the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      await pickImportFile(setup({ temporary: true }).deps);
      await pickImportFile(
        setup({
          handle: {
            bytes: jest.fn(async () => {
              throw new Error('Asha Rao 9876543210');
            }),
          },
        }).deps,
      );
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
