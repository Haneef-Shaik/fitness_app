import { useLocalSearchParams, useRouter } from 'expo-router';
import type { myOfferDetailSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { getMyOffer } from '@/data/gym-offers-api';
import { t, tf } from '@/lib/i18n';
import { NotFoundState } from '@/states/NotFoundState';
import { AppButton, AppText, Card, Header, Screen } from '@/ui';
import { LoadGate, useLoad } from '../screens/use-load';
import { AcceptedOffer } from './AcceptedOffer';
import { MemberOffers } from './MemberOffers';
import { OfferPreview } from './OfferPreview';

export type MemberOffer = z.infer<typeof myOfferDetailSchema>;

/**
 * N-06, one programme offer made to the signed-in member (frames 45:278, 76:449, 76:480). The member decides here; the gym only
 * ever learns the status. Accepting never replaces the current weekly programme: choosing it is a separate, later press.
 */
export function MemberOfferScreen() {
  const { gymId, offerId } = useLocalSearchParams<{ gymId: string; offerId?: string }>();
  return offerId ? (
    <OneOffer gymId={gymId} offerId={offerId} />
  ) : (
    <MemberOffers gymId={gymId.toLowerCase()} />
  );
}

function OneOffer({ gymId, offerId }: { readonly gymId: string; readonly offerId: string }) {
  const router = useRouter();
  const { state, reload } = useLoad(() => getMyOffer(offerId), [offerId]);
  return (
    <Screen>
      <Header title={state.status === 'ready' ? state.data.templateName : t('moCardTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {(offer) =>
          offer.gymId !== gymId.toLowerCase() ? (
            <NotFoundState onGoHome={() => router.replace('/today')} />
          ) : (
            <OfferBody offer={offer} reload={reload} />
          )
        }
      </LoadGate>
    </Screen>
  );
}

function OfferBody({
  offer,
  reload,
}: {
  readonly offer: MemberOffer;
  readonly reload: () => void;
}) {
  const router = useRouter();
  if (offer.status === 'accepted') return <AcceptedOffer offer={offer} />;
  if (offer.status === 'pending' && offer.available && offer.days) {
    return <OfferPreview offer={offer} days={offer.days} reload={reload} />;
  }
  const title =
    offer.status === 'withdrawn'
      ? 'moWithdrawnTitle'
      : offer.status === 'declined'
        ? 'moDeclinedTitle'
        : 'moUnavailableTitle';
  return (
    <>
      <AppText variant="headline" accessibilityRole="header">
        {t(title)}
      </AppText>
      <AppText tone="muted">
        {tf('moCardRow', { name: offer.templateName, version: offer.templateVersion })}
      </AppText>
      <Card>
        <AppText variant="titleMedium">{t('moNothingTitle')}</AppText>
        <AppText tone="muted">{t('moNothingBody')}</AppText>
      </Card>
      <AppButton
        label={t('moBackProgrammes')}
        large
        onPress={() => router.replace('/programmes')}
      />
    </>
  );
}
