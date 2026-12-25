import { View } from 'react-native';
import type { ProgressionState, SessionInstance, WorkoutSession } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Chip } from '@/ui';
import { aimText, loadText, type WeightUnit } from './logger-model';
import {
  adviceText,
  canAnswer,
  hasQuestion,
  reasonText,
  stepChoices,
  targetText,
  workingSets,
} from './progression-model';

export interface TargetCardProps {
  workout: WorkoutSession;
  instance: SessionInstance;
  unit: WeightUnit;
  /** Every planned set is logged: there is nothing left to aim for, only an all-out set to mark. */
  done: boolean;
  /** The next set is to be marked as the all-out set when it is logged. */
  topSetArmed: boolean;
  onAnswer: (decision: 'pending' | 'accepted' | 'overridden') => void;
  onStep: (step: number) => void;
  onArmTopSet: () => void;
  onMarkTopSet: (setId: string | null) => void;
}

/**
 * What to aim for on this exercise. A plan with nothing to compare yet gets one quiet line. Once an earlier workout
 * suggests a change (AP-3), a small card asks; it stays quieter than Log set, and nothing is used until the member
 * takes it. The rules are arithmetic, so the card does not wear the coach's violet.
 */
export function TargetCard(props: TargetCardProps) {
  const { theme } = useTheme();
  const { workout, instance, unit, done } = props;
  const state = instance.progression;
  const open = canAnswer(workout, instance.id);
  const aim = done ? null : aimText(instance);
  if (!state || !instance.prescription?.progression) return <AimLine text={aim} />;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      {!done && hasQuestion(state) && (open || !asksStep(state)) ? (
        <Suggestion {...props} state={state} open={open} />
      ) : (
        <AimLine
          text={aim ?? (done || state.reason === 'no_history' ? null : reasonText(state, unit))}
        />
      )}
      {instance.prescription.progression.kind === 'amrap' && (
        <AllOutSet {...props} marked={state.amrapSetId} />
      )}
    </View>
  );
}

/** The next weight waits for the member's own smallest step, so that is the only question asked. */
const asksStep = (state: ProgressionState) =>
  state.reason === 'confirm_step' && state.decision === 'pending';

function AimLine({ text }: { text: string | null }) {
  return text ? (
    <AppText testID="set-aim" variant="bodyMedium" tone="muted">
      {text}
    </AppText>
  ) : null;
}

function Suggestion({
  state,
  open,
  unit,
  onAnswer,
  onStep,
}: TargetCardProps & { state: ProgressionState; open: boolean }) {
  const { theme } = useTheme();
  const pending = state.decision === 'pending';
  const row = { flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.spacing.sm } as const;
  return (
    <View
      testID="progression-target"
      style={{
        paddingHorizontal: theme.spacing.md,
        paddingTop: theme.spacing.sm,
        paddingBottom: open ? theme.spacing.xs : theme.spacing.sm,
        borderRadius: theme.radius.list,
        backgroundColor: theme.colors.surfaceContainer,
      }}
    >
      <AppText variant="titleMedium">
        {asksStep(state)
          ? t('progressionStepTitle')
          : pending
            ? adviceText(state, unit)
            : targetText(state.proposed, unit)}
      </AppText>
      <AppText variant="bodySmall" tone="muted">
        {pending
          ? reasonText(state, unit)
          : t(state.decision === 'accepted' ? 'progressionUsing' : 'progressionKeeping')}
      </AppText>
      {asksStep(state) && (
        <View style={row}>
          {stepChoices(unit).map((step) => {
            const kg = unit === 'lb' ? step * 0.45359237 : step;
            const label = tf('progressionStepChoice', { load: loadText(kg, unit) });
            return <Chip key={step} label={label} tone="neutral" onPress={() => onStep(step)} />;
          })}
        </View>
      )}
      {open && pending && (
        <View style={row}>
          {/* The step is an answer of its own; the member may also leave the question and keep their numbers. */}
          {!asksStep(state) && (
            <Chip label={t('progressionUse')} onPress={() => onAnswer('accepted')} />
          )}
          <Chip
            label={t('progressionKeep')}
            tone="neutral"
            onPress={() => onAnswer('overridden')}
          />
        </View>
      )}
      {open && !pending && (
        <Chip label={t('progressionChange')} tone="neutral" onPress={() => onAnswer('pending')} />
      )}
    </View>
  );
}

/** The all-out set of an AMRAP plan: how to do it, then the mark, once the last planned set is next or done. */
function AllOutSet({
  workout,
  instance,
  marked,
  topSetArmed,
  onArmTopSet,
  onMarkTopSet,
}: TargetCardProps & { marked: string | null }) {
  const { theme } = useTheme();
  const done = workingSets(workout, instance.id);
  const planned = instance.prescription?.sets ?? 0;
  const last = done.at(-1);
  if (done.length < planned - 1) return null;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText variant="bodySmall" tone="muted">
        {t('progressionTopSetHint')}
      </AppText>
      {done.length === planned - 1 && (
        <Chip label={t('progressionTopSetNext')} selected={topSetArmed} onPress={onArmTopSet} />
      )}
      {last && done.length >= planned && (
        <Chip
          label={t('progressionTopSetLast')}
          selected={marked === last.id}
          onPress={() => onMarkTopSet(marked === last.id ? null : last.id)}
        />
      )}
    </View>
  );
}
