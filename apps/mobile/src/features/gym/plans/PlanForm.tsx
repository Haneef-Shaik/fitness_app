import { useRef, useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { parseRupees } from '@fitlog/domain';
import { gymCommand } from '@/data/gym-api';
import { useDraft } from '@/data/useDraft';
import { t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Choice, Field } from '@/ui';
import { useGym } from '../GymProvider';
import { commandErrorKey, isSavedBefore } from '../screens/command-error';
import { SavedBefore } from '../screens/SavedBefore';
import { planCodeFrom, planFormProblems } from './plan-form';

const emptyPlan = () => ({
  id: Crypto.randomUUID(),
  operation: Crypto.randomUUID(),
  name: '',
  code: '',
  /** False while the code follows the name; what someone types stays, even while it is empty. */
  ownCode: false,
  fee: '',
  duration: '1',
  unit: 'months',
  freeze: '30',
});

/** A new membership plan: a name, a price and a length. The code is filled in, because only the import file needs it. */
export function PlanForm(props: {
  /** Closes the form and shows the plans; the plan is saved whatever becomes of reading them again. */
  readonly onSaved: () => void;
  readonly onCancel: () => void;
}) {
  const { gym, plans } = useGym();
  const { theme } = useTheme();
  const draft = useDraft(`gym:${gym.id}:plan`, emptyPlan());
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [savedBefore, setSavedBefore] = useState(false);
  const sending = useRef(false);
  const value = draft.value;
  const suggested = planCodeFrom(
    value.name,
    plans.map((p) => p.code),
  );
  const shownCode = value.ownCode ? value.code : value.code || suggested;
  const problems = planFormProblems(value);
  const set = (patch: Partial<typeof value>) => draft.setValue((d) => ({ ...d, ...patch }));
  const errorOf = (key: CopyKey | undefined) => (tried && key ? { error: t(key) } : {});

  async function save() {
    setTried(true);
    if (Object.keys(problems).length > 0 || sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await gymCommand(
        gym.id,
        'plan.save',
        {
          planId: value.id,
          baseVersion: 0,
          name: value.name.trim(),
          code: shownCode.trim() || suggested,
          feePaise: parseRupees(value.fee),
          durationValue: Number(value.duration),
          durationUnit: value.unit,
          freezeDays: Number(value.freeze),
        },
        value.operation,
      );
      await draft.clear();
      props.onSaved();
    } catch (error) {
      if (isSavedBefore(error)) {
        await draft.clear();
        return setSavedBefore(true);
      }
      setProblem(commandErrorKey(error));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (savedBefore) return <SavedBefore label={t('deskSavedSeePlans')} onOpen={props.onSaved} />;
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Field
        label={t('planName')}
        value={value.name}
        onChangeText={(name) => set({ name })}
        {...errorOf(problems.name)}
      />
      <Field
        label={t('fee')}
        value={value.fee}
        inputMode="decimal"
        onChangeText={(fee) => set({ fee })}
        {...errorOf(problems.fee)}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <Field
          label={t('durationValue')}
          value={value.duration}
          inputMode="numeric"
          onChangeText={(duration) => set({ duration })}
          {...errorOf(problems.duration)}
        />
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          {(['months', 'days'] as const).map((unit) => (
            <Choice
              key={unit}
              label={t(unit)}
              selected={value.unit === unit}
              onPress={() => set({ unit })}
            />
          ))}
        </View>
      </View>
      <Field
        label={t('freezeAllowance')}
        value={value.freeze}
        inputMode="numeric"
        onChangeText={(freeze) => set({ freeze })}
        {...errorOf(problems.freeze)}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <Field
          label={t('planCode')}
          value={shownCode}
          autoCapitalize="characters"
          autoCorrect={false}
          onChangeText={(typed) => set({ code: typed, ownCode: true })}
        />
        <AppText variant="caption" tone="muted">
          {t('deskPlanCodeHint')}
        </AppText>
      </View>
      {problem && <Banner kind="error" message={t(problem)} />}
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
      <AppButton label={t('cancel')} variant="secondary" onPress={props.onCancel} />
    </View>
  );
}
