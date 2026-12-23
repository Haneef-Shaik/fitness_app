import { useState } from 'react';
import { View } from 'react-native';
import { CHALLENGE_RULES } from '@fitlog/domain';
import { loadStandings, type Challenge, type Standings } from '@/data/gym-challenges-api';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, WavyProgress } from '@/ui';
import { adjustmentText, TITLE_KEYS, toFinish, wordsFor } from './challenge-view';
import { Board } from './Podium';
import { ShareCardSheet, type Achievement } from './ShareCardSheet';

type Mine = NonNullable<Standings['you']>;

function achievements(you: Mine, challenge: Challenge): Achievement[] {
  return [
    {
      key: 'visits',
      label: t('chlShareVisits'),
      figure: formatNumber(you.count),
      caption: wordsFor(you.count, 'chlShareVisitsCaptionOne', 'chlShareVisitsCaption'),
    },
    {
      key: 'rank',
      label: t('chlShareRank'),
      figure: tf('chlShareRankFigure', { rank: you.rank }),
      caption: tf('chlShareRankCaption', { title: t(TITLE_KEYS[challenge.title]) }),
    },
  ];
}

/** Where I stand: the ring towards the target, my rank and what is left to finish. */
function YouCard({ you, target }: { readonly you: Mine; readonly target: number }) {
  const { theme } = useTheme();
  const left = toFinish(target, you.count);
  const progress = tf('chlProgress', { count: you.count, target });
  return (
    <Card>
      <AppText variant="label" tone="muted">
        {t('chlYourStanding')}
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: theme.spacing.lg,
        }}
      >
        <WavyProgress
          variant="circular"
          value={you.count / target}
          label={progress}
          valueText={progress}
        >
          <AppText variant="number">{formatNumber(you.count)}</AppText>
        </WavyProgress>
        <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
          <AppText variant="headline">{tf('chlYouRank', { rank: you.rank })}</AppText>
          <AppText tone="muted">{progress}</AppText>
          <AppText variant="title" tone="accent">
            {left > 0 ? tf('chlToFinish', { count: left }) : t('chlReached')}
          </AppText>
        </View>
      </View>
    </Card>
  );
}

/** The standings of a challenge I opted in to, and the way to share mine. Only mounted while I am in it. */
export function MyStanding({
  gymId,
  gymName,
  challenge,
}: {
  readonly gymId: string;
  readonly gymName: string;
  readonly challenge: Challenge;
}) {
  const { state, reload } = useLoad(
    () => loadStandings(gymId, challenge.id),
    [gymId, challenge.id],
  );
  const [sharing, setSharing] = useState(false);
  return (
    <LoadGate state={state} onRetry={reload}>
      {({ you, rows }) => (
        <>
          {you && <YouCard you={you} target={challenge.target} />}
          {/* Opted in but not on the board: the server left this member out (for instance after an age correction). */}
          {!you && <AppText tone="muted">{t('chlNotListed')}</AppText>}
          <AppText variant="title" accessibilityRole="header">
            {t('chlBoard')}
          </AppText>
          <Board
            rows={rows.map(({ rank, displayName, count, isYou }) => ({
              rank,
              displayName,
              count,
              isYou,
            }))}
          />
          <AppText tone="muted">{t('chlRule')}</AppText>
          {you?.adjustments.map((adjustment) => (
            <AppText key={adjustment.localDate} tone="muted">
              {adjustmentText(adjustment)}
            </AppText>
          ))}
          {you && <AppButton label={t('chlShare')} icon="star" onPress={() => setSharing(true)} />}
          {sharing && you && (
            <ShareCardSheet
              visible
              gymName={gymName}
              memberName={you.displayName === CHALLENGE_RULES.fallbackName ? null : you.displayName}
              achievements={achievements(you, challenge)}
              onDismiss={() => setSharing(false)}
            />
          )}
        </>
      )}
    </LoadGate>
  );
}
