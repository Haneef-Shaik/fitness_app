import { useState } from 'react';
import { View } from 'react-native';
import type { Goal, WorkoutSession } from '@fitlog/domain';
import { labelWithUnit, t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Field } from '@/ui';
import { baselineCandidates, strengthOptions, type StrengthMetric } from './goal-model';
import { candidateLabel } from './NewGoalScreen';

const num = (text: string) => {
  const v = text.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(v) ? Number(v) : null;
};

/**
 * J-03a: the set a strength baseline came from was changed or deleted, so progress is paused. The member picks a new
 * baseline set (or enters a reference value); nothing is chosen for them.
 */
export function GoalBaselineReview({
  goal,
  sessions,
  busy,
  onSave,
}: {
  goal: Goal;
  sessions: readonly WorkoutSession[];
  busy: boolean;
  onSave: (patch: Pick<Goal, 'baseline' | 'baselineSetId' | 'baselineCutoff'>) => void;
}) {
  const { theme } = useTheme();
  const [setId, setSetId] = useState('');
  const [reference, setReference] = useState('');
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const metric = goal.metric as StrengthMetric;
  const option = strengthOptions(sessions).find(
    (o) =>
      o.exerciseId === goal.exerciseId &&
      o.exerciseVersion === goal.exerciseVersion &&
      o.loadBasis === goal.loadBasis,
  );
  const candidates = option ? baselineCandidates(sessions, option, metric, goal.fixedLoadKg) : [];

  function save() {
    const chosen = candidates.find((c) => c.setId === setId);
    if (chosen)
      return onSave({
        baseline: chosen.value,
        baselineSetId: chosen.setId,
        baselineCutoff: chosen.performedAt,
      });
    const value = num(reference);
    if (value === null || value <= 0) return setProblem('goalErrBaselineSet');
    onSave({ baseline: value, baselineSetId: null, baselineCutoff: new Date().toISOString() });
  }

  return (
    <Card tone="high" testID="goal-review">
      <AppText variant="title">{t('goalReviewTitle')}</AppText>
      <AppText tone="muted">{t('goalReviewBody')}</AppText>
      <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
        {candidates.slice(0, 12).map((c) => (
          <Choice
            key={c.setId}
            label={candidateLabel(c, metric)}
            selected={setId === c.setId}
            onPress={() => {
              setSetId(c.setId);
              setReference('');
            }}
          />
        ))}
      </View>
      <Field
        label={
          metric === 'reps' ? t('goalReferenceLabel') : labelWithUnit(t('goalReferenceLabel'), 'kg')
        }
        value={reference}
        inputMode="decimal"
        onChangeText={(text) => {
          setReference(text);
          setSetId('');
        }}
      />
      {problem && <AppText tone="error">{t(problem)}</AppText>}
      <AppButton label={t('goalUseBaseline')} loading={busy} onPress={save} />
    </Card>
  );
}
