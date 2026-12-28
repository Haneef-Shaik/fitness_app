import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import type { CardFreeze, CardVisit, MyGymCard } from '@/data/gym-link-api';
import { markStartup } from '@/lib/startup-trace';
import { formatDate, formatDateTime, formatMoney, t, tf, type CopyKey } from '@/lib/i18n';
import { linkedMemberId } from '@/shell/linked-member';
import { useShell } from '@/shell/ShellProvider';
import { ErrorState } from '@/states/ErrorState';
import { NotFoundState } from '@/states/NotFoundState';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Banner,
  Card,
  Header,
  ListRow,
  Screen,
  ShapeBadge,
  StatePanel,
} from '@/ui';
import { membershipStanding, type Standing } from './card-standing';
import { CommunityRows } from './CommunityRows';
import { useCheckinEntries } from './checkin/use-checkin-entries';
import { WaitingCheckin } from './checkin/WaitingCheckin';
import { dayName } from './visits/visit-days';
import { standingKey, standingOfVerification, usualStanding } from './visits/visit-standing';
import { useMyGymCard } from './use-my-gym-card';

const FREEZE_STATUS: Readonly<Record<string, CopyKey>> = {
  pending: 'freezePending',
  approved: 'freezeApproved',
  rejected: 'freezeRejected',
  cancelled: 'freezeCancelled',
};
const VISITS_SHOWN = 5;

function standingText(standing: Standing): string {
  switch (standing.kind) {
    case 'active':
      return tf('cardMembershipActive', { date: formatDate(standing.validThrough) });
    case 'upcoming':
      return tf('cardMembershipUpcoming', { date: formatDate(standing.startsOn) });
    case 'ended':
      return tf('cardMembershipEnded', { date: formatDate(standing.validThrough) });
    case 'cancelled':
      return t('cardMembershipCancelled');
    case 'none':
      return t('cardNoMembership');
  }
}

const inr = (paise: number) => formatMoney(paise, { wholeUnits: true });
const freezeLine = (f: CardFreeze) =>
  tf('cardFreezeRow', {
    start: formatDate(f.startsOn),
    end: formatDate(f.endsOn),
    status: FREEZE_STATUS[f.status] ? t(FREEZE_STATUS[f.status]!) : '',
  }).replace(/ · $/, '');
function visitLine(v: CardVisit, today: string): string {
  const standing = standingOfVerification(v.verification);
  const day = dayName(v.localDate, today);
  return usualStanding(standing) ? day : `${day} · ${t(standingKey(standing))}`;
}

/**
 * N-01, N-04 and N-10 for a linked member: their own gym card. It reads `my_gym_card_v1` and nothing else, so it holds no
 * staff-only note, tag or external ID and no staff-typed ledger text (H1); every figure below comes from named fields. Check in
 * (G19.app) starts here and is there whether or not the card could be read; there is no trainer, body-sharing or diet control
 * anywhere (PRD 16.1). The card is drawn from the copy kept on the phone before the network answers (NF-04).
 */
export function GymCardScreen() {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  return <GymCard gymId={gymId} back />;
}

/** The card itself: also the member's Gym tab, where there is nothing to go back to. */
export function GymCard({ gymId, back = false }: { gymId: string; back?: boolean }) {
  const shell = useShell();
  const { gyms } = shell;
  const router = useRouter();
  const id = gymId.toLowerCase();
  const memberId = linkedMemberId(shell, id);
  const { store } = useMember();
  const { card, failure, reload, fromCache, cachedAt } = useMyGymCard(
    memberId === null ? null : id,
    store,
  );

  // The card answers but the gym access could not be read (an offline start since reconnected): ask for it again.
  const answered = card !== null && !fromCache;
  const unread = gyms.status === 'unavailable';
  const { refresh } = shell;
  useEffect(() => {
    if (answered && unread) refresh();
  }, [answered, unread, refresh]);

  if (gyms.status === 'loading' && memberId === null) {
    return (
      <Screen>
        <Header title={t('gym')} back={back} />
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  if (memberId === null) {
    return (
      <Screen>
        <Header title={t('gym')} back={back} />
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  }
  if (card === null) {
    return (
      <Screen>
        <Header title={t('gym')} back={back} />
        {failure ? (
          <ErrorState referenceId={failure.referenceId} error={failure.error} onRetry={reload} />
        ) : (
          <StatePanel kind="loading" title={t('loadingData')} />
        )}
        <CheckInAction
          open={() => router.push({ pathname: '/gym/[gymId]/checkin', params: { gymId: id } })}
        />
      </Screen>
    );
  }
  return (
    <CardBody
      card={card}
      back={back}
      stale={failure !== null}
      cachedAt={fromCache ? cachedAt : null}
      retry={reload}
      offline={unread}
      open={(pathname, params) => router.push({ pathname, params } as never)}
      memberId={memberId}
      gymId={id}
    />
  );
}

/** The way in to a check-in: large, and on the card whether or not the card could be read. */
function CheckInAction({ open }: { readonly open: () => void }) {
  const { theme } = useTheme();
  // NF-04: the card is actionable once its Check in button is on the screen (a start-up trace build logs it; no other build does).
  useEffect(() => markStartup('gym-card-committed'), []);
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppButton label={t('cardCheckIn')} icon="photo_camera" size="logger" onPress={open} />
      <AppText tone="muted">{t('cardCheckInHint')}</AppText>
    </View>
  );
}

function CardBody(props: {
  card: MyGymCard;
  back: boolean;
  stale: boolean;
  cachedAt: string | null;
  retry: () => void;
  /** The gym access could not be read: what opens a screen that needs it says so and opens nothing. */
  offline: boolean;
  memberId: string;
  gymId: string;
  open: (pathname: string, params: Record<string, string>) => void;
}) {
  const { card, back, memberId, gymId, open, stale, retry, cachedAt, offline } = props;
  const kept = cachedAt !== null;
  // NF-04: the start measured is the one that draws the kept copy, so a trace build names it apart from the server's card.
  useEffect(() => {
    if (kept) markStartup('gym-card-cached');
  }, [kept]);
  const { theme } = useTheme();
  const today = localDateAt(new Date(), card.gym.timezone);
  const standing = membershipStanding(card.memberships, today);
  const due = card.balance.duePaise;
  const waiting = useCheckinEntries(gymId).filter((e) => e.status !== 'synced');
  return (
    <Screen>
      <Header title={t('gym')} back={back} />
      {/* Quieter than Check in below it: that button is the one loud thing on this screen. */}
      <Card tone="tonal" radius="hero">
        <ShapeBadge icon="fitness_center" shape="cookie12" />
        <AppText variant="headline" accessibilityRole="header">
          {card.gym.name}
        </AppText>
        <AppText>{tf('cardMemberLine', { number: card.memberNumber })}</AppText>
        <AppText variant="title">{standingText(standing)}</AppText>
        {'planName' in standing && standing.planName !== null && (
          <AppText tone="muted">{standing.planName}</AppText>
        )}
      </Card>

      {cachedAt !== null && (
        <AppText tone="muted">
          {tf('cardSavedOn', { time: formatDateTime(cachedAt, card.gym.timezone) })}
        </AppText>
      )}
      <CheckInAction open={() => open('/gym/[gymId]/checkin', { gymId })} />
      {/* Below the button: a failed read never pushes Check in off the first screen. */}
      {stale && (
        <Banner
          kind="warning"
          message={t('loadFailed')}
          actionLabel={t('tryAgain')}
          onAction={retry}
        />
      )}
      {waiting.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="title">{t('cardWaitingTitle')}</AppText>
          {waiting.map((entry) => (
            <WaitingCheckin key={entry.id} entry={entry} timezone={card.gym.timezone} />
          ))}
        </View>
      )}

      <Card>
        <AppText variant="label">{t('dues')}</AppText>
        <AppText variant={due > 0 ? 'number' : 'titleLarge'} tone={due > 0 ? 'error' : 'default'}>
          {due > 0 ? inr(due) : t('cardNothingDue')}
        </AppText>
        {card.balance.creditPaise > 0 && (
          <AppText tone="muted">
            {t('credit')}: {inr(card.balance.creditPaise)}
          </AppText>
        )}
      </Card>

      {!offline && <CommunityRows gymId={gymId} open={open} />}

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('receipts')}</AppText>
        {offline && <AppText tone="muted">{t('cardNeedsNetwork')}</AppText>}
        {card.receipts.length === 0 && <AppText tone="muted">{t('cardNoReceipts')}</AppText>}
        {card.receipts.map((receipt) => (
          <ListRow
            key={receipt.id}
            title={receipt.amountPaise === null ? receipt.number : inr(receipt.amountPaise)}
            supporting={`${formatDate(localDateAt(new Date(receipt.issuedAt), card.gym.timezone))} · ${receipt.number}`}
            {...(!offline && {
              onPress: () =>
                open('/gym/[gymId]/receipt', { gymId, memberId, receiptId: receipt.id }),
            })}
          />
        ))}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('freezes')}</AppText>
        {card.freezes.map((freeze) => (
          <AppText key={freeze.id}>{freezeLine(freeze)}</AppText>
        ))}
        {!offline && (
          <AppButton
            label={t('requestFreeze')}
            variant="secondary"
            onPress={() => open('/gym/[gymId]/freezes', { gymId, memberId })}
          />
        )}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('cardRecentVisits')}</AppText>
        {card.visits.length === 0 && <AppText tone="muted">{t('noVisitsYet')}</AppText>}
        {card.visits.slice(0, VISITS_SHOWN).map((visit) => (
          <AppText key={visit.id}>{visitLine(visit, today)}</AppText>
        ))}
      </View>

      <ListRow
        title={t('moCardTitle')}
        supporting={tf('moCardHint', { gym: card.gym.name })}
        onPress={() => open('/gym/[gymId]/offer', { gymId })}
      />

      <ListRow
        title={t('cardPermissions')}
        supporting={tf('cardPermissionsHint', { gym: card.gym.name })}
        onPress={() => open('/gym/[gymId]/permissions', { gymId })}
      />
    </Screen>
  );
}
