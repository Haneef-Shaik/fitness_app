import { useRef, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/lib/i18n';
import { useLocale } from '@/lib/i18n/use-locale';
import { useTheme } from '@/theme';
import { Icon } from '@/ui';

/** How far a finger moves before a touch is a drag and not a tap, in dp. */
const DRAG_SLOP = 6;
/** Where the button rests at first on a screen, as a share of the window: above the tab bar and most main actions. */
const REST_SHARE = 0.62;

export interface ReportButtonProps {
  onPress: () => void;
  /** Where it rests at first, as a share of the window's height. */
  restShare?: number;
  testID?: string;
}

/** The report button on the right edge of every screen. It can be dragged up or down, off whatever it covers. */
export function ReportButton({
  onPress,
  restShare = REST_SHARE,
  testID = 'report-button',
}: ReportButtonProps) {
  useLocale();
  const {
    theme: { colors, dimensions, radius, spacing },
  } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [offset, setOffset] = useState(0);
  const grab = useRef({ y: 0, offset: 0 });
  const rest = height * restShare;
  const lowest = height - insets.bottom - dimensions.touchTarget;
  const top = Math.min(Math.max(rest + offset, insets.top), lowest);
  return (
    <View
      testID="report-handle"
      style={{ position: 'absolute', right: 0, top }}
      onStartShouldSetResponderCapture={({ nativeEvent }) => {
        grab.current = { y: nativeEvent.pageY, offset: top - rest };
        return false;
      }}
      onMoveShouldSetResponderCapture={({ nativeEvent }) =>
        Math.abs(nativeEvent.pageY - grab.current.y) > DRAG_SLOP
      }
      onResponderMove={({ nativeEvent }) =>
        setOffset(grab.current.offset + nativeEvent.pageY - grab.current.y)
      }
      onResponderTerminationRequest={() => false}
    >
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t('reportTitle')}
        onPress={onPress}
        style={{
          width: dimensions.touchTarget,
          height: dimensions.touchTarget,
          paddingLeft: spacing.xs,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.secondaryContainer,
          borderColor: colors.outline,
          borderWidth: dimensions.border,
          borderRightWidth: 0,
          borderTopLeftRadius: radius.full,
          borderBottomLeftRadius: radius.full,
        }}
      >
        <Icon name="bug_report" role="onSecondaryContainer" />
      </Pressable>
    </View>
  );
}
