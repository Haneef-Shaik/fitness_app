import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { SetupAnswers, SetupStep } from '@fitlog/domain';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { AuthFrame, ErrorLine, OptionCard, ProgressBar } from './AuthParts';
import { authFailureKey } from './auth-rules';
import { saveSetupStep } from './onboarding-api';

export type ActiveSetupStep = Exclude<SetupStep, 'done'>;
/** Position in the six-step bar: step 1 is About you (eligibility). */
const POSITION: Readonly<Record<ActiveSetupStep, number>> = {
  units: 2,
  experience: 3,
  schedule: 4,
  goal: 5,
  body: 6,
};

type Experience = NonNullable<SetupAnswers['experience']>['experience'];
type Equipment = NonNullable<SetupAnswers['schedule']>['equipment'][number];
type Goal = NonNullable<SetupAnswers['goal']>['goal'];
type Activity = NonNullable<NonNullable<SetupAnswers['body']>['activity']>;

const EXPERIENCES: readonly [Experience, CopyKey, CopyKey, IconName][] = [
  ['new', 'authExpNew', 'authExpNewBody', 'fitness_center'],
  ['returning', 'authExpReturning', 'authExpReturningBody', 'trophy'],
  ['experienced', 'authExpExperienced', 'authExpExperiencedBody', 'star'],
];
const EQUIPMENT: readonly [Equipment, CopyKey][] = [
  ['bodyweight', 'authEquipBodyweight'],
  ['dumbbells', 'authEquipDumbbells'],
  ['barbell', 'authEquipBarbell'],
  ['machines', 'authEquipMachines'],
  ['full_gym', 'authEquipFull'],
];
const GOALS: readonly [Goal, CopyKey, IconName][] = [
  ['muscle', 'authGoalMuscle', 'fitness_center'],
  ['fat_loss', 'authGoalFatLoss', 'local_fire_department'],
  ['strength', 'authGoalStrength', 'bolt'],
  ['fitness', 'authGoalFitness', 'monitoring'],
  ['consistency', 'authGoalConsistency', 'calendar_month'],
];
const ACTIVITIES: readonly [Activity, CopyKey, CopyKey][] = [
  ['low', 'authActLow', 'authActLowBody'],
  ['moderate', 'authActModerate', 'authActModerateBody'],
  ['high', 'authActHigh', 'authActHighBody'],
];

/** The one line under each step's title that says what to do. */
const SUBTITLE: Readonly<Record<ActiveSetupStep, CopyKey>> = {
  units: 'authUnitsSub',
  experience: 'authExpSub',
  schedule: 'authDaysSub',
  goal: 'authGoalSub',
  body: 'authBodyBody',
};

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const validZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone.length > 0;
  } catch {
    return false;
  }
};

interface Props {
  step: ActiveSetupStep;
  /** Answers already saved, so a step reopened after a kill shows what the member chose. */
  answers: SetupAnswers;
  onSaved: (next: SetupStep) => void;
  /** G18.app: opens the gym join flow (a code from the gym), offered only while the gym pilot is enabled. */
  onGymInvite?: (() => void) | undefined;
}

/** One step of the personal setup (A-07b to A-07f). Each Next is saved on the server before the next step shows. */
export function SetupStepScreen({ step, answers, onSaved, onGymInvite }: Props) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      onSaved(await saveSetupStep(step, payload));
    } catch (failure) {
      const key = authFailureKey(failure);
      setError(t(key === 'authErrGeneric' ? 'authSaveFailed' : key));
    } finally {
      setBusy(false);
    }
  }
  const frame = (
    title: CopyKey,
    body: ReactNode,
    next: () => void,
    ready: boolean,
    options?: { skip?: () => void },
  ) => (
    <AuthFrame
      title={t(title)}
      subtitle={t(SUBTITLE[step])}
      compact
      above={<ProgressBar step={POSITION[step]} total={6} />}
      footer={
        <View style={{ gap: theme.spacing.md }}>
          <ErrorLine message={error} />
          <AppButton
            label={t(step === 'body' ? 'authFinish' : 'authNext')}
            loading={busy}
            disabled={!ready || busy}
            onPress={next}
          />
          {options?.skip && (
            <AppButton
              label={t('authSkip')}
              variant="outline"
              disabled={busy}
              onPress={options.skip}
            />
          )}
          {onGymInvite && (
            <AppButton
              label={t('joinHaveInvite')}
              variant="secondary"
              disabled={busy}
              onPress={onGymInvite}
            />
          )}
        </View>
      }
    >
      {body}
    </AuthFrame>
  );
  switch (step) {
    case 'units':
      return <UnitsStep answers={answers} frame={frame} save={save} />;
    case 'experience':
      return <ExperienceStep answers={answers} frame={frame} save={save} />;
    case 'schedule':
      return <ScheduleStep answers={answers} frame={frame} save={save} />;
    case 'goal':
      return <GoalStep answers={answers} frame={frame} save={save} />;
    case 'body':
      return <BodyStep answers={answers} frame={frame} save={save} />;
  }
}

type Frame = (
  title: CopyKey,
  body: ReactNode,
  next: () => void,
  ready: boolean,
  options?: { skip?: () => void },
) => ReactNode;
interface StepProps {
  answers: SetupAnswers;
  frame: Frame;
  save: (payload: Record<string, unknown>) => Promise<void>;
}

function UnitsStep({ answers, frame, save }: StepProps) {
  const { theme } = useTheme();
  const [metric, setMetric] = useState((answers.units?.weightUnit ?? 'kg') === 'kg');
  const [zone, setZone] = useState(answers.units?.timezone ?? deviceZone());
  const ok = validZone(zone.trim());
  return frame(
    'authUnitsTitle',
    <>
      <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.md }}>
        <OptionCard title={t('authMetric')} selected={metric} onPress={() => setMetric(true)} />
        <OptionCard title={t('authImperial')} selected={!metric} onPress={() => setMetric(false)} />
      </View>
      <Field
        label={t('authTimezone')}
        value={zone}
        onChangeText={setZone}
        autoCapitalize="none"
        autoCorrect={false}
        {...(ok ? {} : { error: t('authTimezoneInvalid') })}
      />
      <AppText tone="muted" variant="caption">
        {t('authTimezoneHint')}
      </AppText>
    </>,
    () =>
      void save({
        weightUnit: metric ? 'kg' : 'lb',
        lengthUnit: metric ? 'cm' : 'in',
        timezone: zone.trim(),
      }),
    ok,
  );
}

function ExperienceStep({ answers, frame, save }: StepProps) {
  const { theme } = useTheme();
  const [value, setValue] = useState<Experience | null>(answers.experience?.experience ?? null);
  return frame(
    'authExpTitle',
    <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.md }}>
      {EXPERIENCES.map(([id, title, body, icon]) => (
        <OptionCard
          key={id}
          icon={icon}
          title={t(title)}
          body={t(body)}
          selected={value === id}
          onPress={() => setValue(id)}
        />
      ))}
    </View>,
    () => void save({ experience: value }),
    value !== null,
  );
}

function ScheduleStep({ answers, frame, save }: StepProps) {
  const { theme } = useTheme();
  const [days, setDays] = useState<number | null>(answers.schedule?.trainingDays ?? null);
  const [equipment, setEquipment] = useState<readonly Equipment[]>(
    answers.schedule?.equipment ?? [],
  );
  const toggle = (item: Equipment) =>
    setEquipment((current) =>
      current.includes(item) ? current.filter((entry) => entry !== item) : [...current, item],
    );
  return frame(
    'authDaysTitle',
    <>
      <AppText variant="label">{t('authDaysPick')}</AppText>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {[1, 2, 3, 4, 5, 6, 7].map((count) => (
          <DayCount
            key={count}
            count={count}
            selected={days === count}
            onPress={() => setDays(count)}
          />
        ))}
      </View>
      {days !== null && <DaysSummary days={days} />}
      <AppText variant="label">{t('authEquipTitle')}</AppText>
      <View style={{ gap: theme.spacing.md }}>
        {EQUIPMENT.map(([id, title]) => (
          <OptionCard
            key={id}
            multiple
            title={t(title)}
            selected={equipment.includes(id)}
            onPress={() => toggle(id)}
          />
        ))}
      </View>
    </>,
    () => void save({ trainingDays: days, equipment }),
    days !== null && equipment.length > 0,
  );
}

function GoalStep({ answers, frame, save }: StepProps) {
  const { theme } = useTheme();
  const [value, setValue] = useState<Goal | null>(answers.goal?.goal ?? null);
  return frame(
    'authGoalTitle',
    <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.md }}>
      {GOALS.map(([id, title, icon]) => (
        <OptionCard
          key={id}
          icon={icon}
          title={t(title)}
          selected={value === id}
          onPress={() => setValue(id)}
        />
      ))}
    </View>,
    () => void save({ goal: value }),
    value !== null,
  );
}

function BodyStep({ answers, frame, save }: StepProps) {
  const { theme } = useTheme();
  const [height, setHeight] = useState(
    answers.body?.heightCm === undefined ? '' : String(answers.body.heightCm),
  );
  const [activity, setActivity] = useState<Activity | null>(answers.body?.activity ?? null);
  const parsed = height.trim() === '' ? null : Number(height.trim().replace(',', '.'));
  const heightOk = parsed === null || (Number.isFinite(parsed) && parsed >= 50 && parsed <= 272);
  return frame(
    'authBodyTitle',
    <>
      <Field
        label={t('authHeightCm')}
        value={height}
        onChangeText={setHeight}
        inputMode="decimal"
        {...(heightOk ? {} : { error: t('authHeightInvalid') })}
      />
      <AppText variant="label">{t('authActivityTitle')}</AppText>
      <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.md }}>
        {ACTIVITIES.map(([id, title, body]) => (
          <OptionCard
            key={id}
            title={t(title)}
            body={t(body)}
            selected={activity === id}
            onPress={() => setActivity(id)}
          />
        ))}
      </View>
    </>,
    () =>
      void save({
        ...(parsed !== null ? { heightCm: parsed } : {}),
        ...(activity ? { activity } : {}),
      }),
    heightOk,
    // Skip saves no answers: the server marks the optional step done and moves on (save_setup_step_v1).
    { skip: () => void save({}) },
  );
}

/** One count of training days, drawn as a round button. The chosen one is lime and ringed, so colour is not the only sign. */
function DayCount({
  count,
  selected,
  onPress,
}: {
  count: number;
  selected: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const side = theme.dimensions.buttonHeight;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={String(count)}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: theme.dimensions.focusRing,
        borderColor: selected ? theme.colors.primary : 'transparent',
        backgroundColor: selected
          ? theme.colors.primaryContainer
          : theme.colors[pressed ? 'surfaceHighest' : 'surfaceHigh'],
      })}
    >
      <AppText
        variant="label"
        style={{ color: theme.colors[selected ? 'onPrimaryContainer' : 'onSurface'] }}
      >
        {String(count)}
      </AppText>
    </Pressable>
  );
}

/** The weekly goal the chosen count makes, in a soft card with a calendar glyph. */
function DaysSummary({ days }: { days: number }) {
  const { theme } = useTheme();
  return (
    <View
      testID="days-summary"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        padding: theme.spacing.lg,
        borderRadius: theme.radius.list,
        backgroundColor: theme.colors.secondaryContainer,
      }}
    >
      <Icon name="calendar_month" role="onSecondaryContainer" />
      <AppText variant="label" style={{ flex: 1, color: theme.colors.onSecondaryContainer }}>
        {tf('authDaysCount', { count: days })}
      </AppText>
    </View>
  );
}
