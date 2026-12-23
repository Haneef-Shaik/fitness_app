import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { healthStore } from './platform';
import { useHealthSettings } from './settings-store';
import type { HealthStore } from './types';
import { useHealthSync } from './use-health-sync';

/**
 * Keeps weight in step while the signed-in app is open (AP-10), for a member who turned a direction on: on start, on each
 * return to the app, when the connection comes back and when a body entry changes. Nothing runs with the app closed. Renders nothing.
 */
export function HealthUpkeep({ health = healthStore }: { health?: HealthStore | null }) {
  const { profile, data, offline, lastLoadedAt } = useMember();
  const settings = useHealthSettings(profile.id);
  const { sync } = useHealthSync(health);
  const enabled = !!settings && (settings.read || settings.write);
  const loaded = lastLoadedAt !== null;
  const entries = data.body.map((entry) => `${entry.id}:${entry.revision}`).join('|');
  const isEnabled = useRef(enabled);
  useEffect(() => {
    isEnabled.current = enabled;
  });

  useEffect(() => {
    if (enabled) void sync();
  }, [enabled, loaded, entries, offline, sync]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isEnabled.current) void sync();
    });
    return () => subscription.remove();
  }, [sync]);

  return null;
}
