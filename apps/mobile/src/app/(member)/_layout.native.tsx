import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useTheme } from '@/theme';
import { t } from '@/lib/i18n';
import { nativeTabColors } from '@/ui/native-tab-colors';
import { MEMBER_TAB_ROUTES, hiddenTabRoutes, useMemberTabs } from '@/shell/use-tabs';

/** The member tab bar on Android and iOS. The tabs come from `tabsFor`; nothing here names a tab. */
export default function MemberTabs() {
  const { theme } = useTheme();
  const tabs = useMemberTabs();
  return (
    <NativeTabs {...nativeTabColors(theme.colors)}>
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.id} name={tab.route}>
          <NativeTabs.Trigger.Label>{t(tab.labelKey)}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
        </NativeTabs.Trigger>
      ))}
      {hiddenTabRoutes(MEMBER_TAB_ROUTES, tabs).map((route) => (
        <NativeTabs.Trigger key={route} name={route} hidden />
      ))}
    </NativeTabs>
  );
}
