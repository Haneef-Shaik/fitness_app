import { useMemo, useRef, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useMember } from '@/data/MemberProvider';
import { photoClient, nativePhotoPort, type PhotoClient, type ProgressPhoto } from '@/data/photos';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Dialog, Header, Icon, Screen, StatePanel } from '@/ui';
import { nativePhotoPicker } from './native-photo-picker';
import { PhotoAddSheet } from './PhotoAddSheet';
import type { PhotoPicker } from './photo-picker';
import { photoErrorCopy, photoTile, usageText } from './photo-text';
import { usePhotos } from './use-photos';

/**
 * I-05 progress photos (PRD 11.1, 19.2 I): the member's private, dated photos from the MB-6 photo server, a side-by-side
 * compare of two dates, add (stripped of metadata on the phone, within the AC44 allowance) and delete. Photos are never
 * shared with a gym and are not kept on the phone, so with no connection the screen says so. No sample photos are shown.
 */
export function PhotosScreen({
  client: given,
  picker = nativePhotoPicker,
}: {
  client?: PhotoClient;
  picker?: PhotoPicker;
}) {
  const client = useMemo(() => given ?? photoClient(nativePhotoPort()), [given]);
  const { state, urls, reload } = usePhotos(client);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [adding, setAdding] = useState(false);
  const photos = state.status === 'ready' ? state.photos : [];
  const picked = photos.filter((p) => chosen.includes(p.assetId));

  if (comparing && picked.length === 2)
    return (
      <PhotoCompare
        photos={[...picked].sort((a, b) => a.takenOn.localeCompare(b.takenOn))}
        urls={urls}
        onDone={() => setComparing(false)}
      />
    );

  const toggle = (assetId: string) =>
    setChosen((now) =>
      now.includes(assetId) ? now.filter((id) => id !== assetId) : [...now, assetId].slice(-2),
    );

  return (
    <Screen>
      <Header
        title={t('photosTitle')}
        back
        {...(state.status === 'ready'
          ? { action: t('photosAdd'), onAction: () => setAdding(true) }
          : {})}
      />
      <PrivacyNote />
      {state.status === 'loading' && <StatePanel kind="loading" title={t('photosLoading')} />}
      {state.status === 'offline' && (
        <StatePanel
          kind="error"
          icon="cloud_off"
          announce={false}
          title={t('photosOfflineTitle')}
          body={t('photosOfflineBody')}
          action={{ label: t('retry'), onPress: reload }}
        />
      )}
      {state.status === 'error' && (
        <StatePanel
          kind="error"
          title={t('photosLoadFailed')}
          body={t('photosLoadFailedBody')}
          action={{ label: t('retry'), onPress: reload }}
        />
      )}
      {state.status === 'ready' && state.usage && (
        <AppText variant="caption" tone="muted" testID="photo-usage">
          {usageText(state.usage)}
        </AppText>
      )}
      {state.status === 'ready' && photos.length === 0 && (
        <StatePanel
          kind="empty"
          icon="photo_camera"
          title={t('photosEmpty')}
          body={t('photosEmptyBody')}
          action={{ label: t('photosAdd'), onPress: () => setAdding(true) }}
        />
      )}
      {photos.length > 0 && (
        <>
          <AppText tone="muted">{t('photosSelectHint')}</AppText>
          <PhotoGrid photos={photos} urls={urls} chosen={chosen} onToggle={toggle} />
          {picked.length === 2 && (
            <AppButton label={t('photosCompare')} onPress={() => setComparing(true)} />
          )}
          {picked.length === 1 && (
            <DeletePhoto
              key={picked[0]!.id}
              photo={picked[0]!}
              client={client}
              onDeleted={() => {
                setChosen([]);
                reload();
              }}
            />
          )}
        </>
      )}
      <PhotoAddSheet
        visible={adding}
        client={client}
        picker={picker}
        onDismiss={() => setAdding(false)}
        onSaved={() => {
          setAdding(false);
          reload();
        }}
      />
    </Screen>
  );
}

function PrivacyNote() {
  const { theme } = useTheme();
  return (
    <Card>
      <View style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'center' }}>
        <Icon name="lock" role="onSurfaceVariant" size={theme.dimensions.icon} />
        <View style={{ flex: 1, gap: theme.spacing.xs }}>
          <AppText variant="titleMedium">{t('photosPrivate')}</AppText>
          <AppText variant="bodyMedium" tone="muted">
            {t('photosPrivateBody')}
          </AppText>
        </View>
      </View>
    </Card>
  );
}

/** One image from its signed URL; a placeholder while it is being signed. */
function PhotoImage({ photo, url }: { photo: ProgressPhoto; url: string | undefined }) {
  const { theme } = useTheme();
  const label = tf('photoImageLabel', { tile: photoTile(photo) });
  return url ? (
    <Image
      source={{ uri: url }}
      accessibilityLabel={label}
      accessibilityIgnoresInvertColors
      resizeMode="cover"
      style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: theme.radius.md }}
    />
  ) : (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        width: '100%',
        aspectRatio: 3 / 4,
        borderRadius: theme.radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceHigh,
      }}
    >
      <Icon name="person" role="onSurfaceVariant" />
    </View>
  );
}

function PhotoGrid({
  photos,
  urls,
  chosen,
  onToggle,
}: {
  photos: readonly ProgressPhoto[];
  urls: Readonly<Record<string, string>>;
  chosen: readonly string[];
  onToggle: (assetId: string) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
      {photos.map((photo) => {
        const selected = chosen.includes(photo.assetId);
        return (
          <Pressable
            key={photo.id}
            testID={`photo-tile-${photo.assetId}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            onPress={() => onToggle(photo.assetId)}
            style={{
              width: '47%',
              gap: theme.spacing.sm,
              padding: theme.spacing.sm,
              borderRadius: theme.radius.lg,
              borderWidth: 3,
              borderColor: selected ? theme.colors.primary : 'transparent',
              backgroundColor: theme.colors.surfaceContainer,
            }}
          >
            <PhotoImage photo={photo} url={urls[photo.assetId]} />
            <AppText variant="bodyMedium">{photoTile(photo)}</AppText>
            {!!photo.caption && (
              <AppText variant="caption" tone="muted" numberOfLines={2}>
                {photo.caption}
              </AppText>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

function PhotoCompare({
  photos,
  urls,
  onDone,
}: {
  photos: readonly ProgressPhoto[];
  urls: Readonly<Record<string, string>>;
  onDone: () => void;
}) {
  const { theme } = useTheme();
  const [first, second] = photos as [ProgressPhoto, ProgressPhoto];
  return (
    <Screen>
      <Header title={t('photosCompareTitle')} />
      <AppText testID="photo-compare-text">
        {tf('photosCompareText', { first: photoTile(first), second: photoTile(second) })}
      </AppText>
      <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
        {[first, second].map((photo) => (
          <View key={photo.id} style={{ flex: 1, gap: theme.spacing.sm }}>
            <PhotoImage photo={photo} url={urls[photo.assetId]} />
            <AppText variant="bodyMedium">{photoTile(photo)}</AppText>
          </View>
        ))}
      </View>
      <AppButton label={t('photosCompareDone')} variant="secondary" onPress={onDone} />
    </Screen>
  );
}

/** Delete one photo after a confirm. One operation id per intended delete, reused if the member retries. */
function DeletePhoto({
  photo,
  client,
  onDeleted,
}: {
  photo: ProgressPhoto;
  client: PhotoClient;
  onDeleted: () => void;
}) {
  const { profile } = useMember();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const intent = useRef<{ key: string; id: string } | null>(null);
  async function remove() {
    const key = `${photo.id}:${photo.revision}`;
    if (intent.current?.key !== key) intent.current = { key, id: Crypto.randomUUID() };
    setBusy(true);
    setProblem(null);
    try {
      await client.remove(photo, profile.id, intent.current.id);
      intent.current = null;
      onDeleted();
    } catch (error) {
      setProblem(
        photoErrorCopy(error) === 'photosErrOffline'
          ? 'connectionActionFailed'
          : photoErrorCopy(error),
      );
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  return (
    <>
      <AppButton
        label={t('photosDelete')}
        icon="delete"
        variant="outline"
        loading={busy}
        onPress={() => setConfirm(true)}
      />
      {problem && (
        <AppText tone="error" testID="photo-delete-error" accessibilityLiveRegion="polite">
          {t(problem)}
        </AppText>
      )}
      <Dialog
        visible={confirm}
        title={t('photosDeleteTitle')}
        message={t('photosDeleteBody')}
        confirmLabel={t('photosDeleteConfirm')}
        cancelLabel={t('cancel')}
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
        testID="photo-delete-dialog"
      />
    </>
  );
}
