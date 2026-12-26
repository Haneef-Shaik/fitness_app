import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { gymCommand, type GymPlan } from '@/data/gym-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Header, Screen, StatePanel } from '@/ui';
import { useGym } from './GymProvider';
import { inr } from './hooks';
import { PlanForm } from './plans/PlanForm';
import { pauseText, planLength } from './plans/plan-words';
import { commandErrorKey, readAgain } from './screens/command-error';

export { GymMembershipScreen } from './screens/MembershipFormScreen';

/** What the gym sells: the plans a membership can start from. Archived ones stay at the end, because old memberships name them. */
export function GymPlansScreen() {
  const { gym, plans, can, refresh } = useGym();
  const manager = can('plan.manage');
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  /** Something was saved, and the plans on show are from before it. */
  const [behind, setBehind] = useState(false);
  const sending = useRef(false);
  /** One operation for one change to one version of a plan, so that a try after a lost answer is not a second change. */
  const operations = useRef(new Map<string, string>());
  const ordered = [...plans.filter((p) => !p.archived), ...plans.filter((p) => p.archived)];

  const reread = async () => setBehind(!(await readAgain(refresh)));

  async function toggleArchive(plan: GymPlan) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    const change = `${plan.id}:${plan.version}`;
    const operation = operations.current.get(change) ?? Crypto.randomUUID();
    operations.current.set(change, operation);
    try {
      const payload = {
        planId: plan.id,
        baseVersion: plan.version,
        code: plan.code,
        name: plan.name,
        feePaise: plan.fee_paise,
        durationValue: plan.duration_value,
        durationUnit: plan.duration_unit,
        freezeDays: plan.freeze_days,
        archived: !plan.archived,
      };
      await gymCommand(gym.id, 'plan.save', payload, operation);
      await reread();
    } catch (error) {
      const key = commandErrorKey(error);
      // Changed on another phone: read again, or every later try would name the old version.
      const updated = key === 'ownErrChanged' && (await readAgain(refresh));
      setProblem(updated ? 'deskChangedUpdated' : key);
    } finally {
      sending.current = false;
    }
  }

  return (
    <Screen>
      <Header title={t('plans')} back />
      {problem && <Banner kind="error" message={t(problem)} />}
      {behind && (
        <Banner
          kind="warning"
          message={t('deskSavedNotRead')}
          actionLabel={t('tryAgain')}
          onAction={() => void reread()}
        />
      )}
      {adding ? (
        <PlanForm
          onSaved={() => {
            setAdding(false);
            void reread();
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
