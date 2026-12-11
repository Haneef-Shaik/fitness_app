import { useRef, useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import type { PhotoClient, PhotoDraft, PhotoFile, PhotoView } from '@/data/photos';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, Field, Sheet } from '@/ui';
import type { PhotoPicker } from './photo-picker';
import { photoErrorCopy, storageText, viewName } from './photo-text';

const VIEWS: readonly PhotoView[] = ['front', 'side', 'back', 'custom'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Ids = Pick<PhotoDraft, 'photoId' | 'intentId' | 'saveId'>;
const newIds = (): Ids => ({
  photoId: Crypto.randomUUID(),
  intentId: Crypto.randomUUID(),
  saveId: Crypto.randomUUID(),
});

/**
 * I-05 add: choose a photo (stripped of metadata on the phone), its date and view, then upload it privately. The draft's
 * ids are made when a file is chosen and kept for every retry of that file, so a lost reply never stores it twice.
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
  const [takenOn, setTakenOn] = useState(() => localDateAt(new Date(), profile.timezone));
  const [view, setView] = useState<PhotoView>('front');
  const [label, setLabel] = useState('');
  const [caption, setCaption] = useState('');
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = useRef<Ids | null>(null);

  async function choose() {
    setProblem(null);
    try {
      const picked = await picker.pick();
      if (!picked) return;
      ids.current = newIds();
      setFile(picked);
    } catch (error) {
      setFile(null);
      setProblem(photoErrorCopy(error));
    }
  }

  function check(): CopyKey | null {
    if (!file || !ids.current) return 'photosErrNoFile';
    if (!DATE.test(takenOn.trim())) return 'bodyErrDate';
    if (view === 'custom' && (label.trim() === '' || label.trim().length > 40))
      return 'photosErrLabel';
    if (caption.length > 500) return 'photosErrCaption';
    return null;
  }

  async function save() {
    const refused = check();
    setProblem(refused);
    if (refused || !file || !ids.current || busy) return;
    setBusy(true);
    try {
      await client.upload(
        { ...ids.current, takenOn: takenOn.trim(), view, label: label.trim(), caption },
        file,
        profile.id,
      );
      ids.current = null;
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
        <Field
          label={t('photosDate')}
          value={takenOn}
          onChangeText={setTakenOn}
          inputMode="numeric"
        />
        <AppText variant="label">{t('photosView')}</AppText>
        <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
          {VIEWS.map((v) => (
            <Choice key={v} label={viewName(v)} selected={view === v} onPress={() => setView(v)} />
          ))}
        </View>
        {view === 'custom' && (
          <Field label={t('photosLabel')} value={label} onChangeText={setLabel} maxLength={40} />
        )}
        <Field
          label={t('photosCaption')}
          value={caption}
          onChangeText={setCaption}
          maxLength={500}
          multiline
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
