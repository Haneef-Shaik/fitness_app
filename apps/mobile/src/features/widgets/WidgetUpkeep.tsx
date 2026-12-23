import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { useLocalToday } from '@/features/today/use-local-today';
import { widgetPublisher } from './publish';
import type { WidgetPublisher } from './publisher';
import { buildSnapshot, sameFigures, type WidgetSnapshot } from './snapshot';
import { useWidgetLockPreference } from './use-widget-lock';

/**
 * Keeps the widgets on the committed records (AP-8). The store notifies only after its write is acknowledged, so a set
 * or a meal reaches the widget once it is durably on the phone, synced or not. It is written at once, never debounced:
 * the member may press Home straight after logging. Leaving or returning to the app restamps the time. Renders nothing.
 */
export function WidgetUpkeep({
  publisher = widgetPublisher,
  now = () => new Date(),
}: {
  publisher?: Pick<WidgetPublisher, 'open' | 'publish'>;
  now?: () => Date;
}) {
  const { profile, data, ready } = useMember();
  const date = useLocalToday(profile.timezone);
  const lockDetails = useWidgetLockPreference(profile.id).value;
  const sent = useRef<WidgetSnapshot | null>(null);
  const publish = useRef<(restamp: boolean) => void>(() => {});
  const clock = useRef(now);

  useEffect(() => {
    publisher.open(profile.id);
    sent.current = null;
  }, [publisher, profile.id]);

  useEffect(() => {
    clock.current = now;
    publish.current = (restamp) => {
      if (!ready) return;
      const snapshot = buildSnapshot({
        userId: profile.id,
        data,
        timezone: profile.timezone,
        locale: profile.locale,
        weeklyGoal: profile.weeklyGoal,
        now: clock.current(),
        lockDetails,
      });
      if (!restamp && sent.current && sameFigures(sent.current, snapshot)) return;
      sent.current = snapshot;
      void publisher.publish(snapshot).then((written) => {
        // Not written: the same figures must not be skipped as already on the widget.
        if (!written && sent.current === snapshot) sent.current = null;
      });
    };
  });

  useEffect(() => {
    publish.current(false);
  }, [publisher, data, ready, date, lockDetails, profile.id, profile.timezone, profile.locale]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' || state === 'background') publish.current(true);
    });
    return () => subscription.remove();
  }, []);

  return null;
}
