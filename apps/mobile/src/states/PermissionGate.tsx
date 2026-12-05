import { useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { StatePanel } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import {
  createPermissionPrimer,
  type PermissionGateway,
  type PermissionKind,
  type PrimerPhase,
  type PrimerStorage,
} from './permission-primer';

interface KindCopy {
  icon: IconName;
  primerTitle: CopyKey;
  primerBody: CopyKey;
  manualTitle: CopyKey;
  manualBody: CopyKey;
}

const copyFor = {
  notifications: {
    icon: 'notifications',
    primerTitle: 'permNotificationsTitle',
    primerBody: 'permNotificationsBody',
    manualTitle: 'permNotificationsOffTitle',
    manualBody: 'permNotificationsOffBody',
  },
  camera: {
    icon: 'photo_camera',
    primerTitle: 'permCameraTitle',
    primerBody: 'permCameraBody',
    manualTitle: 'permCameraOffTitle',
    manualBody: 'permCameraOffBody',
  },
  photos: {
    icon: 'photo_camera',
    primerTitle: 'permPhotosTitle',
    primerBody: 'permPhotosBody',
    manualTitle: 'permPhotosOffTitle',
    manualBody: 'permPhotosOffBody',
  },
} as const satisfies Record<PermissionKind, KindCopy>;

const deviceStorage: PrimerStorage = AsyncStorage;

export interface PermissionGateProps {
  kind: PermissionKind;
  /** The system side. The real one wraps the platform's permission module. */
  gateway: PermissionGateway;
  storage?: PrimerStorage;
  /** The manual alternative, shown under the "off" explanation (for example, search for a food). */
  manual?: ReactNode;
}

/**
 * The primer for one permission, run through `createPermissionPrimer`'s rules. The primer is made once
 * per mount, from the first gateway and storage given, so a caller that builds its gateway inline cannot
 * restart it: the member is never offered the primer twice by a re-render.
 */
export function usePermissionPrimer(
  kind: PermissionKind,
  gateway: PermissionGateway,
  storage: PrimerStorage,
) {
  const [primer] = useState(() => createPermissionPrimer({ kind, gateway, storage }));
  const [phase, setPhase] = useState<PrimerPhase | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void primer
      .begin()
      .catch((): PrimerPhase => 'manual')
      .then((next) => {
        if (mounted.current) setPhase(next);
      });
    return () => {
      mounted.current = false;
    };
  }, [primer]);
  const apply = (next: PrimerPhase) => {
    if (mounted.current) setPhase(next);
  };
  return {
    phase,
    accept: () => primer.accept().then(apply),
    decline: () => primer.decline().then(apply),
  };
}

/**
 * L-06. Shows the primer once, before the native prompt; then the children when allowed, or the manual
 * alternative with a way to the system settings after a denial or "Not now". It never shows the primer
 * a second time (see `permission-primer.ts`).
 */
export function PermissionGate(props: PropsWithChildren<PermissionGateProps>) {
  // A different permission is a different primer: start afresh when the kind changes.
  return <PermissionGateBody key={props.kind} {...props} />;
}

function PermissionGateBody({
  kind,
  gateway,
  storage = deviceStorage,
  manual,
  children,
}: PropsWithChildren<PermissionGateProps>) {
  const { theme } = useTheme();
  const { phase, accept, decline } = usePermissionPrimer(kind, gateway, storage);
  const copy = copyFor[kind];
  if (phase === null) return null;
  if (phase === 'granted') return <>{children}</>;
  if (phase === 'primer') {
    return (
      <StatePanel
        kind="empty"
        icon={copy.icon}
        title={t(copy.primerTitle)}
        body={t(copy.primerBody)}
        action={{ label: t('permContinue'), onPress: () => void accept() }}
        secondaryAction={{ label: t('permNotNow'), onPress: () => void decline() }}
      />
    );
  }
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <StatePanel
        kind="unauthorized"
        title={t(copy.manualTitle)}
        body={t(copy.manualBody)}
        action={{ label: t('permOpenSettings'), onPress: () => void gateway.openSettings() }}
      />
      {manual}
    </View>
  );
}
