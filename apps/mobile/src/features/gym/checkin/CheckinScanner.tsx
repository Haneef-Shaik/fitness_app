import { View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ShapeBadge, StatePanel } from '@/ui';

const SCAN_HEIGHT = 320;

/**
 * N-02: the camera that reads the gym's poster. The camera is asked for only after the screen says why, and for nothing else:
 * the app has no location permission and no microphone. With the camera off the screen says so and leaves the check-in without a
 * scan to its caller; it never blocks anything.
 */
export function CheckinScanner({ onScan }: { readonly onScan: (data: string) => void }) {
  const [permission, request] = useCameraPermissions();
  const { theme } = useTheme();
  if (permission === null) return <StatePanel kind="loading" title={t('checkinCameraLoading')} />;
  if (!permission.granted) {
    return (
      <Card tone="tonal" radius="hero">
        <ShapeBadge icon="photo_camera" shape="cookie12" tone="accent" />
        {permission.canAskAgain ? (
          <>
            <AppText variant="title" accessibilityRole="header">
              {t('checkinPrimerTitle')}
            </AppText>
            <AppText>{t('checkinPrimerBody')}</AppText>
            <AppButton
              label={t('checkinAllowCamera')}
              onPress={() => {
                void request();
              }}
            />
          </>
        ) : (
          <AppText>{t('checkinCameraOff')}</AppText>
        )}
      </Card>
    );
  }
  return (
    <View
      style={{
        height: SCAN_HEIGHT,
        borderRadius: theme.radius.hero,
        overflow: 'hidden',
        backgroundColor: theme.colors.surfaceHighest,
      }}
    >
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={(event) => onScan(event.data)}
        accessibilityLabel={t('checkinScanHint')}
      />
    </View>
  );
}
