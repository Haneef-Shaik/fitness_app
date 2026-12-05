import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useTheme } from '@/theme';
import { t } from '@/lib/i18n';
import { nativeTabColors } from '@/ui/native-tab-colors';
import { AccessPending } from '@/shell/AccessPending';
import { useStaffAccessPending, useStaffTabs } from '@/shell/use-tabs';

/** The staff tab bar on Android and iOS. The tabs come from `tabsFor`; no staff role here means no tabs. */
export default function GymTabs() {
  const { theme } = useTheme();
  const tabs = useStaffTabs();
  const pending = useStaffAccessPending();
  if (pending) return <AccessPending />;
  if (tabs.length === 0) return <Redirect href="/today" />;
  return (
    <NativeTabs {...nativeTabColors(theme.colors)}>
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.id} name={tab.route}>
          <NativeTabs.Trigger.Label>{t(tab.labelKey)}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
