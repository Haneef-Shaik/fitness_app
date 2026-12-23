import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { formatInviteCode, inviteCodeShapeOk } from '@fitlog/domain';
import {
  loadMyJoinRequests,
  needsStaffConfirmation,
  requestJoin,
  withdrawJoin,
  type JoinRequest,
  type MyJoinRequest,
} from '@/data/gym-join-api';
import { claimInvite, linkFailureKind, lookupInvite, type InviteClaim } from '@/data/gym-link-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Field, Screen, ShapeBadge } from '@/ui';
import { AskGym } from './AskGym';
import { WaitingForGym, type Waiting } from './WaitingForGym';

export interface LinkedGym {
  readonly gymId: string;
  /** Absent after a staff confirmation: the request does not tell the member their register id. */
  readonly memberId?: string;
  readonly gymName: string;
}

interface Props {
  /** A code a link carried: it fills the field and is never sent on its own. */
  initialCode?: string;
  /** The member chose to open their gym card after joining: the host refreshes access and navigates. */
  onLinked: (gym: LinkedGym) => void | Promise<void>;
  /** "Not now": nothing was claimed, so the host returns to where the member came from. */
  onDecline: () => void;
  /** Offered after joining when the host can open Gym permissions (N-05). */
  onOpenPermissions?: ((gym: LinkedGym) => void | Promise<void>) | undefined;
}

type Rejection = Extract<InviteClaim, { status: 'rejected' }>['reason'];
// `phone_unverified` is not a refusal here: it opens the request to the gym.
type Refusal =
  | Exclude<Rejection, 'phone_unverified'>
  | Extract<JoinRequest, { status: 'rejected' }>['reason'];
type Stage =
  | { name: 'code' }
  | { name: 'preview'; gymName: string }
  | { name: 'ask'; gymName: string }
  | { name: 'waiting'; waiting: Waiting }
  | { name: 'refused'; gymName: string; reason: Refusal }
  | { name: 'done'; gym: LinkedGym };

const REFUSAL: Readonly<Record<Refusal, readonly [CopyKey, CopyKey | null]>> = {
  use_verified_phone: ['joinRefusedMismatchTitle', 'joinRefusedMismatchBody'],
  invalid: ['joinInvalid', null],
  expired: ['joinExpired', null],
  phone_mismatch: ['joinRefusedMismatchTitle', 'joinRefusedMismatchBody'],
  not_adult: ['joinRefusedAdultTitle', 'joinRefusedAdultBody'],
  contact_gym: ['joinRefusedContactTitle', 'joinRefusedContactBody'],
  duplicate_identity: ['joinRefusedDuplicateTitle', 'joinRefusedDuplicateBody'],
};

const FAILURE: Readonly<Record<ReturnType<typeof linkFailureKind>, CopyKey>> = {
  rate_limited: 'joinRateLimited',
  not_active: 'joinNotActive',
  offline: 'gymLinkErrOffline',
  general: 'gymLinkErrGeneral',
};

/** What the last request of this account means on the code screen. A confirmed one is not news: the gym is already there. */
const LAST_REQUEST: Partial<Record<MyJoinRequest['status'], CopyKey>> = {
  declined: 'joinRequestDeclined',
  expired: 'joinRequestExpired',
  cancelled: 'joinRequestClosed',
};

const waitingFrom = (request: MyJoinRequest): Waiting | null =>
  request.status === 'pending' && request.matchCode
    ? {
        requestId: request.requestId,
        gymName: request.gymName,
        matchCode: request.matchCode,
        expiresAt: request.expiresAt,
      }
    : null;

/**
 * A-13a, A-13b and A-14: join a gym with the code its message carried. The code is checked for shape on the phone, the gym is
 * previewed by name only (nothing about the member before the claim is confirmed, PRD 14.1), and the claim is sent once, on
 * the member's confirmation. Every refusal the server gives has its own words. There is no health, trainer or diet choice
 * anywhere in it (PRD 16.1); declining sends nothing.
 *
 * G18.join: an account without a verified phone cannot be claimed by the phone check, so it asks the gym instead and then shows a
 * 6-digit code that an owner or manager types to confirm it. A request left open comes back on this screen.
 */
export function JoinGymFlow({ initialCode = '', onLinked, onDecline, onOpenPermissions }: Props) {
  const [code, setCode] = useState(formatInviteCode(initialCode));
  const [stage, setStage] = useState<Stage>({ name: 'code' });
  const [error, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastNote, setLastNote] = useState<CopyKey | null>(null);
  const [waitNote, setWaitNote] = useState<CopyKey | null>(null);
  const claiming = useRef(false);
  // A request left open (or closed by the gym) is shown when the screen is opened again; an invite opened by a link keeps its own code.
  const touched = useRef(false);

  useEffect(() => {
    if (initialCode) return;
    let current = true;
    loadMyJoinRequests().then(
      (requests) => {
        const [latest] = requests;
        if (!current || touched.current || !latest) return;
        const [waiting] = requests.flatMap((request) => waitingFrom(request) ?? []);
        if (waiting) setStage({ name: 'waiting', waiting });
        else setLastNote(LAST_REQUEST[latest.status] ?? null);
      },
      // Joining still works without the history: the server answers a repeat with the same pending request.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [initialCode]);

  async function check() {
    if (busy) return;
    if (!inviteCodeShapeOk(code)) return setProblem('joinCodeShape');
    touched.current = true;
    setLastNote(null);
    setBusy(true);
    setProblem(null);
    try {
      const found = await lookupInvite(code);
      if (found.status === 'valid') setStage({ name: 'preview', gymName: found.gymName });
      else setProblem(found.status === 'expired' ? 'joinExpired' : 'joinInvalid');
    } catch (failure) {
      setProblem(FAILURE[linkFailureKind(failure)]);
    } finally {
      setBusy(false);
    }
  }

  async function join(gymName: string) {
    if (claiming.current) return;
    claiming.current = true;
    setBusy(true);
    setProblem(null);
    try {
      if (await needsStaffConfirmation()) return setStage({ name: 'ask', gymName });
      const result = await claimInvite(code);
      if (result.status === 'rejected')
        setStage(
          result.reason === 'phone_unverified'
            ? { name: 'ask', gymName }
            : { name: 'refused', gymName, reason: result.reason },
        );
      else
        setStage({
          name: 'done',
          gym: { gymId: result.gymId, memberId: result.memberId, gymName: result.gymName },
        });
    } catch (failure) {
      setProblem(FAILURE[linkFailureKind(failure)]);
    } finally {
      claiming.current = false;
      setBusy(false);
    }
  }

  async function ask(gymName: string, shareEmail: boolean) {
    if (claiming.current) return;
    claiming.current = true;
    setBusy(true);
    setProblem(null);
    setWaitNote(null);
    try {
      const result = await requestJoin(code, shareEmail);
      if (result.status === 'rejected')
        setStage({ name: 'refused', gymName, reason: result.reason });
      else if (result.status === 'already_linked')
        setStage({
          name: 'done',
          gym: { gymId: result.gymId, memberId: result.memberId, gymName: result.gymName },
        });
      else setStage({ name: 'waiting', waiting: result });
    } catch (failure) {
      setProblem(FAILURE[linkFailureKind(failure)]);
    } finally {
      claiming.current = false;
      setBusy(false);
    }
  }

  /** Reads the request again. Confirmed opens the done screen; anything closed returns to the code with the reason. */
  async function recheck(waiting: Waiting) {
    if (claiming.current) return;
    claiming.current = true;
    setBusy(true);
    setProblem(null);
    setWaitNote(null);
    try {
      const mine = (await loadMyJoinRequests()).find((r) => r.requestId === waiting.requestId);
      if (mine?.status === 'confirmed')
        setStage({ name: 'done', gym: { gymId: mine.gymId, gymName: mine.gymName } });
      else if (mine && waitingFrom(mine)) setWaitNote('joinWaitStill');
      else {
        setLastNote(mine ? (LAST_REQUEST[mine.status] ?? null) : null);
        setStage({ name: 'code' });
      }
    } catch (failure) {
      setProblem(FAILURE[linkFailureKind(failure)]);
    } finally {
      claiming.current = false;
      setBusy(false);
    }
  }

  async function withdraw(waiting: Waiting) {
    if (claiming.current) return;
    claiming.current = true;
    setBusy(true);
    setProblem(null);
    setWaitNote(null);
    let refused = false;
    try {
      await withdrawJoin(waiting.requestId);
      setStage({ name: 'code' });
    } catch (failure) {
      refused = true;
      setProblem(FAILURE[linkFailureKind(failure)]);
    } finally {
      claiming.current = false;
      setBusy(false);
    }
    // The gym may have decided in the meantime: the request is read again and says what happened.
    if (refused) await recheck(waiting);
  }

  const another = () => {
    setStage({ name: 'code' });
    setProblem(null);
  };

  if (stage.name === 'done') return <Done gym={stage.gym} {...{ onLinked, onOpenPermissions }} />;
  if (stage.name === 'ask')
    return (
      <AskGym
        gymName={stage.gymName}
        busy={busy}
        error={error}
        onSend={(share) => void ask(stage.gymName, share)}
        onDecline={onDecline}
      />
    );
  if (stage.name === 'waiting')
    return (
      <WaitingForGym
        waiting={stage.waiting}
        busy={busy}
        notice={waitNote}
        error={error}
        onCheck={() => void recheck(stage.waiting)}
        onWithdraw={() => void withdraw(stage.waiting)}
        onContinue={onDecline}
      />
    );
  if (stage.name === 'refused')
    return <Refused reason={stage.reason} onAnother={another} onDecline={onDecline} />;
  if (stage.name === 'preview')
    return (
      <Preview
        gymName={stage.gymName}
        busy={busy}
        error={error}
        onJoin={() => void join(stage.gymName)}
        onDecline={onDecline}
      />
    );
  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <AppText variant="display" accessibilityRole="header">
          {t('joinTitle')}
        </AppText>
        <AppText tone="muted">{t('joinIntro')}</AppText>
      </View>
      {lastNote && <AppText accessibilityLiveRegion="polite">{t(lastNote)}</AppText>}
      <Field
        label={t('joinCodeLabel')}
        value={code}
        onChangeText={(text) => {
          setCode(formatInviteCode(text));
          setProblem(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={14}
        placeholder={t('joinCodePlaceholder')}
        returnKeyType="go"
        onSubmitEditing={() => void check()}
        {...(error ? { error: t(error) } : {})}
      />
      <AppText variant="caption" tone="muted">
        {t('joinCodeHint')}
      </AppText>
      <AppButton
        label={t('joinContinue')}
        loading={busy}
        disabled={busy}
        onPress={() => void check()}
      />
      <AppButton label={t('joinNotNow')} variant="outline" disabled={busy} onPress={onDecline} />
    </Screen>
  );
}

function Preview(props: {
  gymName: string;
  busy: boolean;
  error: CopyKey | null;
  onJoin: () => void;
  onDecline: () => void;
}) {
  const { gymName, busy, error, onJoin, onDecline } = props;
  return (
    <Screen>
      <Card tone="accent" radius="hero">
        <ShapeBadge icon="fitness_center" shape="cookie12" tone="tonal" />
        <AppText variant="headline" accessibilityRole="header">
          {tf('joinPreviewTitle', { gym: gymName })}
        </AppText>
        <AppText>{tf('joinPreviewIntro', { gym: gymName })}</AppText>
      </Card>
      <Card>
        <AppText variant="title">{t('joinKeepsTitle')}</AppText>
        <AppText>{t('joinKeepsBody')}</AppText>
      </Card>
      <Card tone="tonal">
        <AppText variant="title">{t('joinPrivateTitle')}</AppText>
        <AppText>{t('joinPrivateBody')}</AppText>
      </Card>
      <AppText tone="muted">{t('joinAdultNote')}</AppText>
      <AppText tone="muted">{t('joinPhoneNote')}</AppText>
      {error && (
        <AppText tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(error)}
        </AppText>
      )}
      <AppButton
        label={busy ? t('joinJoining') : tf('joinConfirm', { gym: gymName })}
        loading={busy}
        disabled={busy}
        onPress={onJoin}
      />
      <AppButton label={t('joinNotNow')} variant="outline" disabled={busy} onPress={onDecline} />
    </Screen>
  );
}

function Refused(props: { reason: Refusal; onAnother: () => void; onDecline: () => void }) {
  const [title, body] = REFUSAL[props.reason];
  const { theme } = useTheme();
  return (
    <Screen>
      <Card tone="high" radius="hero" style={{ gap: theme.spacing.md }}>
        <ShapeBadge icon="info" shape="cookie9" tone="neutral" />
        <AppText variant="headline" accessibilityRole="header">
          {t(title)}
        </AppText>
        {body && <AppText>{t(body)}</AppText>}
      </Card>
      <AppButton label={t('joinTryAnother')} onPress={props.onAnother} />
      <AppButton label={t('joinNotNow')} variant="outline" onPress={props.onDecline} />
    </Screen>
  );
}

function Done(props: Pick<Props, 'onLinked' | 'onOpenPermissions'> & { gym: LinkedGym }) {
  const { gym, onLinked, onOpenPermissions } = props;
  const [busy, setBusy] = useState(false);
  const go = async (action: (gym: LinkedGym) => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action(gym);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Card tone="accent" radius="hero">
        <ShapeBadge icon="check_circle" shape="clover4" tone="tonal" />
        <AppText variant="headline" accessibilityRole="header">
          {tf('joinDoneTitle', { gym: gym.gymName })}
        </AppText>
        <AppText>{t('joinDoneBody')}</AppText>
      </Card>
      <AppButton label={t('joinOpenCard')} loading={busy} onPress={() => void go(onLinked)} />
      {onOpenPermissions && (
        <AppButton
          label={t('permTitle')}
          variant="secondary"
          disabled={busy}
          onPress={() => void go(onOpenPermissions)}
        />
      )}
    </Screen>
  );
}
