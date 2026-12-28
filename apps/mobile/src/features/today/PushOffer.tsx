import { useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { t } from '@/lib/i18n';
import { notificationGateway } from '@/features/settings/device-notifier';
import { pushEnabled, syncPushDevice } from '@/features/settings/push-device';
import { usePermissionPrimer } from '@/states/PermissionGate';
import type { PermissionGateway } from '@/states/permission-primer';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card } from '@/ui';

/** "Not now" is kept apart from the reminder primer's own answer, so turning reminders on later can still ask. */
export const PUSH_OFFER_KEY = '@fitlog/push-offer/v1';

interface PushOfferProps {
  gateway?: PermissionGateway;
  register?: () => Promise<unknown>;
}

/**
 * Asks once, on Today, whether messages from FitLog may reach this phone. Without it only a member who turned reminders on
 * would ever be asked. Shown only while the phone has never been asked, and never in a build without push.
 */
export function PushOffer(props: PushOfferProps) {
  return pushEnabled() ? <Offer {...props} /> : null;
}

function Offer({ gateway: given, register = syncPushDevice }: PushOfferProps) {
  const { theme } = useTheme();
  const [gateway] = useState(() => given ?? notificationGateway());
  const { phase, accept } = usePermissionPrimer('notifications', gateway, AsyncStorage);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(PUSH_OFFER_KEY).then(
      (saved) => active && setOpen(saved === null),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);
  if (!open || phase !== 'primer') return null;

  const yes = async () => {
    await accept();
    // Offline, the phone is registered on the next return to the app (PushUpkeep).
    if ((await gateway.check('notifications')) === 'granted') await register();
  };
  const no = () => {
    setOpen(false);
    AsyncStorage.setItem(PUSH_OFFER_KEY, 'declined').catch(() => undefined);
  };
  return (
    <Card testID="push-offer">
      <AppText variant="titleMedium">{t('pushOfferTitle')}</AppText>
      <AppText tone="muted">{t('pushOfferBody')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <AppButton label={t('pushOfferYes')} onPress={() => void yes().catch(() => undefined)} />
        <AppButton label={t('permNotNow')} variant="outline" onPress={no} />
      </View>
    </Card>
  );
}
