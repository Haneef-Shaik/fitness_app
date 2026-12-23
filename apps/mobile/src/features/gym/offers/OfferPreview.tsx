import { useRef, useState } from 'react';
import { localDateAt, type PlanDay } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { acceptOffer, declineOffer } from '@/data/gym-offers-api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Sheet } from '@/ui';
import { DaysPreview } from '../programmes/DaysPreview';
import { offerErrorKey } from '../programmes/offer-copy';
import type { MemberOffer } from './MemberOfferScreen';

/** A refusal that means the offer is no longer as shown: read it again and show what it is now. */
const MOVED_ON = [
  'offer_withdrawn',
  'already_accepted',
  'already_declined',
  'gym_offboarded',
  'not_linked',
];

export function OfferPreview({
  offer,
  days,
  reload,
}: {
  readonly offer: MemberOffer;
  readonly days: readonly PlanDay[];
  readonly reload: () => void;
}) {
  const { theme } = useTheme();
  const ink = { color: theme.colors.onPrimaryContainer };
  const { store, profile } = useMember();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function answer(accept: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setDeclining(false);
    setProblem(null);
    try {
      await store.assertSignedIn();
      if (accept) {
        await acceptOffer(offer.id);
        // The copy comes down with the member's own data; a failed sync is retried from the next screen.
        await store.sync();
      } else {
        await declineOffer(offer.id);
      }
      reload();
    } catch (error) {
      const hint = (error as { hint?: unknown } | null)?.hint;
      if (typeof hint === 'string' && MOVED_ON.includes(hint)) reload();
      else setProblem(`${t(offerErrorKey(error))} ${t('moFailed')}`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <AppText variant="caption" tone="muted">
        {tf('moEyebrow', { gym: offer.gymName })}
      </AppText>
      <AppText tone="muted">
        {tf('moMeta', {
          date: formatDate(localDateAt(new Date(offer.sentAt), profile.timezone)),
          version: offer.templateVersion,
          days: days.length,
        })}
      </AppText>
      {offer.description !== null && offer.description !== '' && (
        <AppText>{offer.description}</AppText>
      )}
      <DaysPreview days={days} />
      <Card tone="accent">
        <AppText variant="titleMedium" style={ink}>
          {t('moCopyTitle')}
        </AppText>
        <AppText style={ink}>{t('moCopyBody')}</AppText>
      </Card>
      <AppText tone="muted">{t('moNoReplace')}</AppText>
      {problem && <Banner kind="error" message={problem} />}
      <AppButton
        label={t('moAccept')}
        large
        loading={busy}
        onPress={() => {
          void answer(true);
        }}
      />
      <AppButton
        label={t('moDecline')}
        variant="secondary"
        disabled={busy}
        onPress={() => setDeclining(true)}
      />
      {declining && (
        <Sheet
          visible
          title={t('moDeclineTitle')}
          closeLabel={t('gpCancel')}
          onDismiss={() => setDeclining(false)}
        >
          <AppText>{t('moDeclineBody')}</AppText>
          <AppButton
            label={t('moDecline')}
            onPress={() => {
              void answer(false);
            }}
          />
        </Sheet>
      )}
    </>
  );
}
