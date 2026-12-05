import { Tabs } from 'expo-router';
import { useTheme } from '@/theme';
import { t } from '@/lib/i18n';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { MEMBER_TAB_ROUTES, hiddenTabRoutes, useMemberTabs } from '@/shell/use-tabs';

/** The member tab bar on the web. The tabs come from `tabsFor`; nothing here names a tab. */
export default function MemberTabs() {
  const { theme } = useTheme();
  const tabs = useMemberTabs();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.onSurface,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarStyle: {
          backgroundColor: theme.colors.surfaceContainer,
          borderTopWidth: 0,
          minHeight: theme.dimensions.tabBarHeight,
        },
        tabBarLabelStyle: theme.typography.caption,
      }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.id}
          name={tab.route}
          options={{ title: t(tab.labelKey), tabBarIcon: () => <MomentumAsset name={tab.asset} /> }}
        />
      ))}
      {hiddenTabRoutes(MEMBER_TAB_ROUTES, tabs).map((route) => (
        <Tabs.Screen key={route} name={route} options={{ href: null }} />
      ))}
    </Tabs>
  );
}
