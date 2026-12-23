import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ShapeBadge, StatePanel } from '@/ui';
import { readBarcode, type Barcode } from './barcode';

const HEIGHT = 340;
const FRAME = { width: '78%', height: '48%' } as const;
/** Packaged goods only: a QR code is never read here. */
const TYPES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];

/**
 * H-17's viewfinder. The camera is asked for only after the screen says why. It reports the first number that passes its
 * check digit, once: the scanner calls back many times a second while a pack is in view.
 */
export function ScanViewfinder({ onRead }: { readonly onRead: (barcode: Barcode) => void }) {
  const [permission, request, refresh] = useCameraPermissions();
  const { theme } = useTheme();
  const [settingsFailed, setSettingsFailed] = useState(false);
  const done = useRef(false);

  // The hook reads the permission once; a member who turned the camera on in Settings comes back to this same screen.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  if (permission === null) return <StatePanel kind="loading" title={t('barcodeCameraLoading')} />;
  if (!permission.granted) {
    return (
      <Card tone="tonal" radius="hero">
        <ShapeBadge icon="photo_camera" shape="cookie12" tone="accent" />
        {permission.canAskAgain ? (
          <>
            <AppText variant="title" accessibilityRole="header">
              {t('barcodePrimerTitle')}
            </AppText>
            <AppText>{t('barcodePrimerBody')}</AppText>
            <AppButton label={t('barcodeAllowCamera')} onPress={() => void request()} />
          </>
        ) : (
          <>
            <AppText>{t('barcodeCameraOff')}</AppText>
            <AppButton
              label={t('barcodeOpenSettings')}
              onPress={() => {
                void Linking.openSettings().catch(() => setSettingsFailed(true));
              }}
            />
            {settingsFailed && (
              <AppText tone="error" accessibilityRole="alert">
                {t('barcodeSettingsFailed')}
              </AppText>
            )}
          </>
        )}
      </Card>
    );
  }
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View
        style={{
          height: HEIGHT,
          borderRadius: theme.radius.hero,
          overflow: 'hidden',
          backgroundColor: theme.colors.surfaceHighest,
        }}
      >
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: TYPES }}
          onBarcodeScanned={(event) => {
            const barcode = done.current ? null : readBarcode(event.data, event.type);
            if (!barcode) return;
            done.current = true;
            onRead(barcode);
          }}
          accessibilityLabel={t('barcodeHint')}
        />
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              ...FRAME,
              justifyContent: 'center',
              borderWidth: theme.dimensions.focusRing,
              borderColor: theme.colors.primaryContainer,
              borderRadius: theme.radius.card,
              paddingHorizontal: theme.spacing.lg,
            }}
          >
            <View
              style={{
                height: theme.dimensions.focusRing,
                backgroundColor: theme.colors.primaryContainer,
              }}
            />
          </View>
        </View>
      </View>
      <AppText style={{ textAlign: 'center' }}>{t('barcodeHint')}</AppText>
    </View>
  );
}
