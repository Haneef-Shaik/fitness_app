import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { localDateAt, type offerListSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { listMemberNames, listOffers } from '@/data/gym-offers-api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Sheet, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { LoadGate, useLoad } from '../screens/use-load';
import { LINE_KEYS, STATUS_KEYS } from './offer-copy';
import { ProgrammeScreen } from './ProgrammeScreen';
import { useOfferCommand } from './use-offer-command';
import { useReloadOnFocus } from './use-reload-on-focus';

type Offer = z.infer<typeof offerListSchema>[number];
interface Listed {
  readonly offers: readonly Offer[];
  readonly names: ReadonlyMap<string, string>;
}

/** O-24, programme offers (frame 73:724): the status of each offer and nothing about what the member does with a copy. */
export function OffersScreen() {
  return (
    <ProgrammeScreen title={t('gpOffersTitle')}>
      <Offers />
    </ProgrammeScreen>
  );
}

function Offers() {
  const { gym } = useGym();
  const { state, reload } = useLoad<Listed>(async () => {
    const offers = await listOffers(gym.id);
    return {
      offers,
      names: await listMemberNames(
        gym.id,
        offers.map((o) => o.memberId),
      ),
    };
  }, [gym.id]);
  useReloadOnFocus(reload);
  return (
    <LoadGate state={state} onRetry={reload}>
      {(listed) => <OfferList {...listed} reload={reload} />}
    </LoadGate>
  );
}

function OfferList({ offers, names, reload }: Listed & { readonly reload: () => void }) {
  const { gym } = useGym();
  const { theme } = useTheme();
  const router = useRouter();
  const command = useOfferCommand(gym.id);
  const [withdrawing, setWithdrawing] = useState<Offer | null>(null);
  const nameOf = (memberId: string) => names.get(memberId) ?? t('gpMemberUnknown');

  async function withdraw(offerId: string) {
    setWithdrawing(null);
    const result = await command.send({ kind: 'offer.withdraw', payload: { offerId } });
    // A refusal means the list is out of date; with no answer there is nothing new to read.
    if (result.ok || result.key !== 'ownErrOffline') reload();
  }

  return (
    <View style={{ gap: theme.spacing.md }}>
      {command.problem && <Banner kind="error" message={t(command.problem)} />}
      {offers.length === 0 && (
        <StatePanel kind="empty" title={t('gpOffersEmptyTitle')} body={t('gpOffersEmptyBody')} />
      )}
      {offers.map((offer) => (
        <Card key={offer.id}>
          <AppText variant="titleLarge">
            {tf('gpOfferTitle', {
              member: nameOf(offer.memberId),
              status: t(STATUS_KEYS[offer.status]),
            })}
          </AppText>
          <AppText tone="muted">
            {tf(LINE_KEYS[offer.status], {
              template: offer.templateName,
              version: offer.templateVersion,
              date: formatDate(
                localDateAt(new Date(offer.decidedAt ?? offer.sentAt), gym.timezone),
              ),
            })}
          </AppText>
          {offer.status === 'pending' && (
            <AppButton
              label={tf('gpWithdrawNamed', { member: nameOf(offer.memberId) })}
              variant="secondary"
              disabled={command.busy}
              onPress={() => setWithdrawing(offer)}
            />
          )}
        </Card>
      ))}
      <AppText variant="caption" tone="muted">
        {t('gpPrivacy')}
      </AppText>
      <AppButton
        label={t('gpNewOffer')}
        large
        onPress={() =>
          router.push({ pathname: '/gym/[gymId]/programme-offer', params: { gymId: gym.id } })
        }
      />
      {withdrawing && (
        <Sheet
          visible
          title={t('gpWithdrawTitle')}
          closeLabel={t('gpCancel')}
          onDismiss={() => setWithdrawing(null)}
        >
          <AppText>
            {tf('gpWithdrawBody', {
              member: nameOf(withdrawing.memberId),
              template: withdrawing.templateName,
              version: withdrawing.templateVersion,
            })}
          </AppText>
          <AppButton
            label={t('gpWithdrawConfirm')}
            loading={command.busy}
            onPress={() => {
              void withdraw(withdrawing.id);
            }}
          />
        </Sheet>
      )}
    </View>
  );
}
