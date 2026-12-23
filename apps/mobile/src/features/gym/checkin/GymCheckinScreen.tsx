import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  canResendCheckin,
  CheckinPosterError,
  dismissCheckin,
  queueCheckin,
  resendCheckin,
} from '@/data/gym-checkin-outbox';
import { loadCachedCard } from '@/data/gym-card-cache';
import { useMember } from '@/data/MemberProvider';
import { t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Field, Header, Screen } from '@/ui';
import { CheckinResult } from './CheckinResult';
import { CheckinScanner } from './CheckinScanner';
import { beginCheckinProbe, markCheckinProbe, probeOn, PROBE_LABELS } from './checkin-probe';
import { useCheckinEntries } from './use-checkin-entries';

/** A QR the camera keeps seeing is looked at once: a bad one again only after this long. */
const BAD_SCAN_PAUSE_MS = 3000;

/**
 * N-02 and N-03 for a linked member (PRD 15.1): scan the poster, write a durable local record, show the result. The record is
 * written before the network is asked anything, so the result appears at once, offline or on a slow line, and a failure of any
 * kind in here never reaches the member's own workouts: nothing in this screen touches them.
 */
export function GymCheckinScreen() {
  const { gymId: routeGym } = useLocalSearchParams<{ gymId: string }>();
  const gymId = routeGym.toLowerCase();
  const { store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const entries = useCheckinEntries(gymId);
  const [shown, setShown] = useState<string | null>(null);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [probeText, setProbeText] = useState('');
  const busy = useRef(false);
  const lastBad = useRef<{ data: string; at: number } | null>(null);
  const card = loadCachedCard(store, gymId)?.card;
  const gymName = card?.gym.name ?? t('gym');
  const timezone = card?.gym.timezone ?? 'Asia/Kolkata';

  async function check(poster: string | undefined) {
    if (busy.current) return;
    if (
      poster !== undefined &&
      lastBad.current?.data === poster &&
      Date.now() - lastBad.current.at < BAD_SCAN_PAUSE_MS
    )
      return;
    busy.current = true;
    beginCheckinProbe();
    markCheckinProbe('scan');
    try {
      const entry = await queueCheckin(store, { gymId, poster });
      markCheckinProbe('durable');
      setProblem(null);
      setShown(entry.id);
      // Held after a success: the camera goes on delivering frames of the same poster until the result replaces it, and each would queue a second visit.
      return;
    } catch (error) {
      if (poster !== undefined) lastBad.current = { data: poster, at: Date.now() };
      setProblem(
        error instanceof CheckinPosterError && error.reason === 'wrong_gym'
          ? 'checkinWrongGym'
          : 'checkinBadPoster',
      );
    }
    busy.current = false;
  }

  const entry = shown === null ? undefined : entries.find((e) => e.id === shown);
  if (entry) {
    return (
      <Screen>
        <Header title={t('checkinTitle')} back />
        <CheckinResult
          entry={entry}
          gymName={gymName}
          timezone={timezone}
          onDone={() => router.back()}
          onResend={
            canResendCheckin(entry, store.profile.id)
              ? () => void resendCheckin(store, entry.id).catch(() => undefined)
              : undefined
          }
          onRemove={() => {
            void dismissCheckin(store, entry.id).then(
              () => router.back(),
              () => undefined,
            );
          }}
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <Header title={t('checkinTitle')} back />
      <View style={{ gap: theme.spacing.lg }}>
        <AppText tone="muted">{t('checkinScanHint')}</AppText>
        {problem && <Banner kind="warning" message={t(problem)} />}
        <CheckinScanner onScan={(data) => void check(data)} />
        <AppButton
          label={t('checkinWithoutScan')}
          variant="secondary"
          onPress={() => void check(undefined)}
        />
        {probeOn() && (
          <View style={{ gap: theme.spacing.sm }}>
            <Field
              label={PROBE_LABELS.field}
              value={probeText}
              onChangeText={setProbeText}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <AppButton
              label={PROBE_LABELS.button}
              variant="outline"
              onPress={() => void check(probeText.trim())}
            />
          </View>
        )}
      </View>
    </Screen>
  );
}
