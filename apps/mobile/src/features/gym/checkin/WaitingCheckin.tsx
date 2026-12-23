import { View } from 'react-native';
import {
  canResendCheckin,
  dismissCheckin,
  resendCheckin,
  type CheckinEntry,
} from '@/data/gym-checkin-outbox';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';
import { standingKey, standingOfEntry } from '../visits/visit-standing';
import { HINT_COPY } from './CheckinResult';

/**
 * A check-in the gym has not taken, as the card lists it. A refused one stays on the phone after its result screen is gone, so
 * this is where its reason is read and it is sent again or removed.
 */
export function WaitingCheckin({
  entry,
  timezone,
}: {
  readonly entry: CheckinEntry;
  readonly timezone: string;
}) {
  const { store } = useMember();
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText>
        {formatDateTime(entry.occurredAt, timezone)} · {t(standingKey(standingOfEntry(entry)))}
      </AppText>
      {entry.status === 'needs_attention' && (
        <>
          <AppText tone="muted">{t(HINT_COPY[entry.hint ?? 'other'])}</AppText>
          {canResendCheckin(entry, store.profile.id) && (
            <AppButton
              label={t('visitSendAgain')}
              onPress={() => {
                void resendCheckin(store, entry.id).catch(() => undefined);
              }}
            />
          )}
          <AppButton
            label={t('checkinRemove')}
            variant="outline"
            onPress={() => {
              void dismissCheckin(store, entry.id).catch(() => undefined);
            }}
          />
        </>
      )}
    </View>
  );
}
