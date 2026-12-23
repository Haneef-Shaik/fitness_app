import { useState } from 'react';
import { memberCommand, type Challenge } from '@/data/gym-challenges-api';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Card, Dialog, ShapeBadge } from '@/ui';
import { dateRange, phaseOf, phaseText, TITLE_KEYS } from './challenge-view';
import { ErrorLine } from './ErrorLine';
import { JoinSheet } from './JoinSheet';
import { MyStanding } from './MyStanding';
import { useCommand } from './use-command';

/**
 * One challenge as a member meets it. Before opting in: its dates, target and totals, and no names. After: the standings.
 * Leaving stays possible when it has closed, and takes the standing and the share action away at once (PRD 17).
 */
export function ChallengePanel({
  gymId,
  gymName,
  challenge,
  today,
  onChanged,
}: {
  readonly gymId: string;
  readonly gymName: string;
  readonly challenge: Challenge;
  readonly today: string;
  readonly onChanged: () => void;
}) {
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const command = useCommand(onChanged);
  const enrolled = challenge.you?.enrolled === true;

  async function leave() {
    setLeaving(false);
    const done = await command.run(`leave:${challenge.id}`, (id) =>
      memberCommand({
        id,
        gymId,
        kind: 'challenge.leave',
        payload: { challengeId: challenge.id },
      }),
    );
    if (done) onChanged();
  }

  return (
    <>
      <Card tone="accent" radius="hero">
        <ShapeBadge icon="trophy" shape="cookie12" tone="tonal" />
        <AppText variant="headline" accessibilityRole="header">
          {t(TITLE_KEYS[challenge.title])}
        </AppText>
        <AppText>{dateRange(challenge)}</AppText>
        <AppText variant="title">{phaseText(challenge, today)}</AppText>
        <AppText>{tf('chlTargetLine', { target: challenge.target })}</AppText>
      </Card>
      {enrolled ? (
        <MyStanding gymId={gymId} gymName={gymName} challenge={challenge} />
      ) : (
        <>
          <Card>
            <AppText variant="title">
              {tf('chlSummary', {
                people: challenge.participants,
                visits: challenge.countedVisits,
              })}
            </AppText>
            {challenge.reachedTarget > 0 && (
              <AppText>{tf('chlReachedCount', { count: challenge.reachedTarget })}</AppText>
            )}
            {phaseOf(challenge, today) !== 'closed' && (
              <AppText tone="muted">{t('chlJoinPitch')}</AppText>
            )}
          </Card>
          {phaseOf(challenge, today) !== 'closed' && (
            <AppButton label={t('chlJoin')} icon="trophy" onPress={() => setJoining(true)} />
          )}
        </>
      )}
      <ErrorLine copyKey={command.error} />
      {enrolled && (
        <AppButton
          label={t('chlLeave')}
          variant="outline"
          loading={command.busy}
          onPress={() => setLeaving(true)}
        />
      )}
      <Dialog
        visible={leaving}
        title={t('chlLeaveTitle')}
        message={t('chlLeaveBody')}
        confirmLabel={t('chlLeaveConfirm')}
        cancelLabel={t('chlStay')}
        onConfirm={() => void leave()}
        onCancel={() => setLeaving(false)}
      />
      {joining && (
        <JoinSheet
          gymId={gymId}
          challengeId={challenge.id}
          onDismiss={() => setJoining(false)}
          onJoined={onChanged}
        />
      )}
    </>
  );
}
