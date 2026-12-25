import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { localDateAt, type SetupAnswers } from '@fitlog/domain';
import { scheduleProgramme } from '@/data/api';
import { useMember } from '@/data/MemberProvider';
import { StarterList } from '@/features/training/programmes/StarterList';
import { availableStarters } from '@/features/training/programmes/starters';
import { suggestStarter } from '@/features/training/programmes/suggest-starter';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Screen, StatePanel } from '@/ui';
import { NoteCard, ProgressBar, TextLink } from './AuthParts';
import { withDeadline } from './deadline';
import { loadAccountSnapshot } from './onboarding-api';
import { progressOf } from './setup-plan';

/** How long the suggestion may hold the list back: the starters themselves are already on the phone. */
const ANSWERS_WAIT_MS = 4000;

/**
 * A-09: the starting plan, led by the starter that fits what the member said in the setup. The library arrives with the first
 * sync, so until that has ended one way or the other the screen says it is looking, not that there is nothing. The member can
 * build their own or go on at any time.
 */
export function PlanOffer({
  estimates,
  onBuild,
  onLater,
  onStarter,
}: {
  estimates: boolean;
  onBuild: () => void;
  onLater: () => void;
  /** A starter was added; `scheduled` says whether its workouts are on the calendar too. */
  onStarter: (scheduled: boolean) => void;
}) {
  const { profile, data, store, lastLoadedAt, offline, authPaused, error } = useMember();
  const { theme } = useTheme();
  const answers = useSetupAnswers(profile.id);
  const starters = availableStarters(data.exercises);
  const offered = starters.length > 0;
  const synced = lastLoadedAt !== null || offline || authPaused || Boolean(error);
  const looking = answers === null || (!offered && !synced);
  // A plan someone starts with belongs on Today, which shows scheduled workouts only. Scheduling needs the server, so without
  // it the plan is still theirs and the next screen says where to schedule it.
  const startFromToday = async (programmeId: string) => {
    const scheduled = await withDeadline(
      store.onlineWrite(async () => {
        await store.sync(); // the server must hold the programme before it can schedule it
        const saved = store.getSnapshot().data.programmes.find((p) => p.id === programmeId);
        if (!saved) throw new Error('Programme missing');
        const today = localDateAt(new Date(), profile.timezone);
        await scheduleProgramme(saved.id, saved.version, today, profile.timezone);
      }),
    ).then(
      () => true,
      () => false,
    );
    onStarter(scheduled);
  };
  const suggested = answers ? suggestStarter(starters, answers) : null;
  return (
    <Screen fill>
      <ProgressBar {...progressOf('plan', estimates)} />
      <AppText variant="headline" accessibilityRole="header">
        {t('authPlanTitle')}
      </AppText>
      <AppText tone="muted">{t('authPlanBody')}</AppText>
      {looking ? (
        <StatePanel kind="loading" title={t('authPlanFinding')} />
      ) : offered ? (
        <StarterList
          onChosen={startFromToday}
          {...(suggested && answers.schedule
            ? { suggested: { slug: suggested.slug, trainingDays: answers.schedule.trainingDays } }
            : {})}
        />
      ) : (
        <NoteCard body={t('authPlanStarters')} />
      )}
      <View style={{ flexGrow: 1 }} />
      <View style={{ gap: theme.spacing.md }}>
        <AppButton
          label={t('authPlanBuild')}
          // One main action a screen: the suggested plan when there is one.
          variant={looking || suggested ? 'outline' : 'primary'}
          onPress={onBuild}
        />
        <TextLink label={t('authPlanLater')} onPress={onLater} />
      </View>
    </Screen>
  );
}

/** What the member said in the setup, or null while it loads. Answers that cannot be read are no answers. */
function useSetupAnswers(userId: string): SetupAnswers | null {
  const [answers, setAnswers] = useState<SetupAnswers | null>(null);
  useEffect(() => {
    let active = true;
    void withDeadline(loadAccountSnapshot({ userId, emailVerified: true }), ANSWERS_WAIT_MS).then(
      (snapshot) => active && setAnswers(snapshot.answers),
      () => active && setAnswers({}),
    );
    return () => {
      active = false;
    };
  }, [userId]);
  return answers;
}
