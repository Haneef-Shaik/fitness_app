import { View } from 'react-native';
import type { SessionInstance, WorkoutSession } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AiProposalCard, AppButton, AppText, Chip } from '@/ui';
import { loadText, type WeightUnit } from './logger-model';
import {
  actionKey,
  canAnswer,
  hasNumber,
  reasonText,
  ruleKey,
  stepChoices,
  targetText,
  workingSets,
} from './progression-model';

export interface TargetCardProps {
  workout: WorkoutSession;
  instance: SessionInstance;
  unit: WeightUnit;
  /** The next set is to be marked as the all-out set when it is logged. */
  topSetArmed: boolean;
  onAnswer: (decision: 'pending' | 'accepted' | 'overridden') => void;
  onStep: (step: number) => void;
  onArmTopSet: () => void;
  onMarkTopSet: (setId: string | null) => void;
}

/** AP-3: this exercise's next target and why, in the coach's violet. Nothing is used until the member takes it. */
export function TargetCard({
  workout,
  instance,
  unit,
  topSetArmed,
  onAnswer,
  onStep,
  onArmTopSet,
  onMarkTopSet,
}: TargetCardProps) {
  const { theme } = useTheme();
  const state = instance.progression;
  const rule = instance.prescription?.progression;
  if (!state || !rule) return null;
  const open = canAnswer(workout, instance.id);
  const common = {
    testID: 'progression-target',
    label: tf('progressionLabel', {
      action: t(actionKey[state.action]),
      rule: t(ruleKey[rule.kind]),
    }),
    title: targetText(state.proposed, unit),
    detail: reasonText(state, unit),
  };
  const done = workingSets(workout, instance.id);
  const planned = instance.prescription?.sets ?? 0;
  const last = done.at(-1);
  const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.spacing.sm };
  return (
    <View style={{ gap: theme.spacing.sm }}>
      {state.decision === 'pending' ? (
        <AiProposalCard
          {...common}
          {...(open && hasNumber(state.proposed)
            ? {
                actions: [
                  {
                    label: t('progressionUse'),
                    variant: 'primary' as const,
                    onPress: () => onAnswer('accepted'),
                  },
                  { label: t('progressionKeep'), onPress: () => onAnswer('overridden') },
                ] as const,
              }
            : {})}
        />
      ) : (
        <AiProposalCard
          {...common}
          state={state.decision === 'accepted' ? 'accepted' : 'dismissed'}
          stateText={t(state.decision === 'accepted' ? 'progressionUsing' : 'progressionKeeping')}
        />
      )}
      {open && state.decision !== 'pending' && (
        <AppButton
          label={t('progressionChange')}
          variant="secondary"
          onPress={() => onAnswer('pending')}
        />
      )}
      {open && state.reason === 'confirm_step' && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="label" tone="muted">
            {t('progressionStepTitle')}
          </AppText>
          <View style={row}>
            {stepChoices(unit).map((step) => {
              const kg = unit === 'lb' ? step * 0.45359237 : step;
              const label = tf('progressionStepChoice', { load: loadText(kg, unit) });
              return <Chip key={step} label={label} onPress={() => onStep(step)} />;
            })}
          </View>
        </View>
      )}
      {rule.kind === 'amrap' && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="bodySmall" tone="muted">
            {t('progressionTopSetHint')}
          </AppText>
          {done.length === planned - 1 && (
            <Chip label={t('progressionTopSetNext')} selected={topSetArmed} onPress={onArmTopSet} />
          )}
          {last && done.length >= planned && (
            <Chip
              label={t('progressionTopSetLast')}
              selected={state.amrapSetId === last.id}
              onPress={() => onMarkTopSet(state.amrapSetId === last.id ? null : last.id)}
            />
          )}
        </View>
      )}
    </View>
  );
}
