import { useRef } from 'react';
import { Modal, View } from 'react-native';
import { useReducedMotion } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton } from './AppButton';
import { AppText } from './AppText';
import { useCountedWindow } from './open-windows';
import { Scrim } from './Scrim';
import { SurfaceInk } from './surface-ink';
import { WindowOverlayOutlet } from './WindowOverlay';

export interface DialogProps {
  visible: boolean;
  title: string;
  message: string;
  /** The words on each answer, from `t()`: a dialog is answered in text, and the back gesture cancels. */
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** What the back gesture does when it is not `onCancel`: a dialog whose cancel button is the destructive answer (discard) keeps the safe one on back. */
  onDismiss?: () => void;
  testID?: string;
}

/**
 * A confirmation dialog on the hero corner: a heading, the message (an alert role, so Android and VoiceOver treat it as the dialog's point) and two
 * stacked 56 dp text buttons. Stacked so neither is squeezed at 200% text. A tap outside does not
 * answer it; the back gesture is a cancel. It fades in, and with Reduce Motion appears at once.
 */
export function Dialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  onDismiss,
  testID = 'dialog',
}: DialogProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  useCountedWindow(visible);
  const { colors, radius, spacing, dimensions } = theme;
  const frame = useRef<View>(null);
  return (
    <SurfaceInk.Provider value={null}>
      <Modal
        visible={visible}
        transparent
        animationType={reduced ? 'none' : 'fade'}
        onRequestClose={onDismiss ?? onCancel}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <View
          ref={frame}
          collapsable={false}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}
        >
          <Scrim />
          <View
            testID={testID}
            accessibilityViewIsModal
            style={{
              width: '100%',
              maxWidth: dimensions.contentMaxWidth,
              padding: spacing.xl,
              gap: spacing.lg,
              borderRadius: radius.hero,
              backgroundColor: colors.surfaceHigh,
            }}
          >
            <AppText variant="headlineSmall" accessibilityRole="header">
              {title}
            </AppText>
            <AppText accessibilityRole="alert">{message}</AppText>
            <View testID={`${testID}-actions`} style={{ flexDirection: 'column', gap: spacing.sm }}>
              <AppButton label={confirmLabel} onPress={onConfirm} />
              <AppButton label={cancelLabel} variant="secondary" onPress={onCancel} />
            </View>
          </View>
          <WindowOverlayOutlet window={frame} />
        </View>
      </Modal>
    </SurfaceInk.Provider>
  );
}
