import { useRef, useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import {
  PhotoError,
  type PhotoClient,
  type PhotoDraft,
  type PhotoFile,
  type PhotoView,
} from '@/data/photos';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, DateField, Field, Sheet } from '@/ui';
import { OLDEST_DATE } from './RangePicker';
import type { PhotoPicker } from './photo-picker';
import { photoDateProblem, photoErrorCopy, storageText, viewName } from './photo-text';

const VIEWS: readonly PhotoView[] = ['front', 'side', 'back', 'custom'];
const isExpired = (error: unknown) => error instanceof PhotoError && error.code === 'expired';
type Ids = Pick<PhotoDraft, 'photoId' | 'intentId' | 'saveId'>;
const newIds = (): Ids => ({
  photoId: Crypto.randomUUID(),
  intentId: Crypto.randomUUID(),
  saveId: Crypto.randomUUID(),
});

/**
 * I-05 add: choose a photo (stripped of metadata on the phone), its date and view, then upload it privately. The draft's
 * ids are made when a file is chosen. The first Save freezes the draft (ids and details) and every retry resends it as it
 * was, so a lost reply never stores the photo twice or reuses an id with other details; the details unlock on a new pick.
 * Only a reservation that ran out gets a new intent id, once (the photo was never saved, so its other ids stay).
 */
export function PhotoAddSheet({
  visible,
  client,
  picker,
  onDismiss,
  onSaved,
}: {
  visible: boolean;
  client: PhotoClient;
  picker: PhotoPicker;
  onDismiss: () => void;
  onSaved: () => void;
}) {
  const { theme } = useTheme();
  const { profile } = useMember();
  const [file, setFile] = useState<PhotoFile | null>(null);
  const today = localDateAt(new Date(), profile.timezone);
  const [takenOn, setTakenOn] = useState(today);
  const [view, setView] = useState<PhotoView>('front');
  const [label, setLabel] = useState('');
  const [caption, setCaption] = useState('');
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = useRef<Ids | null>(null);
  const [pending, setPending] = useState<PhotoDraft | null>(null);
  const locked = pending !== null;

  async function choose() {
    setProblem(null);
    try {
      const picked = await picker.pick();
      if (!picked) return;
      ids.current = newIds();
      setPending(null);
      setFile(picked);
    } catch (error) {
      setFile(null);
      setProblem(photoErrorCopy(error));
    }
  }

  function check(): CopyKey | null {
    if (!file || !ids.current) return 'photosErrNoFile';
    const dated = photoDateProblem(takenOn, today);
    if (dated) return dated;
    if (view === 'custom' && (label.trim() === '' || label.trim().length > 40))
      return 'photosErrLabel';
    if (caption.length > 500) return 'photosErrCaption';
    return null;
  }

  async function send(draft: PhotoDraft, photo: PhotoFile) {
    try {
      await client.upload(draft, photo, profile.id);
      return draft;
    } catch (error) {
      if (!isExpired(error)) throw error;
      const renewed = { ...draft, intentId: Crypto.randomUUID() };
      setPending(renewed);
      await client.upload(renewed, photo, profile.id);
      return renewed;
    }
  }

  async function save() {
    const refused = locked ? null : check();
    setProblem(refused);
    if (refused || !file || !ids.current || busy) return;
    const draft = pending ?? {
      ...ids.current,
      takenOn,
      view,
      label: label.trim(),
      caption,
    };
    setPending(draft);
    setBusy(true);
    try {
      await send(draft, file);
      ids.current = null;
      setPending(null);
      setFile(null);
      setCaption('');
      setLabel('');
      onSaved();
    } catch (error) {
      setProblem(photoErrorCopy(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      visible={visible}
      title={t('photosAdd')}
      closeLabel={t('cancel')}
      onDismiss={onDismiss}
      testID="photo-add"
    >
      <View style={{ gap: theme.spacing.md }}>
        <AppText tone="muted">{t('photosStripNote')}</AppText>
        <AppText variant="caption" tone="muted">
          {t('photosLimitNote')}
        </AppText>
        <AppButton
          label={t('photosPick')}
          icon="photo_camera"
          variant="secondary"
          onPress={() => void choose()}
        />
        {file && <AppText>{tf('photosPicked', { size: storageText(file.bytes.length) })}</AppText>}
        {locked && <AppText tone="muted">{t('photosLocked')}</AppText>}
        {pending ? (
          <View style={{ gap: theme.spacing.xs }}>
            <AppText variant="label">{t('photosDate')}</AppText>
            <AppText>{formatDate(pending.takenOn, 'long')}</AppText>
          </View>
        ) : (
          <DateField
            label={t('photosDate')}
            value={takenOn}
            onChange={setTakenOn}
            placeholder={t('datePick')}
            openYear={Number(today.slice(0, 4))}
            min={OLDEST_DATE}
            max={today}
          />
        )}
        <AppText variant="label">{t('photosView')}</AppText>
        <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
          {VIEWS.map((v) => (
            <Choice
              key={v}
              label={viewName(v)}
              selected={(pending?.view ?? view) === v}
              onPress={() => {
                if (!locked) setView(v);
              }}
            />
          ))}
        </View>
        {(pending?.view ?? view) === 'custom' && (
          <Field
            label={t('photosLabel')}
            value={pending?.label ?? label}
            onChangeText={setLabel}
            maxLength={40}
            editable={!locked}
          />
        )}
        <Field
          label={t('photosCaption')}
          value={pending?.caption ?? caption}
          onChangeText={setCaption}
          maxLength={500}
          multiline
          editable={!locked}
        />
        {problem && (
          <AppText tone="error" testID="photo-add-error" accessibilityLiveRegion="polite">
            {t(problem)}
          </AppText>
        )}
        <AppButton
          label={busy ? t('photosSaving') : t('photosSave')}
          loading={busy}
          onPress={() => void save()}
        />
      </View>
    </Sheet>
  );
}
