import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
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
 * I-05's data: the member's photos, the quota and a URL per image. The app keeps no copy of the list or the URLs, so with
 * no connection the screen says so instead of showing stale images. Loading first retries any purge an earlier delete
 * left. URLs are signed again every 240 s and when the app comes back to the foreground (a timer does not run in the
 * background); a URL that fails to re-sign keeps its last one until the next round.
 */
export function usePhotos(client: PhotoClient) {
  const [state, setState] = useState<PhotosState>({ status: 'loading' });
  const [urls, setUrls] = useState<Readonly<Record<string, string>>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    client
      .purgePending()
      .catch(() => undefined)
      .then(() => client.load())
      .then(async (photos) => ({ photos, usage: await client.usage().catch(() => null) }))
      .then(
        ({ photos, usage }) => {
          if (active) setState({ status: 'ready', photos, usage });
        },
        (error: unknown) => {
          if (active) setState({ status: isOffline(error) ? 'offline' : 'error' });
        },
      );
    return () => {
      active = false;
    };
  }, [client, attempt]);

  const photos = state.status === 'ready' ? state.photos : null;
  useEffect(() => {
    if (!photos?.length) return;
    let active = true;
    const sign = () =>
      Promise.all(
        photos.map(
          async (p) => [p.assetId, await client.url(p.assetId).catch(() => null)] as const,
        ),
      ).then((signed) => {
        if (!active) return;
        setUrls((previous) =>
          Object.fromEntries(
            signed
              .map(([assetId, url]) => [assetId, url ?? previous[assetId] ?? null] as const)
              .filter((entry): entry is readonly [string, string] => entry[1] !== null),
          ),
        );
      });
    void sign();
    const timer = setInterval(() => void sign(), URL_REFRESH_MS);
    const resumed = AppState.addEventListener('change', (next) => {
      if (next === 'active') void sign();
    });
    return () => {
      active = false;
      clearInterval(timer);
      resumed.remove();
    };
  }, [photos, client]);

  /** Loads again; the list on screen stays while it does. */
  const reload = useCallback(() => {
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    setAttempt((n) => n + 1);
  }, []);

  return { state, urls, reload };
}
