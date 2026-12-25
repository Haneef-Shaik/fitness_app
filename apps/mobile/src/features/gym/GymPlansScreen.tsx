import { useRef, useState } from 'react';
import { gymCommand, type GymPlan } from '@/data/gym-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Header, Screen, StatePanel } from '@/ui';
import { useGym } from './GymProvider';
import { inr } from './hooks';
import { PlanForm } from './plans/PlanForm';
import { pauseText, planLength } from './plans/plan-words';
import { commandErrorKey } from './screens/command-error';

export { GymMembershipScreen } from './screens/MembershipFormScreen';

/** What the gym sells: the plans a membership can start from. Archived ones stay at the end, because old memberships name them. */
export function GymPlansScreen() {
  const { gym, plans, can, refresh } = useGym();
  const manager = can('plan.manage');
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const sending = useRef(false);
  const ordered = [...plans.filter((p) => !p.archived), ...plans.filter((p) => p.archived)];

  async function toggleArchive(plan: GymPlan) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      await gymCommand(gym.id, 'plan.save', {
        planId: plan.id,
        baseVersion: plan.version,
        code: plan.code,
        name: plan.name,
        feePaise: plan.fee_paise,
        durationValue: plan.duration_value,
        durationUnit: plan.duration_unit,
        freezeDays: plan.freeze_days,
        archived: !plan.archived,
      });
      await refresh();
    } catch (error) {
      setProblem(commandErrorKey(error));
    } finally {
      sending.current = false;
    }
  }

  return (
    <Screen>
      <Header title={t('plans')} back />
      {problem && <Banner kind="error" message={t(problem)} />}
      {adding ? (
        <PlanForm
          onSaved={async () => {
            await refresh();
            setAdding(false);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : plans.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t('deskPlansEmpty')}
          body={t('deskPlansEmptyBody')}
          {...(manager ? { action: { label: t('newPlan'), onPress: () => setAdding(true) } } : {})}
        />
      ) : (
        manager && <AppButton label={t('newPlan')} onPress={() => setAdding(true)} />
      )}
      {ordered.map((plan) => (
        <Card key={plan.id}>
          <AppText variant="title">{plan.name}</AppText>
          <AppText>
            {inr(plan.fee_paise)} · {planLength(plan)}
          </AppText>
          <AppText tone="muted">
            {pauseText(plan.freeze_days)} · {tf('deskPlanCode', { code: plan.code })}
          </AppText>
          {plan.archived && <AppText tone="muted">{t('archived')}</AppText>}
          {manager && (
            <AppButton
              label={t(plan.archived ? 'restore' : 'archive')}
              variant="outline"
              onPress={() => void toggleArchive(plan)}
            />
          )}
        </Card>
      ))}
    </Screen>
  );
}
