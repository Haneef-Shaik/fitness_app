import type { ReactNode } from 'react';
import { View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon, ListRow } from '@/ui';
import { useGym } from '../GymProvider';
import type { Dashboard } from '../dashboard';
import { useRegister } from '../screens/use-register';
import { useGymOpen } from '../use-gym-open';
import { setupSteps, type SetupStep } from './setup-steps';

const WORDS: Readonly<Record<SetupStep, { title: CopyKey; hint: CopyKey }>> = {
  plan: { title: 'deskStepPlan', hint: 'deskStepPlanHint' },
  members: { title: 'deskStepMembers', hint: 'deskStepMembersHint' },
  payment: { title: 'deskStepPayment', hint: 'deskStepPaymentHint' },
};
const ONE = { limit: 1, archived: 'active' } as const;

/**
 * A new gym's first three jobs, ticked from its own records, and gone once they are done. The desk's jobs (`children`) need
 * a member, so they join once there is one.
 */
export function SetupSteps({
  data,
  children,
}: {
  readonly data: Dashboard;
  readonly children: ReactNode;
}) {
  const { gym, plans } = useGym();
  const { theme } = useTheme();
  const open = useGymOpen();
  // "Active members" counts running memberships, so someone just added is only in the member list.
  const register = useRegister(gym.id, ONE);
  if (register.state.status === 'loading') return null;
  const steps = setupSteps({
    plans: plans.filter((p) => !p.archived).length,
    members: Math.max(data.activeMembers, register.rows.length),
    payments: data.money?.recentPayments.length ?? 0,
  });
  const done = steps.filter((s) => s.done).length;
  const go: Readonly<Record<SetupStep, () => void>> = {
    plan: () => open.screen('plans'),
    members: open.newMember,
    payment: () => open.screen('payment'),
  };
  const hasMembers = steps.some((s) => s.step === 'members' && s.done);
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
      {hasMembers && children}
    </>
  );
}
