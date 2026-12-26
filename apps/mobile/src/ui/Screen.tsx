import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { useKeyboardScroll } from './keyboard';

/**
 * A scrolling page. `foot` stays in view under it, for words that must be seen wherever the page is scrolled to; with the
 * keyboard open it sits on the keyboard, and the page then ends above both without room of its own.
 */
export function Screen({
  children,
  fill = false,
  inset = 'lg',
  foot,
}: PropsWithChildren<{ fill?: boolean; inset?: 'lg' | 'xl'; foot?: ReactNode }>) {
  const { theme } = useTheme();
  const [footHeight, setFootHeight] = useState(0);
  const { scrollProps, bottomRoom } = useKeyboardScroll(foot ? footHeight : 0);
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      edges={['top', 'right', 'bottom', 'left']}
    >
      <ScrollView
        {...scrollProps}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: foot ? 0 : bottomRoom }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: theme.dimensions.contentMaxWidth,
            alignSelf: 'center',
            flexGrow: fill ? 1 : 0,
            padding: theme.spacing[inset],
            paddingBottom: theme.spacing.section,
            gap: theme.spacing.xl,
          }}
        >
          {children}
        </View>
      </ScrollView>
      {foot && (
        <View
          testID="screen-foot"
          onLayout={(event) => setFootHeight(event.nativeEvent.layout.height)}
          style={{
            marginBottom: bottomRoom,
            width: '100%',
            maxWidth: theme.dimensions.contentMaxWidth,
            alignSelf: 'center',
            paddingHorizontal: theme.spacing[inset],
            paddingVertical: theme.spacing.md,
          }}
        >
          {foot}
        </View>
      )}
    </SafeAreaView>
  );
}
