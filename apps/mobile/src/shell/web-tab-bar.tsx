import { View } from 'react-native';
import { useTheme, type AppTheme } from '@/theme';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { nativeTabColors } from '@/ui/native-tab-colors';
import type { ShellTab } from './tabs';

/** The look both web tab bars share, from the same roles as the phone's own bar (`nativeTabColors`). */
export const webTabBar = (theme: AppTheme) => ({
  headerShown: false,
  tabBarActiveTintColor: theme.colors.onSurface,
  tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
  tabBarStyle: {
    backgroundColor: nativeTabColors(theme.colors).backgroundColor,
    borderTopWidth: 0,
    minHeight: theme.dimensions.tabBarHeight,
  },
  tabBarLabelStyle: theme.typography.caption,
});

/** A web tab's icon: the open tab's sits on a pill, as it does on a phone, so where you are is never told by colour alone. */
export function WebTabIcon({ asset, focused }: { asset: ShellTab['asset']; focused: boolean }) {
  const { theme } = useTheme();
  const { iconColor, indicatorColor } = nativeTabColors(theme.colors);
  return (
    <View
      testID={focused ? 'tab-pill' : undefined}
      style={{
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radius.full,
        backgroundColor: focused ? indicatorColor : undefined,
      }}
    >
      <MomentumAsset name={asset} tint={focused ? iconColor.selected : iconColor.default} />
    </View>
  );
}
