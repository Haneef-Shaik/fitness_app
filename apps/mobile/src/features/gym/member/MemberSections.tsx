import { useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { addDays, localDateAt } from '@fitlog/domain';
import type { GymAccount } from '@/data/gym-api';
import { formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, ListRow } from '@/ui';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import { renewalTarget } from '../screens/renewal';
import { dayName } from '../visits/visit-days';
import { standingKey, standingOfVerification, usualStanding } from '../visits/visit-standing';
import { soldPlanName, type MainAction } from './member-state';

const SHOWN = 3;

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="titleLarge" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** The newest few, and the rest on request: a member of five years has fifty receipts. */
function Newest<T>({ of, row }: { of: readonly T[]; row: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? of : of.slice(0, SHOWN)).map(row)}
      {!all && of.length > SHOWN && (
        <AppButton
          label={tf('deskShowAll', { count: formatNumber(of.length) })}
          variant="outline"
          onPress={() => setAll(true)}
        />
      )}
    </>
  );
}

export function MembershipSection(props: {
  readonly account: GymAccount;
  readonly main: MainAction | null;
}) {
  const { account, main } = props;
  const { gym, can } = useGym();
  const router = useRouter();
  const memberId = account.member.id;
  const terms = [...account.memberships].sort((a, b) => b.ends_on.localeCompare(a.ends_on));
  const waiting = (account.requests ?? []).filter((r) => r.status === 'pending').length;
  const pauseWaiting = account.freezes.some((f) => f.status === 'pending');
  const open = (
    pathname: '/gym/[gymId]/renew' | '/gym/[gymId]/request' | '/gym/[gymId]/requests',
  ) => router.push({ pathname, params: { gymId: gym.id, memberId } });
  const renewable = !account.member.archived && renewalTarget(account.memberships) !== null;
  return (
    <Section title={t('membership')}>
      {terms.length === 0 && <AppText tone="muted">{t('deskNoMembership')}</AppText>}
      <Newest
        of={terms}
        row={(m) => (
          <ListRow
            key={m.id}
            title={soldPlanName(m.snapshot) ?? t('membership')}
            supporting={tf('deskDates', {
              start: formatDate(m.starts_on),
              end: formatDate(addDays(m.ends_on, -1)),
            })}
            {...(m.cancelled_on
              ? { trailingText: tf('deskCancelledOn', { date: formatDate(m.cancelled_on) }) }
              : {})}
          />
        )}
      />
      {can('membership.approve') && (account.requests ?? []).length > 0 && (
        <ListRow
          title={t('ownMembersRequests')}
          {...(waiting > 0 ? { trailingText: formatNumber(waiting) } : {})}
          onPress={() => open('/gym/[gymId]/requests')}
        />
      )}
      {can('membership.renew') && renewable && main !== 'renew' && (
        <ListRow title={t('ownMembersRenew')} onPress={() => open('/gym/[gymId]/renew')} />
      )}
      {can('membership.request') && !account.member.archived && main !== 'request' && (
        <ListRow title={t('ownMembersRequest')} onPress={() => open('/gym/[gymId]/request')} />
      )}
      {terms.length > 0 && (
        <ListRow
          title={t('freezes')}
          supporting={t(pauseWaiting ? 'deskPauseWaiting' : 'deskPauseHint')}
          onPress={() =>
            router.push({
              pathname: '/gym/[gymId]/freezes',
              params: { gymId: gym.id, memberId },
            })
          }
        />
      )}
    </Section>
  );
}

const amountOf = (receipt: GymAccount['receipts'][number]): number | null => {
  const amount = (receipt.snapshot as { amountPaise?: unknown } | null)?.amountPaise;
  return typeof amount === 'number' ? amount : null;
};

export function ReceiptsSection({ account }: { readonly account: GymAccount }) {
  const { gym } = useGym();
  const router = useRouter();
  return (
    <Section title={t('receipts')}>
      {account.receipts.length === 0 && <AppText tone="muted">{t('deskReceiptEmpty')}</AppText>}
      <Newest
        of={account.receipts}
        row={(receipt) => {
          const amount = amountOf(receipt);
          return (
            <ListRow
              key={receipt.id}
              title={amount === null ? receipt.number : inr(amount)}
              supporting={`${formatDate(localDateAt(new Date(receipt.issued_at), gym.timezone))} · ${receipt.number}`}
              onPress={() =>
                router.push({
                  pathname: '/gym/[gymId]/receipt',
                  params: { gymId: gym.id, memberId: account.member.id, receiptId: receipt.id },
                })
              }
            />
          );
        }}
      />
    </Section>
  );
}

export function VisitsSection({ account }: { readonly account: GymAccount }) {
  const { gym } = useGym();
  const today = localDateAt(new Date(), gym.timezone);
  return (
    <Section title={t('visits')}>
      {account.visits.length === 0 && <AppText tone="muted">{t('deskNoVisit')}</AppText>}
      <Newest
        of={account.visits}
        row={(v) => {
          const standing = standingOfVerification(v.verification);
          return (
            <ListRow
              key={v.id}
              title={dayName(v.local_date, today)}
              {...(usualStanding(standing) ? {} : { supporting: t(standingKey(standing)) })}
            />
          );
        }}
      />
    </Section>
  );
}
