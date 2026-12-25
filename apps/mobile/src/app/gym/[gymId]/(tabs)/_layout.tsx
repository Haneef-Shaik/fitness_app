import { Redirect, Tabs } from 'expo-router';
import { useTheme } from '@/theme';
import { t } from '@/lib/i18n';
import { AccessPending } from '@/shell/AccessPending';
import { useStaffAccessPending, useStaffTabs } from '@/shell/use-tabs';
import { WebTabIcon, webTabBar } from '@/shell/web-tab-bar';

/** The staff tab bar on the web. The tabs come from `tabsFor`; an account with no staff role here gets none. */
export default function GymTabs() {
  const { theme } = useTheme();
  const tabs = useStaffTabs();
  const pending = useStaffAccessPending();
  if (pending) return <AccessPending />;
  if (tabs.length === 0) return <Redirect href="/today" />;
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
    </Tabs>
  );
}
