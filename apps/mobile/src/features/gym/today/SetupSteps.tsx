import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { loadRegister } from '@/data/gym-register-api';
import { useTheme } from '@/theme';
import { AppText, Icon, ListRow } from '@/ui';
import { useGym } from '../GymProvider';
import type { Dashboard } from '../dashboard';
import { useGymOpen } from '../use-gym-open';
import { setupSteps, type SetupStep } from './setup-steps';

const WORDS: Readonly<Record<SetupStep, { title: CopyKey; hint: CopyKey }>> = {
  plan: { title: 'deskStepPlan', hint: 'deskStepPlanHint' },
  members: { title: 'deskStepMembers', hint: 'deskStepMembersHint' },
  payment: { title: 'deskStepPayment', hint: 'deskStepPaymentHint' },
};
const ONE = { limit: 1, archived: 'active' } as const;

/**
 * Whether the gym has a member yet. "Active members" counts running memberships, so someone just added is only in the member
 * list. It is read again with every new set of figures, which come each time Today is opened; null until the first answer.
 */
function useHasMember(data: Dashboard): 'yes' | 'no' | 'unknown' | null {
  const { gym } = useGym();
  const [listed, setListed] = useState<'yes' | 'no' | 'unknown' | null>(null);
  useEffect(() => {
    if (data.activeMembers > 0) return undefined;
    let active = true;
    loadRegister(gym.id, ONE).then(
      (page) => active && setListed(page.rows.length > 0 ? 'yes' : 'no'),
      () => active && setListed((was) => was ?? 'unknown'),
    );
    return () => {
      active = false;
    };
  }, [gym.id, data]);
  return data.activeMembers > 0 ? 'yes' : listed;
}

/**
 * A new gym's first three jobs, ticked from its own records, and gone once they are done. The desk's jobs (`children`) need
 * a member, so they stay away only while the gym is known to have none.
 */
export function SetupSteps({
  data,
  children,
}: {
  readonly data: Dashboard;
  readonly children: ReactNode;
}) {
  const { plans } = useGym();
  const { theme } = useTheme();
  const open = useGymOpen();
  const hasMember = useHasMember(data);
  if (hasMember === null) return null;
  const steps = setupSteps({
    plans: plans.filter((p) => !p.archived).length,
    members: hasMember === 'yes' ? 1 : 0,
    payments: data.money?.recentPayments.length ?? 0,
  });
  const done = steps.filter((s) => s.done).length;
  const go: Readonly<Record<SetupStep, () => void>> = {
    plan: () => open.screen('plans'),
    members: open.newMember,
    payment: () => open.screen('payment'),
  };
  return (
    <>
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">{t('deskStepsTitle')}</AppText>
        <AppText tone="muted">{tf('deskStepsCount', { done, total: steps.length })}</AppText>
        {steps.map(({ step, done: ticked }) => (
          <ListRow
            key={step}
            title={t(WORDS[step].title)}
            supporting={t(WORDS[step].hint)}
            {...(ticked
              ? {
                  trailingText: t('deskStepDone'),
                  leading: <Icon name="check" role="onSurface" size={theme.dimensions.icon} />,
                }
              : { onPress: go[step] })}
          />
        ))}
      </View>
      {hasMember !== 'no' && children}
    </>
  );
}
