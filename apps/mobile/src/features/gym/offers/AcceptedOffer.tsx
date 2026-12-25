import { useState } from 'react';
import { useRouter } from 'expo-router';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { listProgrammeSources } from '@/data/gym-offers-api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card } from '@/ui';
import { PlanCalendarNotice } from '@/features/training/schedule/PlanCalendarNotice';
import { useAdoptPlan } from '@/features/training/schedule/use-adopt-plan';
import { LoadGate, useLoad } from '../screens/use-load';
import type { MemberOffer } from './MemberOfferScreen';

/** N-06a: the member owns a copy. Making it the weekly programme is their own, separate press. */
export function AcceptedOffer({ offer }: { readonly offer: MemberOffer }) {
  const { theme } = useTheme();
  const ink = { color: theme.colors.onPrimaryContainer };
  const { profile } = useMember();
  const { state, reload } = useLoad(listProgrammeSources, [offer.id]);
  return (
    <>
      <AppText variant="headline" accessibilityRole="header">
        {t('moReadyTitle')}
      </AppText>
      <AppText tone="muted">
        {tf('moReadyMeta', {
          template: offer.templateName,
          gym: offer.gymName,
          version: offer.templateVersion,
          date: formatDate(
            localDateAt(new Date(offer.decidedAt ?? offer.sentAt), profile.timezone),
          ),
        })}
      </AppText>
      <Card tone="accent">
        <AppText variant="titleMedium" style={ink}>
          {t('moOwnedTitle')}
        </AppText>
        <AppText style={ink}>{t('moOwnedBody')}</AppText>
      </Card>
      <LoadGate state={state} onRetry={reload}>
        {(sources) => (
          <Copy programmeId={sources.find((s) => s.offerId === offer.id)?.programmeId ?? null} />
        )}
      </LoadGate>
    </>
  );
}

function Copy({ programmeId }: { readonly programmeId: string | null }) {
  const { data, store } = useMember();
  const router = useRouter();
  const adopt = useAdoptPlan();
  const [checks, setChecks] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const programme = data.programmes.find((p) => p.id === programmeId);
  const current = data.programmes.find((p) => p.current && !p.archived);
  const toProgrammes = () => router.replace('/programmes');

  if (!programme) {
    return (
      <>
        <AppText>{t('moArriving')}</AppText>
        <AppButton
          key={checks}
          label={t('moCheckAgain')}
          variant="secondary"
          loading={busy}
          onPress={() => {
            setBusy(true);
            void store.sync().finally(() => {
              setBusy(false);
              setChecks((n) => n + 1);
            });
          }}
        />
        <AppButton label={t('moBackProgrammes')} onPress={toProgrammes} />
      </>
    );
  }

  async function makeCurrent() {
    setBusy(true);
    setFailed(false);
    try {
      await store.saveProgramme({ ...programme!, current: true });
      // The plan in use is on the calendar, whichever way it came to be in use (docs/24, T1).
      void adopt(programme!.id);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {programme.current ? (
        <>
          <Banner kind="success" message={t('moIsCurrent')} />
          <PlanCalendarNotice programme={programme} />
        </>
      ) : (
        <Card>
          <AppText variant="titleMedium">
            {current ? tf('moCurrentTitle', { name: current.name }) : t('moNoCurrent')}
          </AppText>
          {current && <AppText tone="muted">{t('moCurrentBody')}</AppText>}
        </Card>
      )}
      {failed && <Banner kind="error" message={t('ownErrGeneral')} />}
      {!programme.current && !programme.archived && (
        <AppButton
          label={t('moMakeCurrent')}
          loading={busy}
          onPress={() => {
            void makeCurrent();
          }}
        />
      )}
      <AppButton
        label={t('moOpenCopy')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/programme/[id]', params: { id: programme.id } })}
      />
      {!programme.current && current && (
        <AppButton label={t('moKeep')} variant="secondary" onPress={toProgrammes} />
      )}
    </>
  );
}
