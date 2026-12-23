import { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { SettingsGroup, StatusLine, SwitchRow } from '@/features/settings/parts';
import { formatDateTime, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Header, Screen } from '@/ui';
import { healthAppName } from './names';
import { healthProbe, healthStore } from './platform';
import type { HealthProbe } from './probe';
import { saveHealthSettings, useHealthSettings, type HealthSettings } from './settings-store';
import type { SyncOutcome } from './sync';
import type { HealthAccess, HealthAvailability, HealthStore } from './types';
import { clearHealthOutcome, useHealthSync } from './use-health-sync';

/** A sync looks this far back from the day it was first turned on: what Health Connect lets an app read. */
export const LOOK_BACK_DAYS = 30;
const DAY_MS = 86_400_000;
const lookBackFrom = (now: number) => new Date(now - LOOK_BACK_DAYS * DAY_MS).toISOString();
const PROBE_WEIGHT_KG = 64.5;

type Direction = keyof HealthAccess;
type Notice = 'healthRefused' | 'healthStopped' | 'healthSaveFailed' | 'healthError' | null;

interface PhoneState {
  readonly availability: HealthAvailability;
  readonly access: HealthAccess | null;
}

async function phoneState(health: HealthStore): Promise<PhoneState> {
  try {
    const availability = await health.availability();
    return { availability, access: availability === 'available' ? await health.granted() : null };
  } catch {
    return { availability: 'unavailable', access: null };
  }
}

/** What the health app says about this phone, re-read on each return: access is changed outside FitLog. */
function useHealthState(health: HealthStore) {
  const [state, setState] = useState<PhoneState | null>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      void phoneState(health).then((found) => {
        if (active) setState(found);
      });
    load();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') load();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [health]);
  const refresh = useCallback(async () => setState(await phoneState(health)), [health]);
  const setAccess = useCallback(
    (access: HealthAccess) => setState((current) => current && { ...current, access }),
    [],
  );
  return { state, setAccess, refresh };
}

/** K-09 connected apps: body weight with Health Connect or Apple Health, one switch per direction (AP-10). */
export function ConnectedAppsScreen({
  health = healthStore,
  probe = healthProbe,
}: {
  health?: HealthStore | null;
  probe?: HealthProbe | null;
}) {
  return (
    <Screen>
      <Header title={t('healthTitle')} back />
      {health ? (
        <HealthSyncSettings health={health} probe={probe} />
      ) : (
        <AppText tone="muted">{t('healthNoStore')}</AppText>
      )}
    </Screen>
  );
}

function HealthSyncSettings({ health, probe }: { health: HealthStore; probe: HealthProbe | null }) {
  const { profile } = useMember();
  const { theme } = useTheme();
  const settings = useHealthSettings(profile.id);
  const { state, setAccess, refresh } = useHealthState(health);
  const { sync, outcome } = useHealthSync(health);
  const [busy, setBusy] = useState(false);
  const [noticeKey, setNoticeKey] = useState<Notice>(null);
  const app = healthAppName(health.source);
  if (!state || !settings) return null;
  const { availability, access } = state;
  if (availability !== 'available') {
    const key = availability === 'update_needed' ? 'healthUpdateNeeded' : 'healthUnavailable';
    return <Banner kind="info" message={tf(key, { app })} />;
  }

  /** Runs one action at a time; a failure says so in fixed words and leaves the choice as it was. */
  async function act(work: () => Promise<void>, failure: Notice) {
    setNoticeKey(null);
    setBusy(true);
    try {
      await work();
    } catch {
      setNoticeKey(failure);
    } finally {
      setBusy(false);
    }
  }
  const save = (change: Partial<HealthSettings>) =>
    saveHealthSettings(profile.id, (current) => ({ ...current, ...change }));

  const turn = (direction: Direction, on: boolean) =>
    act(async () => {
      if (!on) {
        await save({ [direction]: false });
        return;
      }
      const granted = await health.request({
        read: direction === 'read' || settings.read,
        write: direction === 'write' || settings.write,
      });
      setAccess(granted);
      if (!granted[direction]) {
        setNoticeKey('healthRefused');
        return;
      }
      await saveHealthSettings(profile.id, (current) => ({
        ...current,
        [direction]: true,
        since: current.since ?? lookBackFrom(Date.now()),
      }));
      await sync();
    }, 'healthSaveFailed');

  const allowAgain = () =>
    act(async () => {
      setAccess(await health.request({ read: settings.read, write: settings.write }));
      await sync();
    }, 'healthError');

  const stop = () =>
    act(async () => {
      await save({ read: false, write: false });
      clearHealthOutcome(profile.id);
      setNoticeKey('healthStopped');
    }, 'healthSaveFailed');

  const syncNow = () =>
    act(async () => {
      await sync({ asked: true });
      await refresh();
    }, 'healthError');

  const on = settings.read || settings.write;
  const revokedRead = settings.read && access !== null && !access.read;
  const revokedWrite = settings.write && access !== null && !access.write;
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <AppText>{tf('healthIntro', { app })}</AppText>
      {revokedRead && <Banner kind="warning" message={tf('healthRevokedRead', { app })} />}
      {revokedWrite && <Banner kind="warning" message={tf('healthRevokedWrite', { app })} />}
      {(revokedRead || revokedWrite) && (
        <AppButton label={t('healthAllowAgain')} loading={busy} onPress={() => void allowAgain()} />
      )}
      <SettingsGroup>
        <SwitchRow
          icon="monitoring"
          title={tf('healthReadTitle', { app })}
          supporting={t('healthReadSub')}
          value={settings.read}
          disabled={busy}
          onChange={(value) => void turn('read', value)}
        />
        <SwitchRow
          icon="sync"
          title={tf('healthWriteTitle', { app })}
          supporting={tf('healthWriteSub', { app })}
          value={settings.write}
          disabled={busy}
          onChange={(value) => void turn('write', value)}
        />
      </SettingsGroup>
      <AppText variant="caption" tone="muted">
        {t('healthWindow')}
      </AppText>
      {health.source === 'apple_health' && (
        <AppText variant="caption" tone="muted">
          {t('healthAppleReadNote')}
        </AppText>
      )}
      <NoticeLine notice={noticeKey} app={app} />
      {on && (
        <>
          <AppText tone="muted">
            {settings.lastSyncAt
              ? tf('healthLastSync', {
                  when: formatDateTime(settings.lastSyncAt, profile.timezone),
                })
              : t('healthNeverSynced')}
          </AppText>
          <OutcomeLines outcome={outcome} app={app} />
          <AppButton label={t('healthSyncNow')} loading={busy} onPress={() => void syncNow()} />
        </>
      )}
      <AppButton
        variant="outline"
        label={tf('healthOpenApp', { app })}
        onPress={() => void act(() => health.openSettings(), 'healthError')}
      />
      {on && (
        <AppButton variant="outline" label={t('healthStop')} onPress={() => void stop()} />
      )}
      {probe && (
        <>
          <AppButton
            variant="secondary"
            label={t('healthProbeWrite')}
            onPress={() => void act(() => probe.write(PROBE_WEIGHT_KG), 'healthError')}
          />
          <AppButton
            variant="secondary"
            label={t('healthProbeClear')}
            onPress={() =>
              void act(() => probe.clear(settings.since ?? lookBackFrom(Date.now())), 'healthError')
            }
          />
        </>
      )}
    </View>
  );
}

function NoticeLine({ notice, app }: { notice: Notice; app: string }) {
  if (!notice) return null;
  return (
    <StatusLine
      text={tf(notice, { app })}
      tone={notice === 'healthStopped' ? 'default' : 'error'}
    />
  );
}

function OutcomeLines({ outcome, app }: { outcome: SyncOutcome | null; app: string }) {
  if (outcome?.state === 'error') return <StatusLine text={t('healthError')} tone="error" />;
  if (outcome?.state !== 'done') return null;
  const { imported, written, removed, failed, offline } = outcome;
  return (
    <>
      <StatusLine text={tf('healthResult', { app, imported, written, removed })} />
      {failed > 0 && <StatusLine text={tf('healthSomeFailed', { count: failed })} tone="error" />}
      {offline && <StatusLine text={tf('healthOffline', { app })} />}
    </>
  );
}
