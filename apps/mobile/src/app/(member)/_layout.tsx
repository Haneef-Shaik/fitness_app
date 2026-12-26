import { Tabs } from 'expo-router';
import { useTheme } from '@/theme';
import { t } from '@/lib/i18n';
import { MEMBER_TAB_ROUTES, hiddenTabRoutes, useMemberTabs } from '@/shell/use-tabs';
import { WebTabIcon, webTabBar } from '@/shell/web-tab-bar';

/** The member tab bar on the web. The tabs come from `tabsFor`; nothing here names a tab. */
export default function MemberTabs() {
  const { theme } = useTheme();
  const tabs = useMemberTabs();
  return (
    <Tabs screenOptions={webTabBar(theme)}>
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.id}
          name={tab.route}
          options={{
            title: t(tab.labelKey),
            tabBarIcon: ({ focused }) => <WebTabIcon asset={tab.asset} focused={focused} />,
          }}
        />
      ))}
      {hiddenTabRoutes(MEMBER_TAB_ROUTES, tabs).map((route) => (
        <Tabs.Screen key={route} name={route} options={{ href: null }} />
      ))}
    </Tabs>
  );
}
