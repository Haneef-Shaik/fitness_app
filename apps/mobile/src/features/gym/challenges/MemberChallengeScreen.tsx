import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { loadChallenges } from '@/data/gym-challenges-api';
import { useGym } from '@/features/gym/GymProvider';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { formatDate, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { Chip, Header, ListRow, Screen, StatePanel } from '@/ui';
import { ChallengePanel } from './ChallengePanel';
import { featured, TITLE_KEYS } from './challenge-view';
import { StreakCard } from './StreakCard';

/**
 * N-07 (G22.app; PRD 17, AC25): the gym's challenge and my standing, my private streak and the way to refer a friend. The gym's
 * challenge is optional; the streak needs none. Every name on a board is the server's masked one.
 */
export function MemberChallengeScreen() {
  const { gym } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  // A change the member makes reads everything again from nothing: a standing just left is never drawn from the last answer.
  const [version, setVersion] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const { state, reload } = useLoad(() => loadChallenges(gym.id), [gym.id, version]);
  const today = localDateAt(new Date(), gym.timezone);

  return (
    <Screen>
      <Header title={t('chlTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {({ challenges }) => {
          const shown = challenges.find((c) => c.id === picked) ?? featured(challenges, today);
          if (!shown) {
            return <StatePanel kind="empty" title={t('chlNoneTitle')} body={t('chlNoneBody')} />;
          }
          return (
            <>
              {challenges.length > 1 && (
                <View
                  accessibilityLabel={t('chlPickLabel')}
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
                >
                  {challenges.map((c) => (
                    <Chip
                      key={c.id}
                      // Two challenges of one title are told apart by the day each began.
                      label={
                        challenges.filter((other) => other.title === c.title).length > 1
                          ? `${t(TITLE_KEYS[c.title])} · ${formatDate(c.startsOn)}`
                          : t(TITLE_KEYS[c.title])
                      }
                      selected={c.id === shown.id}
                      onPress={() => setPicked(c.id)}
                    />
                  ))}
                </View>
              )}
              <ChallengePanel
                key={shown.id}
                gymId={gym.id}
                gymName={gym.name}
                challenge={shown}
                today={today}
                onChanged={() => setVersion((n) => n + 1)}
              />
            </>
          );
        }}
      </LoadGate>
      <StreakCard gymId={gym.id} gymName={gym.name} />
      <ListRow
        title={t('chlReferRow')}
        supporting={t('chlReferRowHint')}
        onPress={() => router.push({ pathname: '/gym/[gymId]/refer', params: { gymId: gym.id } })}
      />
    </Screen>
  );
}
