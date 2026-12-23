import { useRef, useState } from 'react';
import { View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';

/** H-09: the camera. Without permission it says so and the photo picker on the screen still works. */
export function MealCamera({ onTaken }: { onTaken: (uri: string) => void }) {
  const [permission, request] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { theme } = useTheme();
  if (!permission?.granted) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        {permission !== null && <AppText tone="muted">{t('foodAiCameraOff')}</AppText>}
        {permission?.canAskAgain !== false && (
          <AppButton label={t('foodAiCameraAllow')} onPress={() => void request()} />
        )}
      </View>
    );
  }
  async function take() {
    setBusy(true);
    setFailed(false);
    try {
      const shot = await camera.current?.takePictureAsync({ quality: 0.9, exif: false });
      if (shot) onTaken(shot.uri);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View
        accessible
        accessibilityLabel={t('foodAiPhotoCamera')}
        style={{ aspectRatio: 3 / 4, borderRadius: theme.radius.card, overflow: 'hidden' }}
      >
        <CameraView ref={camera} style={{ flex: 1 }} facing="back" />
      </View>
      {failed && (
        <AppText tone="error" accessibilityRole="alert">
          {t('foodAiPhotoUnreadable')}
        </AppText>
      )}
      <AppButton label={t('foodAiPhotoTake')} loading={busy} onPress={() => void take()} />
    </View>
  );
}
