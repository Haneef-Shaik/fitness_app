import { useCallback, useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { activationSchema } from '@fitlog/domain';
import type { EligibilityDraft } from '@/data/onboarding';
import { getCurrentLocale, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, StatePanel } from '@/ui';
import { AuthFrame, ErrorLine, FieldIcon, NoteCard, ProgressBar } from './AuthParts';
import { ageCheck, authFailureKey } from './auth-rules';
import {
  activateMember,
  loadCurrentNotices,
  providerName,
  type CurrentNotices,
} from './onboarding-api';
import { passwordNotKept } from './password-notice';
import { eligibilityDrafts, signOutAndForget } from './session-actions';

type View_ = 'form' | 'under18' | 'declined';

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/**
 * A-14 and A-07a: name, date of birth and the answer on the versioned notices, before anything is written to the cloud.
 * The unfinished form is a device-local draft in encrypted storage (it holds a date of birth). An under-18 date, checked
 * on the member's local date here and again by the server, ends in a plain refusal that saves nothing; declining the
 * notices ends signup (PRD 5.2).
 */
export function EligibilityScreen({
  userId,
  onActivated,
}: {
  userId: string;
  onActivated: () => void;
}) {
  const { theme } = useTheme();
  const [view, setView] = useState<View_>('form');
  const [notices, setNotices] = useState<CurrentNotices | null>(null);
  const [noticesFailed, setNoticesFailed] = useState(false);
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [timezone] = useState(deviceZone);
  // null until the member touches the switch: then the draft's acceptance decides, if it is of the current versions.
  const [ticked, setTicked] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Said here because a newly confirmed account lands here; asked beside the form, which never waits for it.
  const [notKept, setNotKept] = useState(false);
  useEffect(() => {
    let active = true;
    void passwordNotKept().then((answer) => active && setNotKept(answer));
    return () => {
      active = false;
    };
  }, [userId]);

  const [attempt, setAttempt] = useState(0);
  const loadNotices = useCallback(() => {
    setNoticesFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    let active = true;
    loadCurrentNotices().then(
      (current) => active && setNotices(current),
      () => active && setNoticesFailed(true),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const [draftNotices, setDraftNotices] = useState<
    Pick<EligibilityDraft, 'termsVersion' | 'privacyVersion'>
  >({});
  useEffect(() => {
    let active = true;
    void eligibilityDrafts.load(userId).then(
      (draft) => {
        if (!active) return;
        // What the member typed wins over the provider's name, whichever of the two is read first.
        setName((shown) => draft.name ?? shown);
        setDob(draft.dateOfBirth ?? '');
        setDraftNotices({
          ...(draft.termsVersion ? { termsVersion: draft.termsVersion } : {}),
          ...(draft.privacyVersion ? { privacyVersion: draft.privacyVersion } : {}),
        });
        setLoaded(true);
      },
      // Storage that cannot be read is an empty draft, not a form that can never be submitted.
      () => active && setLoaded(true),
    );
    // Not waited for: the form never depends on it, and a name that cannot be read is no name.
    void providerName().then(
      (given) => active && given && setName((shown) => shown || given),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [userId]);

  // An acceptance ticked earlier counts only if it was of the versions that are current now.
  const draftAccepted =
    loaded &&
    notices !== null &&
    draftNotices.termsVersion === notices.terms &&
    draftNotices.privacyVersion === notices.privacy;
  const accepted = ticked ?? draftAccepted;

  const persist = (next: { name: string; dob: string; accepted: boolean }) => {
    if (!loaded) return;
    const fields: EligibilityDraft = {
      ...(next.name.trim() ? { name: next.name.trim() } : {}),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(next.dob) ? { dateOfBirth: next.dob } : {}),
      ...(next.accepted && notices
        ? { termsVersion: notices.terms, privacyVersion: notices.privacy }
        : {}),
    };
    void eligibilityDrafts.save(userId, fields).catch(() => undefined);
  };

  async function refuseUnder18() {
    await eligibilityDrafts.clear(userId).catch(() => undefined); // the refusal shows even if the device cannot forget
    setView('under18');
  }

  async function submit() {
    if (!notices) return;
    const zone = timezone;
    const age = ageCheck(dob, zone);
    if (!name.trim()) return setError(t('authErrGeneric'));
    if (!age.ok) {
      if (age.reason === 'invalid') return setError(t('authDobInvalid'));
      return void refuseUnder18();
    }
    const activation = activationSchema.safeParse({
      name: name.trim(),
      dateOfBirth: dob,
      timezone: zone,
      locale: getCurrentLocale(),
      termsVersion: notices.terms,
      privacyVersion: notices.privacy,
    });
    if (!activation.success) return setError(t('authErrGeneric'));
    setBusy(true);
    setError('');
    try {
      await activateMember(activation.data);
      await eligibilityDrafts.clear(userId).catch(() => undefined); // activated: a draft left behind must not block
      onActivated();
    } catch (failure) {
      const key = authFailureKey(failure);
      if (key === 'authErrUnder18') return void refuseUnder18();
      if (key === 'authErrNoticesChanged') {
        // Newer notices were published while the form was open: an acceptance of the old versions is stale.
        setTicked(false);
        loadNotices();
      }
      setError(t(key));
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    await Promise.allSettled([eligibilityDrafts.clear(userId)]);
    setView('declined');
  }

  if (view === 'under18')
    return (
      <AuthFrame title={t('authUnder18Title')} subtitle={t('authUnder18Body')}>
        <AppButton
          label={t('authSignOut')}
          onPress={() => void signOutAndForget(userId).catch(() => undefined)}
        />
      </AuthFrame>
    );
  if (view === 'declined')
    return (
      <AuthFrame title={t('authDeclinedTitle')} subtitle={t('authDeclinedBody')}>
        <AppButton
          label={t('authStartOver')}
          onPress={() => void signOutAndForget(userId).catch(() => undefined)}
        />
      </AuthFrame>
    );
  if (noticesFailed)
    return (
      <AuthFrame title={t('authEligTitle')}>
        <StatePanel
          kind="error"
          title={t('authNoticesFailed')}
          action={{ label: t('authRetry'), onPress: loadNotices }}
        />
      </AuthFrame>
    );

  const ready = loaded && notices !== null;
  return (
    <AuthFrame
      title={t('authEligTitle')}
      subtitle={t('authEligSub')}
      compact
      above={<ProgressBar step={1} total={6} />}
      footer={
        <View style={{ gap: theme.spacing.md }}>
          <ErrorLine message={error} />
          <AppButton
            label={t('continue')}
            loading={busy}
            disabled={!ready || !accepted || !name.trim() || !dob}
            onPress={() => void submit()}
          />
          <AppButton
            label={t('authDecline')}
            variant="outline"
            disabled={!ready}
            onPress={() => void decline()}
          />
        </View>
      }
    >
      {notKept && (
        <NoteCard title={t('authPasswordNotKeptTitle')} body={t('authPasswordNotKeptBody')} />
      )}
      <Field
        label={t('authName')}
        value={name}
        maxLength={100}
        autoComplete="name"
        leading={<FieldIcon name="person" />}
        onChangeText={(text) => {
          setName(text);
          persist({ name: text, dob, accepted });
        }}
      />
      <Field
        label={t('authDob')}
        placeholder={t('authDobHint')}
        value={dob}
        inputMode="numeric"
        maxLength={10}
        leading={<FieldIcon name="calendar_month" />}
        onChangeText={(text) => {
          setDob(text);
          persist({ name, dob: text, accepted });
        }}
      />
      <NoteCard body={t('authAdultNote')} />
      {notices && (
        <View style={{ flexDirection: 'row', gap: theme.spacing.lg, alignItems: 'center' }}>
          <Switch
            accessibilityLabel={tf('authAcceptNotices', {
              terms: notices.terms,
              privacy: notices.privacy,
            })}
            value={accepted}
            onValueChange={(value) => {
              setTicked(value);
              persist({ name, dob, accepted: value });
            }}
            trackColor={{ false: theme.colors.outline, true: theme.colors.secondaryContainer }}
            ios_backgroundColor={theme.colors.outline}
            thumbColor={accepted ? theme.colors.primary : theme.colors.onSurface}
          />
          <AppText style={{ flex: 1 }}>
            {tf('authAcceptNotices', { terms: notices.terms, privacy: notices.privacy })}
          </AppText>
        </View>
      )}
    </AuthFrame>
  );
}
