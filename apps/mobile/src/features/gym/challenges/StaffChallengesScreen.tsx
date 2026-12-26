import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { localDateAt } from '@fitlog/domain';
import {
  challengeCommand,
  loadChallenges,
  loadStandings,
  type Challenge,
} from '@/data/gym-challenges-api';
import { useGym } from '@/features/gym/GymProvider';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, Dialog, Header, Screen, ShapeBadge, StatePanel } from '@/ui';
import { dateRange, phaseText, TITLE_KEYS } from './challenge-view';
import { ErrorLine } from './ErrorLine';
import { NewChallengeForm } from './NewChallengeForm';
import { Board } from './Podium';
import { StatTiles } from './StatTiles';
import { useCommand } from './use-command';

/** The standings as the server masks them; register ids and visit times are not drawn. */
function Standings({ gymId, challengeId }: { gymId: string; challengeId: string }) {
  const { state, reload } = useLoad(() => loadStandings(gymId, challengeId), [gymId, challengeId]);
  return (
    <LoadGate state={state} onRetry={reload}>
      {({ rows }) =>
        rows.length === 0 ? (
          <AppText tone="muted">{t('chlStandingsNone')}</AppText>
        ) : (
          <>
            <Board
              rows={rows.map(({ rank, displayName, count }) => ({
                rank,
                displayName,
                count,
                isYou: false,
              }))}
            />
            <AppText tone="muted">{t('chlRule')}</AppText>
          </>
        )
      }
    </LoadGate>
  );
}

function ChallengeCard({
  gymId,
  challenge,
  today,
  onChanged,
}: {
  readonly gymId: string;
  readonly challenge: Challenge;
  readonly today: string;
  readonly onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const command = useCommand(onChanged);

  async function close() {
    setClosing(false);
    const done = await command.run(`close:${challenge.id}`, (id) =>
      challengeCommand({
        id,
        gymId,
        kind: 'challenge.close',
        payload: { challengeId: challenge.id },
      }),
    );
    if (done) onChanged();
  }

  return (
    <Card radius="hero">
      <ShapeBadge
        icon="trophy"
        shape="clover4"
        tone={challenge.status === 'active' ? 'accent' : 'neutral'}
      />
      <AppText variant="title" accessibilityRole="header">
        {t(TITLE_KEYS[challenge.title])}
      </AppText>
      <AppText>{dateRange(challenge)}</AppText>
      <AppText tone="accent" variant="label">
        {phaseText(challenge, today)}
      </AppText>
      <StatTiles
        stats={[
          { key: 'people', label: t('chlPeople'), count: challenge.participants },
          { key: 'visits', label: t('chlVisitDays'), count: challenge.countedVisits },
          { key: 'target', label: t('chlOnTarget'), count: challenge.reachedTarget },
        ]}
      />
      <AppButton
        label={open ? t('chlStandingsHide') : t('chlStandingsShow')}
        variant="secondary"
        onPress={() => setOpen((now) => !now)}
      />
      {open && <Standings gymId={gymId} challengeId={challenge.id} />}
      <ErrorLine copyKey={command.error} />
      {challenge.status === 'active' && (
        <AppButton
          label={t('chlClose')}
          variant="outline"
          loading={command.busy}
          onPress={() => setClosing(true)}
        />
      )}
      <Dialog
        visible={closing}
        title={t('chlCloseTitle')}
        message={t('chlCloseBody')}
        confirmLabel={t('chlCloseConfirm')}
        cancelLabel={t('chlKeepOpen')}
        onConfirm={() => void close()}
        onCancel={() => setClosing(false)}
      />
    </Card>
  );
}

/**
 * O-18 (G22.app): the owner or a manager opens and closes attendance challenges and reads the standings. No control here
 * enrols a member, edits a challenge or gives a point: members choose for themselves (PRD 17).
 */
export function StaffChallengesScreen() {
  const { gym } = useGym();
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [nextId, setNextId] = useState(() => Crypto.randomUUID());
  const { state, reload } = useLoad(() => loadChallenges(gym.id), [gym.id, version]);
  const today = localDateAt(new Date(), gym.timezone);
  const changed = () => setVersion((n) => n + 1);
  const added = () => {
    setNextId(Crypto.randomUUID());
    changed();
  };
  return (
    <Screen>
      <Header title={t('chlStaffTitle')} back />
      <AppButton
        label={adding ? t('chlCancel') : t('chlNew')}
        icon={adding ? 'close' : 'add'}
        variant={adding ? 'outline' : 'primary'}
        onPress={() => setAdding((now) => !now)}
      />
      {adding && (
        <NewChallengeForm
          gymId={gym.id}
          timezone={gym.timezone}
          challengeId={nextId}
          onSavedBefore={added}
          onCreated={() => {
            setAdding(false);
            added();
          }}
        />
      )}
      <LoadGate state={state} onRetry={reload}>
        {({ challenges }) =>
          challenges.length === 0 ? (
            <StatePanel kind="empty" title={t('chlStaffNone')} />
          ) : (
            challenges.map((challenge) => (
              <ChallengeCard
                key={challenge.id}
                gymId={gym.id}
                challenge={challenge}
                today={today}
                onChanged={changed}
              />
            ))
          )
        }
      </LoadGate>
    </Screen>
  );
}
