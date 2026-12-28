import { useState } from 'react';
import { useMember } from '@/data/MemberProvider';
import { useLocalToday } from '@/features/today/use-local-today';
import { getCurrentLocale, t } from '@/lib/i18n';
import { AppButton, AppText, Header, Screen } from '@/ui';
import { SettingsGroup, StatusLine, SwitchRow } from '@/features/settings/parts';
import { canPinWidget, pinWidget } from './platform';
import { buildSnapshot } from './snapshot';
import { useWidgetLockPreference } from './use-widget-lock';
import { widgetView } from './view';
import { WidgetPreview } from './WidgetPreview';

/** AP-8: what the home screen will show, the lock-screen choice, and adding the widget. */
export function WidgetSettingsScreen() {
  const { profile, data } = useMember();
  // Redraws the preview when the member's day turns over.
  useLocalToday(profile.timezone);
  const lock = useWidgetLockPreference(profile.id);
  const [added, setAdded] = useState('');
  const now = new Date();
  const snapshot = buildSnapshot({
    userId: profile.id,
    data,
    timezone: profile.timezone,
    locale: profile.locale,
    weeklyGoal: profile.weeklyGoal,
    now,
    lockDetails: lock.value,
  });
  const home = widgetView(snapshot, 'home', now, getCurrentLocale());
  const locked = widgetView(snapshot, 'lock', now, getCurrentLocale());

  async function add() {
    setAdded('');
    const asked = await pinWidget().catch(() => false);
    setAdded(t(asked ? 'widgetAddAsked' : 'widgetAddByHand'));
  }

  return (
    <Screen>
      <Header title={t('widgetTitle')} back />
      <AppText tone="muted">{t('widgetIntro')}</AppText>
      <AppText variant="titleMedium">{t('widgetPreview')}</AppText>
      <WidgetPreview view={home} protein={snapshot.protein} />
      <AppText variant="bodyMedium" tone="muted">
        {t('widgetFresh')}
      </AppText>
      {canPinWidget ? (
        <AppButton label={t('widgetAdd')} icon="add" onPress={() => void add()} />
      ) : (
        <AppText>{t('widgetAddByHand')}</AppText>
      )}
      {added !== '' && (
        <AppText tone="muted" accessibilityLiveRegion="polite">
          {added}
        </AppText>
      )}
      <AppText variant="titleMedium">{t('widgetPreviewLock')}</AppText>
      <WidgetPreview view={locked} protein={snapshot.protein} />
      <SettingsGroup>
        <SwitchRow
          icon="lock"
          title={t('widgetLockTitle')}
          supporting={t('widgetLockSub')}
          value={lock.value}
          onChange={(on) => void lock.save(on)}
        />
      </SettingsGroup>
      <StatusLine text={lock.saveFailed ? t('widgetSaveFailed') : ''} tone="error" />
    </Screen>
  );
}
