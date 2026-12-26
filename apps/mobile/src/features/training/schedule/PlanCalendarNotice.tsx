import { useState } from 'react';
import { useRouter } from 'expo-router';
import { localDateAt, type Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { AppText, Banner, Dialog } from '@/ui';
import { ActionFailure, useAction } from '../parts/use-action';
import { leftoverPlans, planCalendar } from './plan-schedule';
import { putOnCalendar, useAdopting } from './use-adopt-plan';

/**
 * What stands between a plan in use and Today showing its workouts, with the one tap that settles it. Nothing is drawn for a
 * plan already on the calendar, unless another plan's workouts are still there too.
 */
export function PlanCalendarNotice({ programme }: { programme: Programme }) {
  const { data, profile, store, offline } = useMember();
  const router = useRouter();
  const { run, busy: finishing, failure } = useAction();
  const busy = useAdopting(programme.id) || finishing;
  const today = localDateAt(new Date(), profile.timezone);
  const state = planCalendar(programme, data.occurrences, today);
  const edit = () => router.push({ pathname: '/programme-edit', params: { id: programme.id } });

  if (state === 'needs_exercises' || state === 'needs_days')
    return (
      <Banner
        kind="info"
        message={t(state === 'needs_days' ? 'planNeedsDays' : 'planNeedsExercises')}
        actionLabel={t(state === 'needs_days' ? 'planChooseDays' : 'addExercise')}
        onAction={edit}
      />
    );
  if (state === 'unscheduled' && busy)
    return (
      <AppText tone="muted" accessibilityLiveRegion="polite">
        {t('planAddingToCalendar')}
      </AppText>
    );
  if (state === 'unscheduled')
    return (
      <>
        <Banner
          testID="plan-not-on-calendar"
          kind="info"
          title={t('planNotOnCalendar')}
          message={t(offline ? 'planNotOnCalendarOffline' : 'planNotOnCalendarBody')}
          {...(offline
            ? {}
            : {
                actionLabel: t('planAddToCalendar'),
                onAction: () =>
                  void run(() => putOnCalendar(store, programme.id, today, profile.timezone)),
              })}
        />
        <ActionFailure failure={failure} />
      </>
    );
  const left = leftoverPlans(data.programmes, data.occurrences, today).find(
    (p) => p.id !== programme.id,
  );
  if (!left) return null;
  return <LeftoverPlan plan={left} />;
}

/** The plan used before still has workouts coming up: one confirmed tap archives it, which takes them off the calendar. */
function LeftoverPlan({ plan }: { plan: Programme }) {
  const { store } = useMember();
  const { run, busy, failure } = useAction();
  const [asking, setAsking] = useState(false);
  const archive = () => {
    setAsking(false);
    void run(async () => {
      await store.archiveProgramme(plan.id);
      void store.sync();
    });
  };
  return (
    <>
      <Banner
        kind="info"
        message={tf('planLeftover', { name: plan.name })}
        {...(busy
          ? {}
          : {
              actionLabel: tf('planArchive', { name: plan.name }),
              onAction: () => setAsking(true),
            })}
      />
      <ActionFailure failure={failure} />
      <Dialog
        visible={asking}
        title={tf('planArchive', { name: plan.name })}
        message={t('trainProgArchiveBody')}
        confirmLabel={t('trainProgArchiveTitle')}
        cancelLabel={t('planKeepBoth')}
        onCancel={() => setAsking(false)}
        onConfirm={archive}
      />
    </>
  );
}
