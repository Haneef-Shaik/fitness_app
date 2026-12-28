import { View } from 'react-native';
import type { MemberSession } from '@fitlog/domain';
import { formatDateTime, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';
import { RowIcon, TextAction } from './parts';

const isApp = (agent: string | null) =>
  !!agent && /okhttp|expo|reactnative|dalvik|cfnetwork/i.test(agent);

/** A device's name from its user agent: the app, a browser, or unknown. The raw agent is never shown. */
export function deviceName(agent: string | null): string {
  if (isApp(agent)) return t('setDeviceApp');
  if (agent && /mozilla/i.test(agent)) return t('setDeviceBrowser');
  return t('setDeviceUnknown');
}

/** One signed-in device. Its own Sign out sits in the row and names the device; the one in use has none. */
export function DeviceRow({
  session,
  timeZone,
  busy,
  onSignOut,
}: {
  readonly session: MemberSession;
  readonly timeZone: string;
  readonly busy: boolean;
  readonly onSignOut: () => void;
}) {
  const { theme } = useTheme();
  const { colors, dimensions, radius, spacing } = theme;
  const device = deviceName(session.userAgent);
  const signedIn = formatDateTime(session.createdAt, timeZone);
  // Only the app is known to be on a phone.
  const current = isApp(session.userAgent) ? 'setThisPhone' : 'setThisDevice';
  return (
    <View
      testID={`device-${session.id}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: dimensions.buttonHeight,
        paddingLeft: spacing.lg,
        paddingRight: session.current ? spacing.lg : spacing.xs,
        paddingVertical: spacing.md,
        borderRadius: radius.list,
        backgroundColor: colors.surfaceContainer,
      }}
    >
      <RowIcon name={session.current ? 'check_circle' : 'lock'} />
      <View style={{ flex: 1, gap: spacing.xs }}>
        <AppText variant="titleMedium">
          {session.current ? tf(current, { device }) : device}
        </AppText>
        <AppText variant="bodyMedium" tone="muted">
          {tf('setDeviceSub', { signedIn })}
        </AppText>
      </View>
      {!session.current && (
        <TextAction
          label={t('setSignOutDevice')}
          accessibilityLabel={tf('setSignOutDeviceLabel', { device, signedIn })}
          busy={busy}
          onPress={onSignOut}
        />
      )}
    </View>
  );
}
