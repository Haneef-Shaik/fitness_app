import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { View } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { localDateAt, type SetupAnswers } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { submitFoodOperation } from '@/features/food/food-commands';
import { StarterList } from '@/features/training/programmes/StarterList';
import { availableStarters } from '@/features/training/programmes/starters';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Card,
  Choice,
  Field,
  Icon,
  Screen,
  ShapeBadge,
  StatePanel,
} from '@/ui';
import { ErrorLine, NoteCard } from './AuthParts';
import { ageOn, authFailureKey } from './auth-rules';
import type { FirstRunStep } from './first-run';
import { loadAccountSnapshot } from './onboarding-api';
import { firstRun } from './session-actions';
import {
  TARGET_ESTIMATES_ENABLED,
  blankTargetValues,
  targetMethodFor,
  targetOffer,
  targetOperationFor,
  targetValuesFromEstimate,
  type EquationConstant,
  type MissingInput,
  type TargetValues,
} from './targets-flow';

/** How long after the app mounts a requested route is pushed. */
export const NAVIGATOR_SETTLE_MS = 400;

const MISSING_COPY = {
  constant: 'authMissingConstant',
  weight: 'authMissingWeight',
  height: 'authMissingHeight',
  age: 'authMissingAge',
  activity: 'authMissingActivity',
} as const;

/**
 * The first-run offers after the personal setup: A-08 target review, A-09 starting plan, A-10 done. They sit inside the
 * member workspace because saving a target needs the member store. Their position is a device-local marker (first-run.ts),
 * because the server's setup ends at `body`: a kill resumes at the same offer, and an account with no marker goes straight
 * to the app. Every offer can be skipped.
 */
export function FirstRunOffers({
  children,
  estimatesEnabled = TARGET_ESTIMATES_ENABLED,
}: PropsWithChildren<{ estimatesEnabled?: boolean }>) {
  const { profile } = useMember();
  const router = useRouter();
  // The navigator under `children` mounts only once the offers are over, and a push before it exists is lost.
  const navigatorReady = Boolean(useRootNavigationState()?.key);
  const [step, setStep] = useState<FirstRunStep | null>(null);
  const route = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void firstRun.current(profile.id).then(
      (current) => active && setStep(current),
      () => active && setStep('finished'),
    );
    return () => {
      active = false;
    };
  }, [profile.id]);

  const move = async (to: Exclude<FirstRunStep, 'targets'>) => {
    await firstRun.advance(profile.id, to).catch(() => undefined);
    setStep(to);
  };
  useEffect(() => {
    if (step !== 'finished' || !navigatorReady || !route.current) return;
    // A push in the commit that mounts the navigator was dropped on the device: give the stack a moment to register.
    const timer = setTimeout(() => {
      const target = route.current;
      route.current = null;
      if (target) router.push(target as never);
    }, NAVIGATOR_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [step, navigatorReady, router]);

  if (step === null)
    return (
      <Screen>
        <StatePanel kind="loading" title={t('authCheckingAccount')} />
      </Screen>
    );
  if (step === 'targets')
    return <TargetReview estimatesEnabled={estimatesEnabled} onDone={() => void move('plan')} />;
  if (step === 'plan')
    return (
      <PlanOffer
        onBuild={() => {
          route.current = '/programme/new';
          void move('finished');
        }}
        onLater={() => void move('done')}
        onStarter={() => void move('done')}
      />
    );
  if (step === 'done')
    return <FirstRunDone name={profile.displayName} onOpen={() => void move('finished')} />;
  return <>{children}</>;
}

function TargetReview({
  onDone,
  estimatesEnabled,
}: {
  onDone: () => void;
  estimatesEnabled: boolean;
}) {
  const { profile, store } = useMember();
  const { theme } = useTheme();
  const [answers, setAnswers] = useState<{
    answers: SetupAnswers;
    dateOfBirth: string | null;
  } | null>(null);
  const [constant, setConstant] = useState<EquationConstant | null>(null);
  const [weight, setWeight] = useState('');
  // What the member has typed, and the estimate it was typed over: a new estimate shows its own figures until edited.
  const [form, setForm] = useState<{ key: string; values: TargetValues }>({
    key: '',
    values: blankTargetValues(),
  });
  const [howOpen, setHowOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ids = useRef({ id: Crypto.randomUUID(), operation: Crypto.randomUUID() });

  useEffect(() => {
    let active = true;
    void loadAccountSnapshot({ userId: profile.id, emailVerified: true }).then(
      (snapshot) =>
        active && setAnswers({ answers: snapshot.answers, dateOfBirth: snapshot.dateOfBirth }),
      () => active && setAnswers({ answers: {}, dateOfBirth: null }),
    );
    return () => {
      active = false;
    };
  }, [profile.id]);

  const today = localDateAt(new Date(), profile.timezone);
  const weightKg = Number(weight.trim().replace(',', '.'));
  const offer = targetOffer(
    {
      constant,
      weightKg: weight.trim() !== '' && Number.isFinite(weightKg) && weightKg > 0 ? weightKg : null,
      heightCm: answers?.answers.body?.heightCm ?? null,
      ageYears: answers?.dateOfBirth ? ageOn(answers.dateOfBirth, today) : null,
      activity: answers?.answers.body?.activity ?? null,
      goal: answers?.answers.goal?.goal ?? null,
    },
    estimatesEnabled,
  );
  const estimate = offer.kind === 'estimate' ? offer.estimate : null;
  // The form is filled from an estimate whenever one is computed or changes; the member can then edit any number.
  const estimateKey = estimate
    ? `${estimate.kcal}/${estimate.protein}/${estimate.carbs}/${estimate.fat}`
    : '';
  const values: TargetValues =
    estimate && form.key !== estimateKey ? targetValuesFromEstimate(estimate) : form.values;

  async function save() {
    setError('');
    let operation;
    try {
      operation = targetOperationFor(
        profile.id,
        ids.current,
        today,
        values,
        targetMethodFor(values, estimate),
      );
    } catch {
      return setError(t('authTargetsNeedOne')); // nothing stated, or a number the target rules refuse
    }
    setBusy(true);
    try {
      await submitFoodOperation(store, sendOperation, operation);
      onDone();
    } catch (failure) {
      // The form and the operation id are kept, so a retry after a lost reply is replayed, not doubled.
      const key = authFailureKey(failure);
      setError(t(key === 'authErrGeneric' ? 'authTargetsSaveFailed' : key));
    } finally {
      setBusy(false);
    }
  }
  const edit = (key: keyof TargetValues) => (text: string) => {
    // A changed form is a new command with its own target id; an unchanged retry keeps both and is replayed, not doubled.
    ids.current = { id: Crypto.randomUUID(), operation: Crypto.randomUUID() };
    setForm({ key: estimateKey, values: { ...values, [key]: text } });
  };

  if (!answers)
    return (
      <Screen>
        <StatePanel kind="loading" title={t('authCheckingAccount')} />
      </Screen>
    );
  const field = (key: keyof TargetValues, label: string) => (
    <Field
      key={key}
      label={label}
      value={values[key]}
      inputMode="decimal"
      onChangeText={edit(key)}
    />
  );
  return (
    <Screen>
      <AppText variant="display" accessibilityRole="header">
        {t('authTargetsTitle')}
      </AppText>
      <AppText tone="muted">
        {t(estimate ? 'authTargetsEstimateBody' : 'authTargetsManualBody')}
      </AppText>
      {offer.kind !== 'manual' && (
        <EstimateInputs
          constant={constant}
          onConstant={setConstant}
          weight={weight}
          onWeight={setWeight}
          missing={offer.kind === 'needs_input' ? offer.missing : []}
          unavailable={offer.kind === 'unavailable'}
        />
      )}
      {estimate && (
        <Card tone="accent">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
            <ShapeBadge
              icon="info"
              shape="circle"
              tone="tonal"
              size={theme.dimensions.iconSmall + theme.spacing.lg}
            />
            <AppText variant="label">{t('authEstimateTag')}</AppText>
          </View>
          <AppText variant="display">{formatMeasure(estimate.kcal, 'kcal')}</AppText>
          <AppButton
            label={t('authHowWorked')}
            variant="outline"
            onPress={() => setHowOpen(!howOpen)}
          />
          {howOpen && <AppText>{t('authHowWorkedBody')}</AppText>}
        </Card>
      )}
      {field('kcal', t('calories'))}
      {field('protein', t('protein'))}
      {field('carbs', t('carbs'))}
      {field('fat', t('fat'))}
      <ErrorLine message={error} />
      <AppButton
        label={t(estimate ? 'authLooksGood' : 'authTargetsSave')}
        loading={busy}
        onPress={() => void save()}
      />
      <AppButton label={t('authTargetsSkip')} variant="outline" disabled={busy} onPress={onDone} />
    </Screen>
  );
}

function EstimateInputs({
  constant,
  onConstant,
  weight,
  onWeight,
  missing,
  unavailable,
}: {
  constant: EquationConstant | null;
  onConstant: (value: EquationConstant) => void;
  weight: string;
  onWeight: (text: string) => void;
  missing: readonly MissingInput[];
  unavailable: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="label">{t('authEquationTitle')}</AppText>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('authConstantPlus5')}
          selected={constant === 5}
          onPress={() => onConstant(5)}
        />
        <Choice
          label={t('authConstantMinus161')}
          selected={constant === -161}
          onPress={() => onConstant(-161)}
        />
      </View>
      <AppText tone="muted" variant="caption">
        {t('authEquationBody')}
      </AppText>
      <Field label={t('authWeightKg')} value={weight} inputMode="decimal" onChangeText={onWeight} />
      {missing.length > 0 && (
        <NoteCard
          body={tf('authEstimateMissing', {
            missing: missing.map((item) => t(MISSING_COPY[item])).join(', '),
          })}
        />
      )}
      {unavailable && <NoteCard body={t('authEstimateUnavailable')} />}
    </View>
  );
}

function PlanOffer({
  onBuild,
  onLater,
  onStarter,
}: {
  onBuild: () => void;
  onLater: () => void;
  onStarter: () => void;
}) {
  const { data } = useMember();
  const { theme } = useTheme();
  return (
    <Screen fill>
      <AppText variant="headline" accessibilityRole="header">
        {t('authPlanTitle')}
      </AppText>
      <AppText tone="muted">{t('authPlanBody')}</AppText>
      {availableStarters(data.exercises).length > 0 ? (
        <StarterList onChosen={onStarter} />
      ) : (
        <NoteCard body={t('authPlanStarters')} />
      )}
      <View style={{ flexGrow: 1 }} />
      <View style={{ gap: theme.spacing.md }}>
        <AppButton label={t('authPlanBuild')} onPress={onBuild} />
        <AppButton label={t('authPlanLater')} variant="outline" onPress={onLater} />
      </View>
    </Screen>
  );
}

/** The last setup screen (owner reference): a check in a soft circle ringed by dots, centred, the button at the foot. */
function FirstRunDone({ name, onOpen }: { name: string; onOpen: () => void }) {
  const { theme } = useTheme();
  const { sm, md, lg, xl, section } = theme.spacing;
  const circle = theme.dimensions.heroArt * 1.5;
  const dot = (size: number, role: 'primaryContainer' | 'secondaryContainer', at: object) => (
    <View
      style={{
        position: 'absolute',
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors[role],
        ...at,
      }}
    />
  );
  return (
    <Screen fill>
      <View style={{ flexGrow: 1 }} />
      <View style={{ alignItems: 'center', gap: lg }}>
        <View style={{ width: circle + section, height: circle + xl }}>
          {dot(md, 'primaryContainer', { left: 0, top: xl })}
          {dot(sm, 'secondaryContainer', { right: sm, top: 0 })}
          {dot(lg, 'secondaryContainer', { right: 0, bottom: lg })}
          {dot(sm, 'primaryContainer', { left: md, bottom: 0 })}
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={tf('authDoneTitle', { name })}
            style={{
              position: 'absolute',
              left: section / 2,
              top: xl / 2,
              width: circle,
              height: circle,
              borderRadius: theme.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.secondaryContainer,
            }}
          >
            <Icon name="check" role="onSecondaryContainer" size={theme.dimensions.iconLarge * 2} />
          </View>
        </View>
        <AppText variant="display" accessibilityRole="header" style={{ textAlign: 'center' }}>
          {tf('authDoneTitle', { name })}
        </AppText>
        <AppText tone="muted" style={{ textAlign: 'center' }}>
          {t('authDoneBody')}
        </AppText>
      </View>
      <View style={{ flexGrow: 1 }} />
      <AppButton label={t('authDoneAction')} onPress={onOpen} />
    </Screen>
  );
}
