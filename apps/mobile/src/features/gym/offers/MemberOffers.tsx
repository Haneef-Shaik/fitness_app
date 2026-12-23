import { useRouter } from 'expo-router';
import type { myOffersSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { listMyOffers } from '@/data/gym-offers-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { AppText, Header, ListRow, Screen } from '@/ui';
import { useReloadOnFocus } from '../programmes/use-reload-on-focus';
import { LoadGate, useLoad } from '../screens/use-load';

type Offer = z.infer<typeof myOffersSchema>[number];

const stateKey = (offer: Offer): CopyKey => {
  if (offer.status === 'accepted') return 'moCardAccepted';
  if (offer.status === 'declined') return 'moCardDeclined';
  if (offer.status === 'withdrawn') return 'moCardWithdrawn';
  return offer.available ? 'moCardWaiting' : 'moCardUnavailable';
};

/** The offers one gym has made to the signed-in member, newest first as the server gives them. */
export function MemberOffers({ gymId }: { readonly gymId: string }) {
  const router = useRouter();
  const { state, reload } = useLoad(() => listMyOffers(gymId), [gymId]);
  useReloadOnFocus(reload);
  return (
    <Screen>
      <Header title={t('moCardTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {(offers) => (
          <>
            {offers.length === 0 && <AppText tone="muted">{t('moCardEmpty')}</AppText>}
            {offers
              .filter((offer) => offer.gymId === gymId)
              .map((offer) => (
                <ListRow
                  key={offer.id}
                  title={tf('moCardRow', {
                    name: offer.templateName,
                    version: offer.templateVersion,
                  })}
                  supporting={t(stateKey(offer))}
                  onPress={() =>
                    router.push({
                      pathname: '/gym/[gymId]/offer',
                      params: { gymId, offerId: offer.id },
                    })
                  }
                />
              ))}
          </>
        )}
      </LoadGate>
    </Screen>
  );
}
