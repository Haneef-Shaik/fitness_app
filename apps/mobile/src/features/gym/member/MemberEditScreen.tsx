import { useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { localDateAt } from '@fitlog/domain';
import { gymCommand, loadGymAccount, type GymMember } from '@/data/gym-api';
import { useDraft } from '@/data/useDraft';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Choice, Field, Header, Screen } from '@/ui';
import { useGym } from '../GymProvider';
import { useGymAccount } from '../hooks';
import { commandErrorKey, isSavedBefore } from '../screens/command-error';
import { SavedBefore } from '../screens/SavedBefore';
import { AccountPending } from './AccountPending';
import { DayField } from './DayField';
import { memberFormProblems, phoneToSend } from './member-form';

export function GymMemberEditScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  return memberId === 'new' ? <MemberForm /> : <ExistingMemberForm memberId={memberId} />;
}

function ExistingMemberForm({ memberId }: { memberId: string }) {
  const { account, failure, reload, refresh } = useGymAccount(memberId);
  return account ? (
    <MemberForm member={account.member} reread={async () => (await refresh()).member} />
  ) : (
    <AccountPending title={t('deskEditMember')} failure={failure} reload={reload} />
  );
}

/** What the form takes from the member's record: never kept on the phone unless staff change it (PRD 20.1.1). */
const FROM_RECORD = ['name', 'phone', 'email', 'notes', 'joinedOn', 'age'] as const;

const recordFields = (member?: GymMember) => ({
  name: member?.name ?? '',
  phone: member?.phone ?? '',
  email: member?.email ?? '',
  notes: member?.notes ?? '',
  age: member?.age_status ?? 'unknown',
});

function useMemberDraft(member?: GymMember) {
  const { gym } = useGym();
  return useDraft(
    `gym:${gym.id}:member:${member?.id ?? 'new'}`,
    {
      id: member?.id ?? Crypto.randomUUID(),
      operation: Crypto.randomUUID(),
      /** The revision this edit began from, or was last sent against, as text; empty until something is typed. */
      base: '',
      ...recordFields(member),
      joinedOn: member?.joined_on ?? localDateAt(new Date(), gym.timezone),
    },
    undefined,
    { fromServer: FROM_RECORD },
  );
}
type MemberDraft = ReturnType<typeof useMemberDraft>;

/**
 * A phone that belongs to someone else at the gym is refused with the same code as a record that changed (Postgres 40001, which
 * the public command hands on as PT409), so the server's words tell them apart. They are never shown.
 */
const CONFLICTS: readonly unknown[] = ['PT409', '40001'];
const isConflict = (error: unknown) =>
  CONFLICTS.includes((error as { code?: unknown } | null)?.code);
const samePhone = (error: unknown) =>
  isConflict(error) && /duplicate phone/i.test(String((error as { message?: unknown }).message));

type RecordFields = ReturnType<typeof recordFields>;
type Reread = () => Promise<GymMember>;

function useSaveMember(draft: MemberDraft, opened?: number, member?: GymMember, reread?: Reread) {
  const { gym } = useGym();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [shared, setShared] = useState(false);
  const [savedBefore, setSavedBefore] = useState(false);
  /** What the record holds now, once it turned out to have been changed by someone else. */
  const [theirs, setTheirs] = useState<RecordFields | null>(null);
  const sending = useRef(false);
  const value = draft.value;
  const phone = phoneToSend(value.phone) ?? '';
  const openMember = () =>
    router.replace({
      pathname: '/gym/[gymId]/member',
      params: { gymId: gym.id, memberId: value.id },
    });

  /** Someone else saved this member: takes in what they changed, so that staff see it before they send theirs again. */
  async function takeInTheirs(): Promise<CopyKey> {
    const latest = await reread?.().catch(() => null);
    // Not read: the draft keeps its old revision, so the server goes on refusing it.
    if (!latest) return 'ownErrChanged';
    setTheirs(recordFields(latest));
    draft.refill({ ...recordFields(latest), joinedOn: latest.joined_on });
    const next = { operation: Crypto.randomUUID(), base: String(latest.revision) };
    draft.setValue((d) => ({ ...d, ...next }));
    return 'deskChangedUpdated';
  }

  async function save(reviewSharedPhone: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    setShared(false);
    const send = (operation: string, expectedRevision: number | undefined) =>
      gymCommand(
        gym.id,
        'member.save',
        {
          memberId: value.id,
          expectedRevision,
          name: value.name.trim(),
          phone,
          email: value.email.trim(),
          ageStatus: value.age,
          joinedOn: value.joinedOn,
          notes: value.notes,
          noticeVersion: 'development-notice:v1',
          // The server replaces the tags with what it is sent, so an edit that left them out would erase them.
          ...(member ? { tags: member.tags ?? [] } : {}),
          ...(reviewSharedPhone ? { reviewSharedPhone: true } : {}),
        },
        operation,
      );
    const revision = value.base === '' ? opened : Number(value.base);
    // Kept with the operation: if this answer is lost and the form opened again, the record may have moved on more than once.
    if (revision !== undefined) draft.setValue((d) => ({ ...d, base: String(revision) }));
    try {
      try {
        await send(value.operation, revision);
      } catch (error) {
        if (!isSavedBefore(error)) throw error;
        // A new member's form can hold somebody else by now, so it is never saved over the member the earlier try added.
        if (revision === undefined) {
          await draft.clear();
          setSavedBefore(true);
          return;
        }
        // An earlier edit was saved and its answer lost, so what the form holds now is a change to that record. One that has
        // moved on further was changed by someone else too, and the server says so. Kept in the draft: this answer can be lost too.
        const saved = (await loadGymAccount(gym.id, value.id)).member.revision;
        const next = {
          operation: Crypto.randomUUID(),
          base: String(Math.min(saved, revision + 1)),
        };
        draft.setValue((d) => ({ ...d, ...next }));
        await send(next.operation, Number(next.base));
      }
      await draft.clear();
      openMember();
    } catch (error) {
      if (samePhone(error) && !reviewSharedPhone) return setShared(true);
      const key = commandErrorKey(error);
      setProblem(key === 'ownErrChanged' ? await takeInTheirs() : key);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return { save, busy, problem, shared, savedBefore, theirs, openMember };
}

function MemberForm({ member, reread }: { member?: GymMember; reread?: Reread }) {
  const { gym, can } = useGym();
  const draft = useMemberDraft(member);
  // The record is read again whenever the screen is returned to; the edit still began from this one.
  const [opened] = useState(member?.revision);
  const { save, busy, problem, shared, savedBefore, theirs, openMember } = useSaveMember(
    draft,
    opened,
    member,
    reread,
  );
  const [tried, setTried] = useState(false);
  const value = draft.value;
  const problems = memberFormProblems(value);
  const today = localDateAt(new Date(), gym.timezone);
  const set = (patch: Partial<typeof value>) =>
    draft.setValue((d) => ({ ...d, base: d.base || String(opened ?? ''), ...patch }));
  /** Under a field staff changed too: what is saved there now, so that sending theirs is a choice. */
  const savedNow = (field: keyof RecordFields, show: (value: string) => string = (v) => v) =>
    theirs && theirs[field] !== value[field] ? (
      <AppText variant="caption" tone="muted">
        {theirs[field] === ''
          ? t('deskSavedNowEmpty')
          : tf('deskSavedNow', { value: show(theirs[field]) })}
      </AppText>
    ) : null;
  const errorOf = (key: CopyKey | undefined) => (tried && key ? { error: t(key) } : {});
  const optional = (key: CopyKey) => tf('deskOptional', { label: t(key) });
  // The same roles the server lets put one phone on two members (a parent and a child, say).
  const mayShare = can('membership.issue');

  if (savedBefore)
    return (
      <Screen>
        <Header title={t('addMember')} back />
        <SavedBefore label={t('deskSavedSeeMember')} onOpen={openMember} />
      </Screen>
    );
  return (
    <Screen>
      <Header title={t(member ? 'deskEditMember' : 'addMember')} back />
      {!member && <AppText tone="muted">{t('deskOnlyName')}</AppText>}
      <Field
        label={t('memberName')}
        value={value.name}
        autoCapitalize="words"
        autoComplete="off"
        onChangeText={(name) => set({ name })}
        {...errorOf(problems.name)}
      />
      {savedNow('name')}
      <Field
        label={optional('phone')}
        value={value.phone}
        inputMode="tel"
        autoComplete="off"
        onChangeText={(phone) => set({ phone })}
        {...errorOf(problems.phone)}
      />
      {savedNow('phone')}
      <Field
        label={optional('email')}
        value={value.email}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        onChangeText={(email) => set({ email })}
        {...errorOf(problems.email)}
      />
      {savedNow('email')}
      <AgeChoice value={value.age} onChange={(age) => set({ age })} />
      {savedNow('age', (age) => t(age === 'adult' ? 'adult' : 'unknown'))}
      {member ? (
        <AppText tone="muted">{tf('deskJoinedOn', { date: formatDate(member.joined_on) })}</AppText>
      ) : (
        <DayField
          label={t('joinedOn')}
          value={value.joinedOn}
          onChange={(joinedOn) => set({ joinedOn })}
          today={today}
          min={`${Number(today.slice(0, 4)) - 30}-01-01`}
          max={today}
        />
      )}
      <Field
        label={optional('administrativeNotes')}
        value={value.notes}
        multiline
        onChangeText={(notes) => set({ notes })}
      />
      {savedNow('notes')}
      <AppText variant="caption" tone="muted">
        {t('operationalPrivacy')}
      </AppText>
      {shared && (
        <Banner
          kind="warning"
          message={t(mayShare ? 'deskPhoneShared' : 'deskPhoneSharedAsk')}
          {...(mayShare
            ? { actionLabel: t('deskPhoneSharedYes'), onAction: () => void save(true) }
            : {})}
        />
      )}
      {problem && <Banner kind="error" message={t(problem)} />}
      <AppButton
        label={t('save')}
        loading={busy}
        onPress={() => {
          setTried(true);
          // A number they already share was agreed to when it was first saved, so an edit that leaves it alone does not ask again.
          const kept = mayShare && !!member?.phone && phoneToSend(value.phone) === member.phone;
          if (Object.keys(problems).length === 0) void save(kept);
        }}
      />
    </Screen>
  );
}

function AgeChoice(props: {
  readonly value: string;
  readonly onChange: (age: 'adult' | 'unknown') => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="label">{t('ageStatus')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {(['adult', 'unknown'] as const).map((age) => (
          <Choice
            key={age}
            label={t(age)}
            selected={props.value === age}
            onPress={() => props.onChange(age)}
          />
        ))}
      </View>
    </View>
  );
}
