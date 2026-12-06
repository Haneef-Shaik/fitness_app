import type { PropsWithChildren } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Screen, StatePanel } from '@/ui';
import { CachedContent } from './CachedContent';
import { ConflictState } from './ConflictState';
import { ErrorState } from './ErrorState';
import { MaintenanceBanner } from './MaintenanceBanner';
import { NotFoundState } from './NotFoundState';
import { PermissionGate } from './PermissionGate';
import { primerStorageKey, type PermissionGateway, type PrimerStorage } from './permission-primer';
import { SessionExpiredState } from './SessionExpiredState';
import { SyncCentre, type SyncItem } from './SyncCentre';

const noop = () => {};
const ZONE = 'Asia/Kolkata';
const SAVED_AT = '2026-12-05T09:30:00Z';

/** Illustrative sync items; the rejected one carries raw server text to show that it is never drawn. */
const syncItems: readonly SyncItem[] = [
  { id: 'gallery-op-1', kind: 'set.commit', status: 'pending', createdAt: SAVED_AT },
  { id: 'gallery-op-2', kind: 'set.edit', status: 'conflict', createdAt: SAVED_AT },
  {
    id: 'gallery-op-3',
    kind: 'session.finish',
    status: 'rejected',
    createdAt: SAVED_AT,
    error: 'new row violates row-level security policy for table "sessions"',
  },
];

/** A system that has not been asked yet, and one that will say no: no native module is involved. */
const askingGateway: PermissionGateway = {
  check: async () => 'undetermined',
  request: async () => 'denied',
  openSettings: async () => {},
};

function memoryStorage(initial: Record<string, string> = {}): PrimerStorage {
  const data = { ...initial };
  return {
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
}

const freshStorage = memoryStorage();
const deniedStorage = memoryStorage({ [primerStorageKey('camera')]: 'denied' });

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="titleLarge" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** Every system state (docs/22 page 15) with illustrative content, for the dev route and the release-build captures (SC-7). */
export function StatesGallery() {
  const { theme } = useTheme();
  return (
    <View testID="states-gallery" style={{ gap: theme.spacing.xxl }}>
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="headline" accessibilityRole="header">
          {t('statesGalleryTitle')}
        </AppText>
        <AppText tone="muted">{t('statesGalleryIntro')}</AppText>
      </View>
      <Section title={t('galleryEmpty')}>
        <StatePanel kind="empty" title={t('kitStateEmpty')} body={t('kitStateEmptyBody')} />
      </Section>
      <Section title={t('galleryFilteredEmpty')}>
        <StatePanel
          kind="filteredEmpty"
          title={t('kitStateFiltered')}
          body={t('kitStateFilteredBody')}
          action={{ label: t('kitClearFilters'), onPress: noop }}
        />
      </Section>
      <Section title={t('galleryLoading')}>
        <StatePanel kind="loading" title={t('kitStateLoading')} />
      </Section>
      <Section title={t('galleryOffline')}>
        <CachedContent staleReason="offline" lastUpdated={SAVED_AT} timeZone={ZONE}>
          <Text style={{ color: theme.colors.onSurface }}>{t('galleryRowOne')}</Text>
          <Text style={{ color: theme.colors.onSurface }}>{t('galleryRowTwo')}</Text>
        </CachedContent>
        <CachedContent staleReason="error" lastUpdated={SAVED_AT} timeZone={ZONE} onRetry={noop}>
          <Text style={{ color: theme.colors.onSurface }}>{t('galleryRowOne')}</Text>
        </CachedContent>
      </Section>
      <Section title={t('gallerySyncCentre')}>
        <SyncCentre
          items={syncItems}
          syncing={false}
          offline
          lastUpdated={SAVED_AT}
          timeZone={ZONE}
          onSync={noop}
          onReview={noop}
        />
      </Section>
      <Section title={t('galleryError')}>
        <ErrorState
          referenceId="gallery-failure-1"
          error={new Error('Network request failed')}
          onRetry={noop}
        />
      </Section>
      <Section title={t('galleryNotFound')}>
        <NotFoundState onGoHome={noop} />
      </Section>
      <Section title={t('gallerySessionExpired')}>
        <SessionExpiredState onSignIn={noop} />
      </Section>
      <Section title={t('galleryPrimerBefore')}>
        <PermissionGate kind="notifications" gateway={askingGateway} storage={freshStorage}>
          <Text>{t('galleryRowOne')}</Text>
        </PermissionGate>
      </Section>
      <Section title={t('galleryPrimerAfter')}>
        <PermissionGate
          kind="camera"
          gateway={askingGateway}
          storage={deniedStorage}
          manual={
            <Text style={{ color: theme.colors.onSurfaceVariant }}>
              {t('galleryManualAlternative')}
            </Text>
          }
        >
          <Text>{t('galleryRowOne')}</Text>
        </PermissionGate>
      </Section>
      <Section title={t('galleryConflict')}>
        <ConflictState
          server={{ title: t('galleryConflictServer'), detail: t('galleryConflictServerDetail') }}
          local={{ title: t('galleryConflictLocal'), detail: t('galleryConflictLocalDetail') }}
          onKeepServer={noop}
          onReview={noop}
        />
      </Section>
      <Section title={t('galleryMaintenance')}>
        <MaintenanceBanner capability={t('galleryCapability')} />
        <MaintenanceBanner capability={t('galleryCapability')} degraded />
      </Section>
    </View>
  );
}

/** The gallery as a screen, for a build that shows it instead of the app (EXPO_PUBLIC_KIT_GALLERY=states). */
export function StatesGalleryScreen() {
  return (
    <Screen>
      <StatesGallery />
    </Screen>
  );
}
