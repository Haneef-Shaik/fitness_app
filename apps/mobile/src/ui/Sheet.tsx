import { useRef, type PropsWithChildren, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/motion';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { useCountedWindow } from './open-windows';
import { Scrim } from './Scrim';
import { SurfaceInk } from './surface-ink';
import { WindowOverlayOutlet } from './WindowOverlay';

export interface SheetProps {
  visible: boolean;
  title: string;
  /** The words on the close control, from `t()`. A sheet always has a text way out. */
  closeLabel: string;
  onDismiss: () => void;
  testID?: string;
  /** Controls kept under the scrolling content, so they never start off screen. */
  footer?: ReactNode;
}

/** The share of the window a sheet's content may take before it scrolls, and less when a footer is under it. */
const MAX_CONTENT_SHARE = 0.7;
const MAX_CONTENT_SHARE_WITH_FOOTER = 0.5;

/**
 * A bottom sheet on the 48 dp sheet corner: a handle, a heading with a text close control, and
 * content that scrolls past 70% of the window (and at 200% text) rather than run off the screen. A
 * tap on the scrim, the close control and the back gesture all dismiss it. It slides in on the
 * system's own sheet motion, and with Reduce Motion appears at once.
 */
export function Sheet({
  visible,
  title,
  closeLabel,
  onDismiss,
  testID = 'sheet',
  footer,
  children,
}: PropsWithChildren<SheetProps>) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  useCountedWindow(visible);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const frame = useRef<View>(null);
  const { colors, radius, spacing, dimensions } = theme;
  return (
    <SurfaceInk.Provider value={null}>
      <Modal
        visible={visible}
        transparent
        animationType={reduced ? 'none' : 'slide'}
        onRequestClose={onDismiss}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <View ref={frame} collapsable={false} style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Scrim testID={`${testID}-scrim`} onPress={onDismiss} />
          <View
            testID={testID}
            accessibilityViewIsModal
            style={{
              backgroundColor: colors.surfaceContainer,
              borderTopLeftRadius: radius.sheet,
              borderTopRightRadius: radius.sheet,
              paddingTop: spacing.md,
              paddingHorizontal: spacing.xl,
              paddingBottom: Math.max(insets.bottom, spacing.lg),
              gap: spacing.md,
              width: '100%',
              maxWidth: dimensions.contentMaxWidth,
              // Never taller than the window: in landscape the content gives way, not the heading or the footer.
              maxHeight: height - insets.top,
              alignSelf: 'center',
            }}
          >
            <View
              testID={`${testID}-handle`}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                alignSelf: 'center',
                width: dimensions.sheetHandleWidth,
                height: dimensions.sheetHandleHeight,
                borderRadius: radius.full,
                backgroundColor: colors.outline,
              }}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <AppText variant="titleLarge" accessibilityRole="header" style={{ flex: 1 }}>
                {title}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={closeLabel}
                onPress={onDismiss}
                style={{
                  minHeight: dimensions.touchTarget,
                  minWidth: dimensions.touchTarget,
                  justifyContent: 'center',
                }}
              >
                <AppText variant="label" tone="accent">
                  {closeLabel}
                </AppText>
              </Pressable>
            </View>
            <ScrollView
              style={{
                flexShrink: 1,
                maxHeight: height * (footer ? MAX_CONTENT_SHARE_WITH_FOOTER : MAX_CONTENT_SHARE),
              }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={{ gap: spacing.md }}>{children}</View>
            </ScrollView>
            {footer && <View style={{ gap: spacing.md }}>{footer}</View>}
          </View>
          <WindowOverlayOutlet window={frame} />
        </View>
      </Modal>
    </SurfaceInk.Provider>
  );
}
