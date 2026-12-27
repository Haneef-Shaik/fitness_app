import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { activationSchema, localDateAt } from '@fitlog/domain';
import type { EligibilityDraft } from '@/data/onboarding';
import { PrivacyPolicyLink } from '@/features/legal/PrivacyPolicyLink';
import { formatDate, getCurrentLocale, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, DateField, Field, StatePanel } from '@/ui';
import {
  AuthFrame,
  CheckRow,
  ErrorLine,
  FieldIcon,
  NoteCard,
  ProgressBar,
  TextLink,
} from './AuthParts';
import { FIRST_BIRTH_DATE, ageCheck, authFailureKey } from './auth-rules';
import {
  activateMember,
  loadCurrentNotices,
  providerName,
  type CurrentNotices,
} from './onboarding-api';
import { passwordNotKept } from './password-notice';
import { eligibilityDrafts, signOutAndForget } from './session-actions';
import { progressOf } from './setup-plan';
import { TARGET_ESTIMATES_ENABLED } from './targets-flow';

type View_ = 'form' | 'under18' | 'declined';

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** The calendar opens on the years most members were born in. It hints at no age limit: any past date can be chosen. */
const TYPICAL_AGE_YEARS = 30;

/** A notice version for a person: the date it ends in when it has one, such as 17 Oct 2026, else the version itself. */
function versionLabel(version: string): string {
  const date = /\d{4}-\d{2}-\d{2}$/.exec(version)?.[0];
  if (!date) return version;
  try {
    return formatDate(date);
  } catch {
    return version; // digits that are not a date
  }
}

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
  // null until the member touches the checkbox: then the draft's acceptance decides, if it is of the current versions.
  const [ticked, setTicked] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // What is missing is said once the member has pressed Continue, beside the field, and goes when it is given.
  const [asked, setAsked] = useState(false);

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
        // An older version took any typed date: one the calendar would not offer is asked for again.
        const kept = draft.dateOfBirth ?? '';
        const age = ageCheck(kept, timezone);
        setDob(age.ok || age.reason === 'under_18' ? kept : '');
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
  }, [userId, timezone]);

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
    if (!notices || busy) return;
    setAsked(true);
    setError('');
    const zone = timezone;
    const age = ageCheck(dob, zone);
    if (!name.trim() || !accepted || (!age.ok && age.reason === 'invalid')) return;
    if (!age.ok) return void refuseUnder18();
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
        setAsked(false);
        setNotices(null); // the old versions must not be ticked again while the new ones load
        loadNotices();
      }
      setError(t(key));
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    if (busy) return;
    await Promise.allSettled([eligibilityDrafts.clear(userId)]);
    setTicked(false);
    setAsked(false);
    setError('');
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
        <AppButton label={t('authDeclinedBack')} onPress={() => setView('form')} />
        <AppButton
          label={t('authSignOut')}
          variant="outline"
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
  const today = localDateAt(new Date(), timezone);
  const dobMissing = asked && !dob;
  return (
    <AuthFrame
      title={t('authEligTitle')}
      subtitle={t('authEligSub')}
      compact
      above={<ProgressBar {...progressOf('about', TARGET_ESTIMATES_ENABLED)} />}
      footer={
        <View style={{ gap: theme.spacing.md }}>
          <ErrorLine message={error} />
          <AppButton
            label={t('continue')}
            loading={busy}
            disabled={!ready || busy}
            onPress={() => void submit()}
          />
          <TextLink label={t('authDecline')} disabled={busy} onPress={() => void decline()} />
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
        {...(asked && !name.trim() ? { error: t('authNameMissing') } : {})}
        leading={<FieldIcon name="person" />}
        onChangeText={(text) => {
          setName(text);
          persist({ name: text, dob, accepted });
        }}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <DateField
          label={t('authDob')}
          placeholder={t('datePlaceholder')}
          value={dob}
          min={FIRST_BIRTH_DATE}
          max={today}
          openYear={Number(today.slice(0, 4)) - TYPICAL_AGE_YEARS}
          {...(dobMissing ? { error: t('authDobInvalid') } : {})}
          onChange={(date) => {
            setDob(date);
            persist({ name, dob: date, accepted });
          }}
        />
        <AppText tone="muted" variant="caption">
          {t('authAdultNote')}
        </AppText>
      </View>
      {notices && (
        <CheckRow
          label={t('authAcceptNotices')}
          note={tf('authNoticeVersions', {
            terms: versionLabel(notices.terms),
            privacy: versionLabel(notices.privacy),
          })}
          checked={accepted}
          {...(asked && !accepted ? { error: t('authAcceptMissing') } : {})}
          onChange={(value) => {
            setTicked(value);
            persist({ name, dob, accepted: value });
          }}
        />
      )}
      {notices && <PrivacyPolicyLink />}
    </AuthFrame>
  );
}
