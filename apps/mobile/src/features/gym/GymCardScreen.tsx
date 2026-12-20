import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import type { CardFreeze, CardVisit, MyGymCard } from '@/data/gym-link-api';
import { formatDate, formatMoney, t, tf, type CopyKey } from '@/lib/i18n';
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
const visitLine = (v: CardVisit) =>
  `${formatDate(v.localDate)} · ${t(v.verification === 'staff_verified' ? 'staffVerified' : 'needsAttention')}`;

/**
 * N-01, N-04 and N-10 for a linked member: their own gym card. It reads `my_gym_card_v1` and nothing else, so it holds no
 * staff-only note, tag or external ID and no staff-typed ledger text (H1); every figure below comes from named fields. The
 * check-in button belongs to G19, and there is no trainer, body-sharing or diet control anywhere (PRD 16.1).
 */
export function GymCardScreen() {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const { gyms } = useShell();
  const router = useRouter();
  const id = gymId.toLowerCase();
  const memberId = gyms.status === 'ready' ? (gyms.value.linked.get(id) ?? null) : null;
  const { card, failure, reload } = useMyGymCard(memberId === null ? null : id);

  if (gyms.status === 'loading') {
    return (
      <Screen>
        <Header title={t('gym')} back />
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  if (memberId === null) {
    return (
      <Screen>
        <Header title={t('gym')} back />
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  }
  if (card === null) {
    return (
      <Screen>
        <Header title={t('gym')} back />
        {failure ? (
          <ErrorState referenceId={failure.referenceId} error={failure.error} onRetry={reload} />
        ) : (
          <StatePanel kind="loading" title={t('loadingData')} />
        )}
      </Screen>
    );
  }
  return (
    <CardBody
      card={card}
      stale={failure !== null}
      retry={reload}
      open={(pathname, params) => router.push({ pathname, params } as never)}
      memberId={memberId}
      gymId={id}
    />
  );
}

function CardBody(props: {
  card: MyGymCard;
  stale: boolean;
  retry: () => void;
  memberId: string;
  gymId: string;
  open: (pathname: string, params: Record<string, string>) => void;
}) {
  const { card, memberId, gymId, open, stale, retry } = props;
  const { theme } = useTheme();
  const today = localDateAt(new Date(), card.gym.timezone);
  const standing = membershipStanding(card.memberships, today);
  const due = card.balance.duePaise;
  return (
    <Screen>
      <Header title={card.gym.name} back />
      {stale && (
        <Banner
          kind="warning"
          message={t('loadFailed')}
          actionLabel={t('tryAgain')}
          onAction={retry}
        />
      )}
      <Card tone="accent" radius="hero">
        <ShapeBadge icon="fitness_center" shape="cookie12" tone="tonal" />
        <AppText variant="headline" accessibilityRole="header">
          {card.gym.name}
        </AppText>
        <AppText>{tf('cardMemberLine', { number: card.memberNumber })}</AppText>
        <AppText variant="title">{standingText(standing)}</AppText>
        {'planName' in standing && standing.planName !== null && (
          <AppText tone="muted">{standing.planName}</AppText>
        )}
      </Card>

      <Card>
        <AppText variant="label">{t('dues')}</AppText>
        <AppText variant="number" tone={due > 0 ? 'error' : 'default'}>
          {due > 0 ? inr(due) : t('cardNothingDue')}
        </AppText>
        {card.balance.creditPaise > 0 && (
          <AppText tone="muted">
            {t('credit')}: {inr(card.balance.creditPaise)}
          </AppText>
        )}
      </Card>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('receipts')}</AppText>
        {card.receipts.length === 0 && <AppText tone="muted">{t('cardNoReceipts')}</AppText>}
        {card.receipts.map((receipt) => (
          <ListRow
            key={receipt.id}
            title={tf('cardReceiptRow', {
              number: receipt.number,
              amount: receipt.amountPaise === null ? '' : inr(receipt.amountPaise),
            }).replace(/ · $/, '')}
            supporting={formatDate(localDateAt(new Date(receipt.issuedAt), card.gym.timezone))}
            onPress={() => open('/gym/[gymId]/receipt', { gymId, memberId, receiptId: receipt.id })}
          />
        ))}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('freezes')}</AppText>
        {card.freezes.map((freeze) => (
          <AppText key={freeze.id}>{freezeLine(freeze)}</AppText>
        ))}
        <AppButton
          label={t('requestFreeze')}
          variant="secondary"
          onPress={() => open('/gym/[gymId]/freezes', { gymId, memberId })}
        />
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('visits')}</AppText>
        {card.visits.length === 0 && <AppText tone="muted">{t('noVisitsYet')}</AppText>}
        {card.visits.slice(0, VISITS_SHOWN).map((visit) => (
          <AppText key={visit.id}>{visitLine(visit)}</AppText>
        ))}
      </View>

      <ListRow
        title={t('cardPermissions')}
        supporting={tf('cardPermissionsHint', { gym: card.gym.name })}
        onPress={() => open('/gym/[gymId]/permissions', { gymId })}
      />
    </Screen>
  );
}
