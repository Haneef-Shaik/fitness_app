/**
 * SC-3 I-05: the progress photo client (MB-6 server: progress_photos, upload_intent_v1, personal-image-url-v1, photo.save and
 * photo.delete). A fake port plays the server, so each test pins what the phone sends and in which order.
 */
import { isDuplicate, photoClient, PhotoError, type PhotoPort } from '../photos';

const OWNER = '10000000-0000-4000-8000-000000000001';
const ASSET = '30000000-0000-4000-8000-000000000001';
const PHOTO = '40000000-0000-4000-8000-000000000001';
const BASE = 'http://10.0.2.2:58921';
const row = (over: Record<string, unknown> = {}) => ({
  id: PHOTO,
  owner_id: OWNER,
  asset_id: ASSET,
  thumbnail_asset_id: null,
  taken_on: '2026-12-01',
  view: 'front',
  label: '',
  caption: 'Week 1',
  revision: 1,
  created_at: '2026-12-01T05:00:00Z',
  updated_at: '2026-12-01T05:00:00Z',
  deleted_at: null,
  ...over,
});
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
const draft = {
  photoId: PHOTO,
  intentId: '50000000-0000-4000-8000-000000000001',
  saveId: '60000000-0000-4000-8000-000000000001',
  takenOn: '2026-12-05',
  view: 'front' as const,
  label: '',
  caption: '',
};
const failure = (code: string, hint?: string) =>
  Object.assign(new Error('server words'), { code, hint });

function fakePort(over: Partial<PhotoPort> = {}) {
  const calls: string[] = [];
  const port: PhotoPort = {
    baseUrl: BASE,
    photos: jest.fn(async () => [row()]),
    deletingAssets: jest.fn(async () => []),
    rpc: jest.fn(async (name: string) => {
      calls.push(name);
      if (name === 'image_usage_v1')
        return {
          bytes: 2_000_000,
          assets: 1,
          openIntents: 0,
          limitBytes: 1073741824,
          limitAssets: 2000,
        };
      return { assetId: ASSET, objectPath: `${OWNER}/${ASSET}`, status: 'reserved' };
    }),
    edge: jest.fn(async (action: string) => {
      calls.push(`edge:${action}`);
      if (action === 'upload')
        return {
          signedPath: `/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=t`,
        };
      if (action === 'download')
        return {
          signedPath: `/storage/v1/object/sign/personal-images/${OWNER}/${ASSET}?token=d`,
          expiresIn: 300,
        };
      if (action === 'finalize') return { assetId: ASSET, status: 'active', cleanup: false };
      return { assetId: ASSET };
    }),
    put: jest.fn(async () => {
      calls.push('put');
      return 'stored' as const;
    }),
    send: jest.fn(async (op: { kind: string }) => {
      calls.push(op.kind);
      return {};
    }),
    ...over,
  };
  return { port, calls };
}

describe('photo reads', () => {
  it('lists live photos newest first, parsed', async () => {
    const { port } = fakePort({
      photos: jest.fn(async () => [
        row({ id: '40000000-0000-4000-8000-000000000002', taken_on: '2026-11-01' }),
        row(),
      ]),
    });
    const list = await photoClient(port).load();
    expect(list.map((p) => p.takenOn)).toEqual(['2026-12-01', '2026-11-01']);
    expect(list[0]).toMatchObject({
      id: PHOTO,
      assetId: ASSET,
      view: 'front',
      caption: 'Week 1',
      revision: 1,
    });
  });

  it('calls a lost connection offline when listing', async () => {
    const { port } = fakePort({
      photos: jest.fn(async () => Promise.reject(new TypeError('Network request failed'))),
    });
    await expect(photoClient(port).load()).rejects.toMatchObject({ code: 'offline' });
  });

  it('throws on a row that is not a photo, never shows it', async () => {
    const { port } = fakePort({ photos: jest.fn(async () => [{ id: 'x' }]) });
    await expect(photoClient(port).load()).rejects.toThrow();
  });

  it('reads the quota as stored bytes and photos against the limits (AC44)', async () => {
    const { port } = fakePort();
    await expect(photoClient(port).usage()).resolves.toEqual({
      bytes: 2_000_000,
      assets: 1,
      limitBytes: 1073741824,
      limitAssets: 2000,
    });
  });

  it('signs a download through the Edge function and returns a full URL on the backend', async () => {
    const { port } = fakePort();
    await expect(photoClient(port).url(ASSET)).resolves.toBe(
      `${BASE}/storage/v1/object/sign/personal-images/${OWNER}/${ASSET}?token=d`,
    );
    expect(port.edge).toHaveBeenCalledWith('download', ASSET);
  });

  it('refuses a signed path that is not a personal image on this backend', async () => {
    const { port } = fakePort({
      edge: jest.fn(async () => ({ signedPath: 'https://evil.example/x.jpg' })),
    });
    await expect(photoClient(port).url(ASSET)).rejects.toMatchObject({ code: 'failed' });
  });

  it.each([
    // Prefixed with the backend URL this would make evil.example the host (userinfo@host).
    [`@evil.example/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=x`],
    // Another bucket on the right backend.
    [`/storage/v1/object/upload/sign/public-images/${OWNER}/${ASSET}?token=x`],
    // Anything after the token.
    [`/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=x y`],
  ])(
    'never sends photo bytes to a signed path that leaves the private bucket: %s',
    async (path) => {
      const { port } = fakePort({
        edge: jest.fn(async (action: string) =>
          action === 'upload' ? { signedPath: path } : { assetId: ASSET, status: 'active' },
        ),
      });
      await expect(
        photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
      ).rejects.toMatchObject({ code: 'failed' });
      expect(port.put).not.toHaveBeenCalled();
      expect(port.send).not.toHaveBeenCalled();
    },
  );
});

describe('photo upload', () => {
  it('reserves, uploads to the one key, finalizes and only then saves the photo', async () => {
    const { port, calls } = fakePort();
    await photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER);
    expect(calls).toEqual([
      'upload_intent_v1',
      'edge:upload',
      'put',
      'edge:finalize',
      'photo.save',
    ]);
    expect(port.rpc).toHaveBeenCalledWith('upload_intent_v1', {
      p_operation_id: draft.intentId,
      p_bytes: 4,
      p_content_type: 'image/jpeg',
      p_purpose: 'progress_photo',
      p_variant: 'original',
    });
    expect(port.put).toHaveBeenCalledWith(
      `${BASE}/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=t`,
      jpeg,
      'image/jpeg',
    );
    const op = jest.mocked(port.send).mock.calls[0]![0];
    expect(op).toMatchObject({
      id: draft.saveId,
      ownerId: OWNER,
      entityId: PHOTO,
      kind: 'photo.save',
      baseRevision: 0,
      payload: { assetId: ASSET, takenOn: '2026-12-05', view: 'front', label: '', caption: '' },
    });
  });

  it('a retry after the upload finished skips straight to saving, with the same ids', async () => {
    const { port, calls } = fakePort({
      rpc: jest.fn(async () => ({ assetId: ASSET, status: 'active' })),
    });
    await photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER);
    expect(calls).toEqual(['photo.save']);
    expect(jest.mocked(port.send).mock.calls[0]![0]).toMatchObject({ id: draft.saveId });
  });

  it('never saves a photo whose file the server rejected', async () => {
    const { port } = fakePort({
      edge: jest.fn(async (action: string) =>
        action === 'finalize'
          ? { assetId: ASSET, status: 'rejected', cleanup: true }
          : {
              signedPath: `/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=t`,
            },
      ),
    });
    await expect(
      photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
    ).rejects.toMatchObject({ code: 'rejected' });
    expect(port.send).not.toHaveBeenCalled();
  });

  it.each([
    ['PT413', 'PAYLOAD_TOO_LARGE', 'too_large'],
    ['PT409', 'STORAGE_LIMIT_REACHED', 'storage_full'],
    ['PT429', 'QUOTA_EXCEEDED', 'busy'],
  ])(
    'maps a %s reservation refusal to %s copy, never the server text',
    async (code, hint, expected) => {
      const { port } = fakePort({ rpc: jest.fn(async () => Promise.reject(failure(code, hint))) });
      const error = await photoClient(port)
        .upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PhotoError);
      expect(error).toMatchObject({ code: expected });
      expect(String((error as Error).message)).not.toContain('server words');
      expect(port.put).not.toHaveBeenCalled();
    },
  );

  it('a retry whose PUT already landed carries on to finalize and save (Storage says the key exists)', async () => {
    const { port, calls } = fakePort({
      put: jest.fn(async () => {
        calls.push('put');
        return 'exists' as const;
      }),
    });
    await photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER);
    expect(calls).toEqual([
      'upload_intent_v1',
      'edge:upload',
      'put',
      'edge:finalize',
      'photo.save',
    ]);
  });

  it('a reservation past its time is expired: nothing is sent or saved', async () => {
    const { port } = fakePort({
      rpc: jest.fn(async () => ({
        assetId: ASSET,
        status: 'reserved',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      })),
    });
    await expect(
      photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
    ).rejects.toMatchObject({ code: 'expired' });
    expect(port.edge).not.toHaveBeenCalled();
    expect(port.put).not.toHaveBeenCalled();
    expect(port.send).not.toHaveBeenCalled();
  });

  it('a reservation the server no longer signs (PT404) is expired, not a failure', async () => {
    const { port } = fakePort({
      edge: jest.fn(async () => Promise.reject(failure('PT404', 'NOT_FOUND'))),
    });
    await expect(
      photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
    ).rejects.toMatchObject({ code: 'expired' });
    expect(port.put).not.toHaveBeenCalled();
  });

  it('a finalize refused because the reservation ran out is expired, not a rejected file', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const { port } = fakePort({
      rpc: jest.fn(async () => ({ assetId: ASSET, status: 'reserved', expiresAt })),
      edge: jest.fn(async (action: string) => {
        if (action !== 'finalize')
          return {
            signedPath: `/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=t`,
          };
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse(expiresAt) + 1);
        return { assetId: ASSET, status: 'rejected', cleanup: true };
      }),
    });
    try {
      await expect(
        photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
      ).rejects.toMatchObject({ code: 'expired' });
    } finally {
      jest.restoreAllMocks();
    }
    expect(port.send).not.toHaveBeenCalled();
  });

  it.each(['reserved', 'deleting'])(
    'never saves when finalize answers %s instead of active',
    async (status) => {
      const { port } = fakePort({
        edge: jest.fn(async (action: string) =>
          action === 'finalize'
            ? { assetId: ASSET, status, cleanup: false }
            : {
                signedPath: `/storage/v1/object/upload/sign/personal-images/${OWNER}/${ASSET}?token=t`,
              },
        ),
      });
      await expect(
        photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
      ).rejects.toMatchObject({ code: 'rejected' });
      expect(port.send).not.toHaveBeenCalled();
    },
  );

  it.each(['rejected', 'deleting'])(
    'a replayed reservation that is %s never uploads or saves',
    async (status) => {
      const { port } = fakePort({ rpc: jest.fn(async () => ({ assetId: ASSET, status })) });
      await expect(
        photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
      ).rejects.toMatchObject({ code: 'rejected' });
      expect(port.put).not.toHaveBeenCalled();
      expect(port.send).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['PT409', undefined, 'storage_full'],
    ['', 'STORAGE_LIMIT_REACHED', 'storage_full'],
    ['PT413', undefined, 'too_large'],
    ['', 'QUOTA_EXCEEDED', 'busy'],
  ])('maps code %p or hint %p on its own to %s', async (code, hint, expected) => {
    const { port } = fakePort({ rpc: jest.fn(async () => Promise.reject(failure(code, hint))) });
    await expect(
      photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
    ).rejects.toMatchObject({ code: expected });
  });

  it('calls an Edge function that could not be reached offline', async () => {
    const unreachable = Object.assign(new Error('Failed to send a request to the Edge Function'), {
      name: 'FunctionsFetchError',
    });
    const { port } = fakePort({ edge: jest.fn(async () => Promise.reject(unreachable)) });
    await expect(photoClient(port).url(ASSET)).rejects.toMatchObject({ code: 'offline' });
  });

  it('accepts a file of exactly 5 MiB and reserves its size', async () => {
    const { port } = fakePort();
    await photoClient(port).upload(
      draft,
      { bytes: new Uint8Array(5_242_880), type: 'image/jpeg' },
      OWNER,
    );
    expect(port.rpc).toHaveBeenCalledWith(
      'upload_intent_v1',
      expect.objectContaining({ p_bytes: 5_242_880 }),
    );
  });

  it('refuses a file over 5 MiB before reserving anything', async () => {
    const { port } = fakePort();
    await expect(
      photoClient(port).upload(
        draft,
        { bytes: new Uint8Array(5_242_881), type: 'image/jpeg' },
        OWNER,
      ),
    ).rejects.toMatchObject({ code: 'too_large' });
    expect(port.rpc).not.toHaveBeenCalled();
  });

  it('calls a lost connection offline', async () => {
    const { port } = fakePort({
      put: jest.fn(async () => Promise.reject(new TypeError('Network request failed'))),
    });
    await expect(
      photoClient(port).upload(draft, { bytes: jpeg, type: 'image/jpeg' }, OWNER),
    ).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('photo delete', () => {
  it('deletes the photo at its revision, then purges its image so the space is released', async () => {
    const { port, calls } = fakePort({ deletingAssets: jest.fn(async () => [ASSET]) });
    await photoClient(port).remove(
      { id: PHOTO, revision: 3 },
      OWNER,
      '70000000-0000-4000-8000-000000000001',
    );
    expect(calls).toEqual(['photo.delete', 'edge:purge']);
    expect(jest.mocked(port.send).mock.calls[0]![0]).toMatchObject({
      kind: 'photo.delete',
      entityId: PHOTO,
      baseRevision: 3,
      id: '70000000-0000-4000-8000-000000000001',
    });
    expect(port.edge).toHaveBeenCalledWith('purge', ASSET);
  });

  it('a failed purge does not undo the delete; the next load purges again', async () => {
    const { port } = fakePort({
      deletingAssets: jest.fn(async () => [ASSET]),
      edge: jest.fn(async () => Promise.reject(failure('503', 'UNAVAILABLE'))),
    });
    await expect(
      photoClient(port).remove(
        { id: PHOTO, revision: 1 },
        OWNER,
        '70000000-0000-4000-8000-000000000002',
      ),
    ).resolves.toBeUndefined();
    await photoClient(port).purgePending();
    expect(port.edge).toHaveBeenCalledTimes(2);
  });

  it('says a photo changed elsewhere when the revision is stale', async () => {
    const { port } = fakePort({ send: jest.fn(async () => Promise.reject(failure('40001'))) });
    await expect(
      photoClient(port).remove(
        { id: PHOTO, revision: 1 },
        OWNER,
        '70000000-0000-4000-8000-000000000002',
      ),
    ).rejects.toMatchObject({
      code: 'changed',
    });
  });
});

describe('Storage duplicate answer', () => {
  const answer = (status: number, body: unknown) => ({
    status,
    json: async () => body,
  });
  it.each([
    [answer(409, null), true],
    [
      answer(400, {
        statusCode: '409',
        error: 'Duplicate',
        message: 'The resource already exists',
      }),
      true,
    ],
    [answer(400, { statusCode: '400', error: 'InvalidKey' }), false],
    [answer(403, { statusCode: '409' }), false],
    [answer(500, null), false],
  ])('%# tells a key that already holds the upload from a refusal', async (response, expected) => {
    await expect(isDuplicate(response)).resolves.toBe(expected);
  });
});
