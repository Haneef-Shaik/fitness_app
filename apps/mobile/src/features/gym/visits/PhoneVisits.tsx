import { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import {
  canResendVisit,
  discardOperation,
  gymOperations,
  resendVisit,
  type GymOperation,
} from '@/data/gym-outbox';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow } from '@/ui';
import { useGym } from '../GymProvider';
import { loadRoster } from '../roster/roster-store';
import { refusalKey } from './visit-refusal';

/** Marks waiting on this phone, and the ones the server refused for good, in the app's own words. Nothing while there are none. */
export function PhoneVisits() {
  const { gym } = useGym();
  const { store, profile } = useMember();
  const { theme } = useTheme();
  // The clock the kept list is judged against; it is read once, never during a render.
  const [now] = useState(() => Date.now());
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  const here = gymOperations(store).filter(
    (o) => o.kind === 'visit.record' && o.gymId.toLowerCase() === gym.id.toLowerCase(),
  );
  const waiting = here.filter((o) => o.status === 'pending');
  const refused = here.filter((o) => o.status === 'rejected' || o.status === 'conflict');
  if (waiting.length + refused.length === 0) return null;

  const roster = loadRoster(store, { userId: profile.id, gymId: gym.id }, now).roster;
  const nameOf = (o: GymOperation) =>
    roster?.rows.find((r) => r.id === o.payload.memberId)?.name ?? t('visitMemberFallback');
  const line = (o: GymOperation) =>
    `${nameOf(o)} · ${formatDateTime(String(o.payload.occurredAt), gym.timezone)}`;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      {waiting.length > 0 && <AppText variant="title">{t('visitsOnPhoneTitle')}</AppText>}
      {waiting.map((o) => (
        <ListRow key={o.id} title={line(o)} supporting={t('visitQueuedNote')} />
      ))}
      {refused.length > 0 && <AppText variant="title">{t('visitsAttentionTitle')}</AppText>}
      {refused.map((o) => (
        <Card key={o.id}>
          <AppText variant="titleMedium">{line(o)}</AppText>
          <AppText>{t(refusalKey(o))}</AppText>
          {canResendVisit(o, profile.id) && (
            <AppButton
              label={t('visitSendAgain')}
              onPress={() => void resendVisit(store, o.id).catch(() => undefined)}
            />
          )}
          <AppButton
            label={t('visitRemoveRefused')}
            variant="outline"
            onPress={() => void discardOperation(store, o.id).catch(() => undefined)}
          />
        </Card>
      ))}
    </View>
  );
}
