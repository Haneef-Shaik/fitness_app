import { useRef, useState } from 'react';
import { localDateAt } from '@fitlog/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  linkFailureKind,
  setUtilityMessages,
  unlinkGym,
  type MyGymCard,
} from '@/data/gym-link-api';
import { clearCachedCard } from '@/data/gym-card-cache';
import { forgetLinkedGym } from '@/data/gym-linked-cache';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { SwitchRow } from '@/features/settings/parts';
import { linkedMemberId } from '@/shell/linked-member';
import { useShell } from '@/shell/ShellProvider';
import { ErrorState } from '@/states/ErrorState';
import { NotFoundState } from '@/states/NotFoundState';
import { AppButton, AppText, Card, Dialog, Header, Screen, ShapeBadge, StatePanel } from '@/ui';
import { useMyGymCard } from './use-my-gym-card';

const FAILURE: Readonly<Record<ReturnType<typeof linkFailureKind>, CopyKey>> = {
  rate_limited: 'joinRateLimited',
  not_active: 'joinNotActive',
  offline: 'gymLinkErrOffline',
  general: 'gymLinkErrGeneral',
};

/**
 * N-05: Gym permissions. It explains who owns what (the gym its operational records; the member their own training, food, body
 * data, goals and photos, which gym staff can never read, PRD 16.1) and offers the only operational choices that exist: the
 * gym's utility messages, and leaving the gym. There is no trainer, body-sharing, diet or health switch, and nothing here can
 * turn staff access to private data on (GT03 was removed). Each choice is one append-only event on the server.
 */
export function GymPermissionsScreen() {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const shell = useShell();
  const { gyms } = shell;
  const router = useRouter();
  const id = gymId.toLowerCase();
  const linked = linkedMemberId(shell, id) !== null;
  const { store } = useMember();
  const { card, failure, reload } = useMyGymCard(linked ? id : null, store, { drawKept: false });

  if (gyms.status === 'loading' && !linked) {
    return (
      <Screen>
        <Header title={t('permTitle')} back />
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  if (!linked) {
    return (
      <Screen>
        <Header title={t('permTitle')} back />
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  }
  if (card === null) {
    return (
      <Screen>
        <Header title={t('permTitle')} back />
        {failure ? (
          <ErrorState referenceId={failure.referenceId} error={failure.error} onRetry={reload} />
        ) : (
          <StatePanel kind="loading" title={t('loadingData')} />
        )}
      </Screen>
    );
  }
  return <Permissions card={card} gymId={id} />;
}

function Permissions({ card, gymId }: { card: MyGymCard; gymId: string }) {
  const router = useRouter();
  const { refresh } = useShell();
  const { store } = useMember();
  const gym = card.gym.name;
  // What the server answered to a change made here; until then, what the card held.
  const [answered, setAnswered] = useState<boolean | null>(null);
  const messages = answered ?? card.permissions.utilityMessages;
  const [error, setError] = useState<CopyKey | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function toggle(next: boolean) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      setAnswered(await setUtilityMessages(gymId, next));
    } catch (failure) {
      setError(FAILURE[linkFailureKind(failure)]);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function leave() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    setAsking(false);
    try {
      await unlinkGym(gymId);
      // The kept copy of the card goes with the link (G19.app); a check-in still waiting is the gym's to refuse, not the phone's to hide.
      await clearCachedCard(store, gymId).catch(() => undefined);
      await forgetLinkedGym(store, gymId).catch(() => undefined);
      refresh();
      router.replace('/today');
    } catch (failure) {
      setError(FAILURE[linkFailureKind(failure)]);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('permTitle')} back />
      <Card tone="accent" radius="hero">
        <ShapeBadge icon="lock" shape="cookie9" tone="tonal" />
        <AppText variant="headline" accessibilityRole="header">
          {gym}
        </AppText>
        {card.permissions.linkedSince !== null && (
          <AppText>
            {tf('permSince', {
              date: formatDate(
                localDateAt(new Date(card.permissions.linkedSince), card.gym.timezone),
              ),
            })}
          </AppText>
        )}
      </Card>
      <Card>
        <AppText variant="title">{t('permGymTitle')}</AppText>
        <AppText>{tf('permGymBody', { gym })}</AppText>
      </Card>
      <Card tone="tonal">
        <AppText variant="title">{t('permPrivateTitle')}</AppText>
        <AppText>{tf('permPrivateBody', { gym })}</AppText>
      </Card>
      <SwitchRow
        title={t('permMessagesTitle')}
        supporting={tf('permMessagesBody', { gym })}
        icon="notifications"
        value={messages}
        disabled={busy}
        onChange={(next) => void toggle(next)}
      />
      {error && (
        <AppText tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(error)}
        </AppText>
      )}
      <Card>
        <AppText variant="title">{t('permLeaveTitle')}</AppText>
        <AppText>{tf('permLeaveBody', { gym })}</AppText>
        <AppButton
          label={tf('permLeave', { gym })}
          variant="outline"
          disabled={busy}
          onPress={() => setAsking(true)}
        />
      </Card>
      <Dialog
        visible={asking}
        title={tf('permLeaveConfirmTitle', { gym })}
        message={t('permLeaveConfirmBody')}
        confirmLabel={t('permLeaveConfirm')}
        cancelLabel={t('permStay')}
        onConfirm={() => void leave()}
        onCancel={() => setAsking(false)}
      />
    </Screen>
  );
}
