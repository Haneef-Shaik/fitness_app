import type { PropsWithChildren } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/motion';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { Scrim } from './Scrim';
import { SurfaceInk } from './surface-ink';

export interface SheetProps {
  visible: boolean;
  title: string;
  /** The words on the close control, from `t()`. A sheet always has a text way out. */
  closeLabel: string;
  onDismiss: () => void;
  testID?: string;
}

/** The share of the window a sheet's content may take before it scrolls. */
const MAX_CONTENT_SHARE = 0.7;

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
  children,
}: PropsWithChildren<SheetProps>) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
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
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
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
              style={{ maxHeight: height * MAX_CONTENT_SHARE }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={{ gap: spacing.md }}>{children}</View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SurfaceInk.Provider>
  );
}
