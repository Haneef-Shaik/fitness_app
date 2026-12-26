import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt } from '@fitlog/domain';
import type { GymAccount } from '@/data/gym-api';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Header, ListRow, Screen } from '@/ui';
import { useGym } from '../GymProvider';
import { gymAccountBalance, inr, useGymAccount } from '../hooks';
import { isCurrentRead } from '../roster/roster-policy';
import { renewalTarget } from '../screens/renewal';
import { UnlinkSection } from '../UnlinkAccount';
import { MarkResult } from '../visits/MarkResult';
import { useMarkVisit } from '../visits/use-mark-visit';
import { AccountPending } from './AccountPending';
import { ArchiveMember } from './ArchiveMember';
import { mainAction, membershipNow, visitedOn } from './member-state';
import { MemberMainActions } from './MemberMainActions';
import { MembershipSection, ReceiptsSection, Section, VisitsSection } from './MemberSections';
import { MemberStatusCard } from './MemberStatusCard';

/**
 * O-04: one member. What they hold and owe comes first, then the one action that state asks for, then the record; what is done
 * once a year sits at the end. A linked member who opens it sees their own record and no staff action.
 */
export function GymMemberScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { role } = useGym();
  const { account, readAt, failure, reload, refresh } = useGymAccount(memberId);
  if (!account) return <AccountPending title={t('members')} failure={failure} reload={reload} />;
  return role === 'member' ? (
    <OwnRecord account={account} />
  ) : (
    <StaffRecord account={account} readAt={readAt} refresh={refresh} />
  );
}

function MemberLine({ account }: { readonly account: GymAccount }) {
  const { member } = account;
  const detail = [
    ...(member.phone ? [member.phone] : []),
    ...(member.age_status === 'adult' ? [] : [t('unknown')]),
  ].join(' · ');
  return (
    <AppText tone="muted">
      {detail === ''
        ? `#${member.number}`
        : tf('deskMemberLine', { number: member.number, detail })}
    </AppText>
  );
}

function OwnRecord({ account }: { readonly account: GymAccount }) {
  const { gym } = useGym();
  const today = localDateAt(new Date(), gym.timezone);
  return (
    <Screen>
      <Header title={account.member.name} back />
      <MemberLine account={account} />
      <MemberStatusCard
        account={account}
        now={membershipNow(account, today)}
        hereToday={visitedOn(account.visits, today)}
      />
      <AppText tone="muted">{t('operationalPrivacy')}</AppText>
      <MembershipSection account={account} main={null} />
      <ReceiptsSection account={account} />
      <VisitsSection account={account} />
    </Screen>
  );
}

function StaffRecord(props: {
  readonly account: GymAccount;
  readonly readAt: number | null;
  readonly refresh: () => Promise<GymAccount>;
}) {
  const { account, readAt, refresh } = props;
  const { member } = account;
  const { gym, can } = useGym();
  const router = useRouter();
  const marking = useMarkVisit();
  const [archiving, setArchiving] = useState(false);
  const today = localDateAt(new Date(), gym.timezone);
  const now = membershipNow(account, today);
  const mark = marking.markOf(member.id);
  const hereToday = visitedOn(account.visits, today) || marking.isMarked(member.id);
  const main = mainAction({
    archived: member.archived,
    membership: now.kind,
    hasEarlierTerm: renewalTarget(account.memberships) !== null,
    due: gymAccountBalance(account).due,
    requestWaiting: (account.requests ?? []).some((r) => r.status === 'pending'),
    canIssue: can('membership.issue'),
    canRequest: can('membership.request'),
  });

  // A page left open since yesterday is read again first; if it cannot be, the list saved on this phone and its 24 hours decide.
  async function visit() {
    const current =
      isCurrentRead(readAt, Date.now()) ||
      (await refresh().then(
        () => true,
        () => false,
      ));
    await marking.mark(member.id, current ? 'server' : 'roster');
  }

  // The server took the mark: read the record again, so the visit is in it.
  const accepted = mark?.status === 'confirmed' ? mark.id : null;
  const listed = visitedOn(account.visits, today);
  useEffect(() => {
    if (accepted !== null && !listed) void refresh().catch(() => undefined);
  }, [accepted, listed, refresh]);

  return (
    <Screen>
      <Header
        title={member.name}
        back
        action={t('edit')}
        onAction={() =>
          router.push({
            pathname: '/gym/[gymId]/member-edit',
            params: { gymId: gym.id, memberId: member.id },
          })
        }
      />
      <MemberLine account={account} />
      <MemberStatusCard account={account} now={now} hereToday={hereToday} />
      <MarkResult mark={mark} name={member.name} problem={marking.problem} />
      <MemberMainActions
        memberId={member.id}
        main={main}
        returning={renewalTarget(account.memberships) !== null}
        here={hereToday}
        saving={marking.saving}
        onVisit={() => void visit()}
        onRestore={() => setArchiving(true)}
      />
      <MembershipSection account={account} main={main} />
      <ReceiptsSection account={account} />
      <VisitsSection account={account} />
      <OtherActions account={account} refresh={refresh} onArchive={() => setArchiving(true)} />
      <ArchiveMember
        member={member}
        asking={archiving}
        onClose={() => setArchiving(false)}
        onDone={refresh}
      />
      <AppText tone="muted">{t('operationalPrivacy')}</AppText>
    </Screen>
  );
}

/** What is needed rarely, or cannot be taken back lightly: last on the page, each with its own question. */
function OtherActions(props: {
  readonly account: GymAccount;
  readonly refresh: () => Promise<GymAccount>;
  readonly onArchive: () => void;
}) {
  const { account, refresh, onArchive } = props;
  const { member } = account;
  const { gym, can } = useGym();
  const router = useRouter();
  const balance = gymAccountBalance(account);
  return (
    <Section title={t('deskOther')}>
      <AppText tone="muted">
        {tf('deskMoneyTotals', {
          charges: inr(balance.charges),
          received: inr(balance.principal),
        })}
      </AppText>
      {can('charge.reverse') && (
        <ListRow
          title={t('ownMembersCorrect')}
          supporting={t('deskCorrectHint')}
          onPress={() =>
            router.push({
              pathname: '/gym/[gymId]/correction',
              params: { gymId: gym.id, memberId: member.id },
            })
          }
        />
      )}
      {/* The component stays mounted after it unlinks, so it can say what happened. */}
      {can('membership.approve') && (
        <UnlinkSection
          linked={member.linked_user_id != null}
          gymId={gym.id}
          memberId={member.id}
          memberName={member.name}
          revision={member.revision}
          onUnlinked={refresh}
        />
      )}
      {!member.archived && (
        <AppButton label={t('deskArchive')} variant="danger" onPress={onArchive} />
      )}
    </Section>
  );
}
