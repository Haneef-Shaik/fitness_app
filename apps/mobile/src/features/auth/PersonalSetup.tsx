import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import type { SetupAnswers } from '@fitlog/domain';
import { t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';
import { AuthFrame, ErrorLine, ProgressBar, TextLink } from './AuthParts';
import { authFailureKey } from './auth-rules';
import { saveSetupStep } from './onboarding-api';
import { BodyFields, GoalFields, ScheduleFields, TrainingFields } from './SetupFields';
import {
  formFrom,
  progressOf,
  savesFor,
  screenFor,
  screenNeeds,
  setupScreens,
  type ActiveSetupStep,
  type SetupForm,
  type SetupScreen,
} from './setup-plan';
import { TARGET_ESTIMATES_ENABLED } from './targets-flow';

const COPY: Readonly<Record<SetupScreen, readonly [title: CopyKey, subtitle: CopyKey]>> = {
  training: ['authExpTitle', 'authExpSub'],
  schedule: ['authDaysTitle', 'authDaysSub'],
  goal: ['authGoalTitle', 'authGoalSub'],
  body: ['authBodyTitle', 'authBodyBody'],
};
const FIELDS = {
  training: TrainingFields,
  schedule: ScheduleFields,
  goal: GoalFields,
  body: BodyFields,
} as const;

const device = () => {
  const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
  return { timezone: timeZone || 'UTC', locale: locale ?? '' };
};

/**
 * The personal setup (A-07): a few screens over the server's setup steps (setup-plan.ts). Each Next is saved on the server
 * before the next screen shows, so a kill or a second device resumes at the same place. Back only looks again: what was chosen
 * on every screen is kept, saved or not, and Next saves a changed answer over the old one.
 */
export function PersonalSetup({
  step,
  answers,
  onProgress,
  onDone,
  onGymInvite,
  estimates = TARGET_ESTIMATES_ENABLED,
}: {
  /** The server's resume point when the setup opened. */
  step: ActiveSetupStep;
  /** Answers already saved, so a setup reopened after a kill shows what the member chose. */
  answers: SetupAnswers;
  /** A step was saved and the setup goes on: the furthest step the server is at, and what it now holds. */
  onProgress: (step: ActiveSetupStep, saved: SetupAnswers) => void;
  onDone: () => void;
  /** G18.app: opens the gym join flow (a code from the gym), offered only while the gym pilot is enabled. */
  onGymInvite?: (() => void) | undefined;
  estimates?: boolean;
}) {
  const { theme } = useTheme();
  const screens = setupScreens(estimates);
  const [index, setIndex] = useState(() => screens.indexOf(screenFor(step, estimates)));
  const [form, setForm] = useState<SetupForm>(() => {
    const { timezone, locale } = device();
    return formFrom(answers, timezone, locale);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Set at once, where `busy` waits for a render: a double tap must not save twice and skip a screen. */
  const saving = useRef(false);
  /** Gone from the screen (signed out, or another account): what is left of a save must not run, or it runs as someone else. */
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const screen = screens[index] ?? 'training';

  const back = () => {
    if (saving.current) return;
    setError('');
    setIndex((current) => Math.max(0, current - 1));
  };
  // This flow sits above the router, so Android's own back is answered here; on the first screen it leaves the app as usual.
  useEffect(() => {
    if (index === 0 || Platform.OS === 'web') return; // a browser has no such button, and the web shim complains
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!saving.current) {
        setError('');
        setIndex((current) => Math.max(0, current - 1));
      }
      return true;
    });
    return () => sub.remove();
  }, [index]);

  async function next(answered: SetupForm) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    let finished = false;
    try {
      let held: SetupAnswers = {};
      let done = false;
      // Every answer of the screen is saved even when the server is already past it, so a change made on the way back is kept.
      for (const [saved, payload] of savesFor(screen, answered, estimates)) {
        const reached = await saveSetupStep(saved, payload);
        if (gone.current) return;
        held = { ...held, [saved]: payload };
        done = reached === 'done';
        if (reached !== 'done') onProgress(reached, held);
      }
      if (done && index === screens.length - 1) {
        finished = true; // Next stays busy until the account check takes this screen away
        return onDone();
      }
      setIndex((current) => Math.min(screens.length - 1, current + 1));
    } catch (failure) {
      const key = authFailureKey(failure);
      setError(t(key === 'authErrGeneric' ? 'authSaveFailed' : key));
    } finally {
      if (!finished) {
        saving.current = false;
        setBusy(false);
      }
    }
  }

  const [title, subtitle] = COPY[screen];
  const Fields = FIELDS[screen];
  const needs = screenNeeds(screen, form);
  return (
    <AuthFrame
      // A new screen starts at its top, not where the last one was scrolled to.
      key={screen}
      title={t(title)}
      subtitle={t(subtitle)}
      compact
      {...(index > 0 ? { onBack: back } : {})}
      above={<ProgressBar {...progressOf(screen, estimates)} />}
      footer={
        <View style={{ gap: theme.spacing.md }}>
          <ErrorLine message={error} />
          {needs !== null && (
            <AppText tone="muted" style={{ textAlign: 'center' }}>
              {t(needs)}
            </AppText>
          )}
          <AppButton
            label={t('authNext')}
            loading={busy}
            disabled={needs !== null || busy}
            onPress={() => void next(form)}
          />
          {screen === 'body' && (
            <AppButton
              label={t('authSkip')}
              variant="outline"
              disabled={busy}
              // Skip saves no answers: the server marks the optional step done and moves on (save_setup_step_v1).
              onPress={() => void next({ ...form, heightCm: '', activity: null })}
            />
          )}
          {onGymInvite && (
            <TextLink label={t('joinHaveInvite')} disabled={busy} onPress={onGymInvite} />
          )}
        </View>
      }
    >
      <Fields form={form} onChange={(change) => setForm((now) => ({ ...now, ...change }))} />
    </AuthFrame>
  );
}
