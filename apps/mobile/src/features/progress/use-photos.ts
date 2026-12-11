import { useCallback, useEffect, useRef, useState } from 'react';
import { PhotoError, type ImageUsage, type PhotoClient, type ProgressPhoto } from '@/data/photos';

/** Signed download URLs live 300 s; they are signed again before that, and only ever kept in memory. */
export const URL_REFRESH_MS = 240_000;

export type PhotosState =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error' }
  | { status: 'ready'; photos: readonly ProgressPhoto[]; usage: ImageUsage | null };

const isOffline = (error: unknown) => error instanceof PhotoError && error.code === 'offline';

/**
 * I-05's data: the member's photos, the quota and a URL per image. Photos are not kept on the phone, so with no
 * connection the screen says so instead of showing stale images. Loading first retries any purge an earlier delete left.
 */
export function usePhotos(client: PhotoClient) {
  const [state, setState] = useState<PhotosState>({ status: 'loading' });
  const [urls, setUrls] = useState<Readonly<Record<string, string>>>({});
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const sign = useCallback(
    async (photos: readonly ProgressPhoto[]) => {
      const signed = await Promise.all(
        photos.map(
          async (p) => [p.assetId, await client.url(p.assetId).catch(() => null)] as const,
        ),
      );
      if (!alive.current) return;
      setUrls(
        Object.fromEntries(
          signed.filter((entry): entry is readonly [string, string] => entry[1] !== null),
        ),
      );
    },
    [client],
  );

  const reload = useCallback(async () => {
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    await client.purgePending().catch(() => undefined);
    try {
      const photos = await client.load();
      const usage = await client.usage().catch(() => null);
      if (!alive.current) return;
      setState({ status: 'ready', photos, usage });
      await sign(photos);
    } catch (error) {
      if (alive.current) setState({ status: isOffline(error) ? 'offline' : 'error' });
    }
  }, [client, sign]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const photos = state.status === 'ready' ? state.photos : null;
  useEffect(() => {
    if (!photos?.length) return;
    const timer = setInterval(() => void sign(photos), URL_REFRESH_MS);
    return () => clearInterval(timer);
  }, [photos, sign]);

  return { state, urls, reload };
}
