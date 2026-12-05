import { Redirect, Tabs } from 'expo-router';
import { useTheme } from '@/theme';
import { t } from '@/lib/i18n';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { AccessPending } from '@/shell/AccessPending';
import { useStaffAccessPending, useStaffTabs } from '@/shell/use-tabs';

/** The staff tab bar on the web. The tabs come from `tabsFor`; an account with no staff role here gets none. */
export default function GymTabs() {
  const { theme } = useTheme();
  const tabs = useStaffTabs();
  const pending = useStaffAccessPending();
  if (pending) return <AccessPending />;
  if (tabs.length === 0) return <Redirect href="/today" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarStyle: {
          backgroundColor: theme.colors.surfaceContainer,
          minHeight: theme.dimensions.tabBarHeight,
          borderTopWidth: 0,
        },
        tabBarLabelStyle: theme.typography.label,
      }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.id}
          name={tab.route}
          options={{
            title: t(tab.labelKey),
            tabBarIcon: ({ color }) => <MomentumAsset name={tab.asset} tint={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}
