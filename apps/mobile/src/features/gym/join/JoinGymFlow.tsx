import { useRef, useState } from 'react';
import { View } from 'react-native';
import { formatInviteCode, inviteCodeShapeOk } from '@fitlog/domain';
import {
  claimInvite,
  linkFailureKind,
  lookupInvite,
  type InviteClaim,
} from '@/data/gym-link-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Field, Screen, ShapeBadge } from '@/ui';

export interface LinkedGym {
  readonly gymId: string;
  readonly memberId: string;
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
type Stage =
  | { name: 'code' }
  | { name: 'preview'; gymName: string }
  | { name: 'refused'; gymName: string; reason: Rejection }
  | { name: 'done'; gym: LinkedGym };

const REFUSAL: Readonly<Record<Rejection, readonly [CopyKey, CopyKey | null]>> = {
  invalid: ['joinInvalid', null],
  expired: ['joinExpired', null],
  phone_unverified: ['joinRefusedUnverifiedTitle', 'joinRefusedUnverifiedBody'],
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

/**
 * A-13a, A-13b and A-14: join a gym with the code its message carried. The code is checked for shape on the phone, the gym is
 * previewed by name only (nothing about the member before the claim is confirmed, PRD 14.1), and the claim is sent once, on
 * the member's confirmation. Every refusal the server gives has its own words. There is no health, trainer or diet choice
 * anywhere in it (PRD 16.1); declining sends nothing.
 */
export function JoinGymFlow({ initialCode = '', onLinked, onDecline, onOpenPermissions }: Props) {
  const [code, setCode] = useState(formatInviteCode(initialCode));
  const [stage, setStage] = useState<Stage>({ name: 'code' });
  const [error, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const claiming = useRef(false);

  async function check() {
    if (busy) return;
    if (!inviteCodeShapeOk(code)) return setProblem('joinCodeShape');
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
      const result = await claimInvite(code);
      if (result.status === 'rejected')
        setStage({ name: 'refused', gymName, reason: result.reason });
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

  const another = () => {
    setStage({ name: 'code' });
    setProblem(null);
  };

  if (stage.name === 'done') return <Done gym={stage.gym} {...{ onLinked, onOpenPermissions }} />;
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

function Refused(props: { reason: Rejection; onAnother: () => void; onDecline: () => void }) {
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
