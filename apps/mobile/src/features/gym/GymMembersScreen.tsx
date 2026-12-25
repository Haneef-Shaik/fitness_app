import { useState } from 'react';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { localDateAt, addDays } from '@fitlog/domain';
import { gymCommand, type GymMember } from '@/data/gym-api';
import { queueGymCommand } from '@/data/gym-outbox';
import { useDraft } from '@/data/useDraft';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Field, Header, Screen } from '@/ui';
import { useGym } from './GymProvider';
import { useGymAccount, gymAccountBalance, inr } from './hooks';
import { UnlinkSection } from './UnlinkAccount';
import { roleLabelKey } from './roles';
import { commandErrorKey } from './screens/command-error';

export { RegisterListScreen as GymMembersScreen } from './screens/RegisterListScreen';
export function GymMemberEditScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  return memberId === 'new' ? <GymMemberForm /> : <ExistingMemberForm memberId={memberId} />;
}
function ExistingMemberForm({ memberId }: { memberId: string }) {
  const { account, error } = useGymAccount(memberId);
  return account ? (
    <GymMemberForm member={account.member} />
  ) : (
    <Screen>
      <Header title={t('edit')} back />
      <AppText>{error || t('loadingData')}</AppText>
    </Screen>
  );
}
/** What the form takes from the member's record: never kept on the phone unless staff change it (PRD 20.1.1). */
const FROM_RECORD = ['name', 'phone', 'email', 'notes', 'joinedOn', 'age'] as const;
function GymMemberForm({ member }: { member?: GymMember }) {
  const { gym, role } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const draft = useDraft(
    `gym:${gym.id}:member:${member?.id ?? 'new'}`,
    {
      id: member?.id ?? Crypto.randomUUID(),
      operation: Crypto.randomUUID(),
      name: member?.name ?? '',
      phone: member?.phone ?? '',
      email: member?.email ?? '',
      joinedOn: member?.joined_on ?? localDateAt(new Date(), gym.timezone),
      notes: member?.notes ?? '',
      age: member?.age_status ?? 'unknown',
    },
    undefined,
    { fromServer: FROM_RECORD },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      await gymCommand(
        gym.id,
        'member.save',
        {
          memberId: draft.value.id,
          expectedRevision: member?.revision,
          name: draft.value.name,
          phone: draft.value.phone,
          email: draft.value.email,
          ageStatus: draft.value.age,
          joinedOn: draft.value.joinedOn,
          notes: draft.value.notes,
          noticeVersion: 'development-notice:v1',
        },
        draft.value.operation,
      );
      await draft.clear();
      router.replace({
        pathname: '/gym/[gymId]/member',
        params: { gymId: gym.id, memberId: draft.value.id },
      });
    } catch (e) {
      setError(t(commandErrorKey(e)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen>
      <Header title={t(member ? 'edit' : 'addMember')} back />
      {(['name', 'phone', 'email', 'joinedOn', 'notes'] as const).map((key) => (
        <Field
          key={key}
          label={t(key === 'name' ? 'memberName' : key === 'notes' ? 'administrativeNotes' : key)}
          value={draft.value[key]}
          onChangeText={(v) => draft.setValue((d) => ({ ...d, [key]: v }))}
          multiline={key === 'notes'}
        />
      ))}
      <AppText variant="label">{t('ageStatus')}</AppText>
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        {(['adult', 'unknown'] as const).map((age) => (
          <Choice
            key={age}
            label={t(age)}
            selected={draft.value.age === age}
            onPress={() => draft.setValue((d) => ({ ...d, age }))}
          />
        ))}
      </View>
      <AppText variant="caption" tone="muted">
        {t(roleLabelKey(role))} · {t('operationalPrivacy')}
      </AppText>
      {!!error && <AppText tone="error">{error}</AppText>}
      <AppButton
        label={t('save')}
        loading={busy}
        onPress={() => {
          void save();
        }}
      />
    </Screen>
  );
}
export function GymMemberScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { gym, role, can } = useGym();
  const { store } = useMember();
  const router = useRouter();
  const { account, error, setError, refresh } = useGymAccount(memberId);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [message, setMessage] = useState('');
  if (!account)
    return (
      <Screen>
        <Header title={t('members')} back />
        <AppText>{error || t('loadingData')}</AppText>
      </Screen>
    );
  const balance = gymAccountBalance(account);
  const member = account.member;
  const staff = role !== 'member';
  const manager = can('membership.issue');
  async function visit() {
    try {
      await queueGymCommand(store, gym.id, 'visit.record', {
        memberId,
        visitId: Crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      });
      setMessage(t('pendingSync'));
    } catch (e) {
      setError(t(commandErrorKey(e)));
    }
  }
  return (
    <Screen>
      <Header
        title={member.name}
        back
        {...(staff
          ? {
              action: t('edit'),
              onAction: () =>
                router.push({
                  pathname: '/gym/[gymId]/member-edit',
                  params: { gymId: gym.id, memberId },
                }),
            }
          : {})}
      />
      <AppText tone="muted">
        #{member.number} · {member.phone ?? t(member.age_status === 'adult' ? 'adult' : 'unknown')}
      </AppText>
      <Card>
        <AppText variant="label">{t('dues')}</AppText>
        <AppText variant="number">{inr(balance.due)}</AppText>
        <AppText>
          {t('credit')}: {inr(balance.credit)}
        </AppText>
        <AppText tone="muted">
          {t('charges')}: {inr(balance.charges)} · {t('ownCollectedAllTime')}:{' '}
          {inr(balance.principal)}
        </AppText>
        {account.creditLabel === 'pending_membership_approval' && (
          <AppText tone="muted">{t('ownCreditPending')}</AppText>
        )}
      </Card>
      {account.memberships.map((m) => (
        <Card key={m.id}>
          <AppText variant="title">{t('membership')}</AppText>
          <AppText>
            {formatDate(m.starts_on)} — {t('validThrough')} {formatDate(addDays(m.ends_on, -1))}
          </AppText>
          {m.cancelled_on && (
            <AppText tone="muted">
              {t('cancel')} · {formatDate(m.cancelled_on)}
            </AppText>
          )}
        </Card>
      ))}
      <AppText tone="muted">{t('operationalPrivacy')}</AppText>
      <AppButton
        label={t('freezes')}
        variant="secondary"
        onPress={() =>
          router.push({ pathname: '/gym/[gymId]/freezes', params: { gymId: gym.id, memberId } })
        }
      />
      {staff && (
        <>
          <AppButton
            label={t('recordPayment')}
            onPress={() =>
              router.push({ pathname: '/gym/[gymId]/payment', params: { gymId: gym.id, memberId } })
            }
          />
          {manager && (
            <AppButton
              label={t('issueMembership')}
              variant="secondary"
              disabled={member.archived}
              onPress={() =>
                router.push({
                  pathname: '/gym/[gymId]/membership',
                  params: { gymId: gym.id, memberId },
                })
              }
            />
          )}
          {can('membership.renew') && (
            <AppButton
              label={t('ownMembersRenew')}
              variant="secondary"
              disabled={member.archived}
              onPress={() =>
                router.push({ pathname: '/gym/[gymId]/renew', params: { gymId: gym.id, memberId } })
              }
            />
          )}
          {can('membership.request') && (
            <AppButton
              label={t('ownMembersRequest')}
              variant="secondary"
              disabled={member.archived}
              onPress={() =>
                router.push({
                  pathname: '/gym/[gymId]/request',
                  params: { gymId: gym.id, memberId },
                })
              }
            />
          )}
          {can('membership.approve') && (account.requests ?? []).length > 0 && (
            <AppButton
              label={t('ownMembersRequests')}
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: '/gym/[gymId]/requests',
                  params: { gymId: gym.id, memberId },
                })
              }
            />
          )}
          {can('charge.reverse') && (
            <AppButton
              label={t('ownMembersCorrect')}
              variant="outline"
              onPress={() =>
                router.push({
                  pathname: '/gym/[gymId]/correction',
                  params: { gymId: gym.id, memberId },
                })
              }
            />
          )}
          <AppButton
            label={t('markVisit')}
            variant="secondary"
            disabled={member.archived}
            onPress={() => {
              void visit();
            }}
          />
          <AppButton
            label={t(member.archived ? 'restore' : 'archive')}
            variant="secondary"
            onPress={() => setConfirmArchive(true)}
          />
        </>
      )}
      {/* The component stays mounted after it unlinks, so it can say what happened. */}
      {staff && can('membership.approve') && (
        <UnlinkSection
          linked={member.linked_user_id != null}
          gymId={gym.id}
          memberId={memberId}
          memberName={member.name}
          revision={member.revision}
          onUnlinked={refresh}
        />
      )}
      {confirmArchive && (
        <Card>
          <AppText>
            {t(member.archived ? 'restore' : 'archive')} · {member.name}
          </AppText>
          <AppButton
            label={t('confirm')}
            onPress={() => {
              void gymCommand(gym.id, 'member.archive', {
                memberId,
                expectedRevision: member.revision,
                archived: !member.archived,
              })
                .then(async () => {
                  setConfirmArchive(false);
                  await refresh();
                })
                .catch((e: unknown) => setError(t(commandErrorKey(e))));
            }}
          />
          <AppButton
            label={t('cancel')}
            variant="secondary"
            onPress={() => setConfirmArchive(false)}
          />
        </Card>
      )}
      <AppText variant="title">{t('receipts')}</AppText>
      {account.receipts.map((receipt) => (
        <AppButton
          key={receipt.id}
          label={receipt.number}
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: '/gym/[gymId]/receipt',
              params: { gymId: gym.id, memberId, receiptId: receipt.id },
            })
          }
        />
      ))}
      <AppText variant="title">{t('visits')}</AppText>
      {account.visits.slice(0, 10).map((v) => (
        <AppText key={v.id}>
          {formatDate(v.local_date)} ·{' '}
          {v.verification === 'staff_verified' ? t('staffVerified') : t('needsAttention')}
        </AppText>
      ))}
      {!!message && <AppText>{message}</AppText>}
      {!!error && <AppText tone="error">{error}</AppText>}
    </Screen>
  );
}
