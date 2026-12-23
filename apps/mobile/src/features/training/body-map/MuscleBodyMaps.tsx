/** AP-4: the diagram as each screen uses it: roles (D-02, E-08) and a period's working sets (G-05). */
import { t } from '@/lib/i18n';
import { AppText } from '@/ui';
import { BodyMap } from './BodyMap';
import { roleMap, volumeMap } from './body-map-model';
import { roleText, volumeText } from './body-map-text';

export function RoleBodyMap({
  primary,
  secondary,
}: {
  primary: readonly string[];
  secondary: readonly string[];
}) {
  const data = roleMap(primary, secondary);
  return (
    <BodyMap
      data={data}
      label={roleText(primary, secondary, data.undrawn)}
      legend={[
        { level: 3, text: t('bodyMapMain') },
        { level: 1, text: t('bodyMapSecondary') },
      ]}
    />
  );
}

export function VolumeBodyMap({
  muscles,
}: {
  muscles: readonly { muscle: string; workingSets: number }[];
}) {
  const data = volumeMap(muscles);
  return (
    <>
      <BodyMap
        data={data}
        label={volumeText(muscles, data.undrawn)}
        legend={[
          { level: 3, text: t('bodyMapMost') },
          { level: 2, text: t('bodyMapSome') },
          { level: 1, text: t('bodyMapFewest') },
        ]}
      />
      {Object.keys(data.levels).length > 0 && (
        <AppText variant="bodySmall" tone="muted">
          {t('bodyMapVolumeNote')}
        </AppText>
      )}
    </>
  );
}
