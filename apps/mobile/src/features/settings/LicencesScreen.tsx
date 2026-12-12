import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { fontLicences, type FontLicence } from '@/theme/font-licences';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Header, Icon, Screen } from '@/ui';
import { licenceTexts } from './licence-texts';
import { seedSources, type SeedSource } from './seed-sources';

/** One bundled font: family, licence and package, copyright line, and the full licence text on request. */
function FontCard({ entry }: { entry: FontLicence }) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const text = licenceTexts[entry.noticeFile];
  return (
    <Card>
      <AppText variant="titleMedium">{entry.family}</AppText>
      <AppText tone="muted">
        {tf('setFontLicence', {
          licence: entry.licence.name,
          package: entry.package,
          version: entry.version,
        })}
      </AppText>
      <AppText tone="muted">{entry.copyright ?? t('setNoCopyright')}</AppText>
      {!!text && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tf(open ? 'setHideLicenceLabel' : 'setShowLicenceLabel', {
            family: entry.family,
          })}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((value) => !value)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.sm,
            minHeight: theme.dimensions.touchTarget,
          }}
        >
          <Icon name="expand_more" role="primary" size={theme.dimensions.icon} />
          <AppText variant="titleMedium" tone="accent">
            {open ? t('setHideLicence') : t('setShowLicence')}
          </AppText>
        </Pressable>
      )}
      {open && !!text && (
        <AppText variant="caption" selectable>
          {text}
        </AppText>
      )}
    </Card>
  );
}

const sourcesOf = (section: SeedSource['section']) =>
  seedSources.filter((source) => source.section === section);

/** One content source: its title, licence and versions, and the credit its licence asks for. */
function SourceCard({ source }: { source: SeedSource }) {
  return (
    <Card>
      <AppText variant="titleMedium">{t(source.title)}</AppText>
      <AppText tone="muted">
        {tf('setContentLicence', {
          licence: t(source.licenceName),
          versions: source.versions.join(', '),
        })}
      </AppText>
      {!!source.credit && (
        <AppText variant="caption" selectable>
          {t(source.credit)}
        </AppText>
      )}
    </Card>
  );
}

/** K-10 licences: every bundled font with its licence text, and every content seed source. */
export function LicencesScreen() {
  const { theme } = useTheme();
  return (
    <Screen>
      <Header title={t('setLicencesTitle')} back />
      <AppText variant="title" accessibilityRole="header">
        {t('setFontsSection')}
      </AppText>
      <View style={{ gap: theme.spacing.sm }}>
        {fontLicences.map((entry) => (
          <FontCard key={entry.package} entry={entry} />
        ))}
      </View>
      <AppText variant="title" accessibilityRole="header">
        {t('setContentSection')}
      </AppText>
      {sourcesOf('exercise').map((source) => (
        <SourceCard key={source.id} source={source} />
      ))}
      <AppText variant="title" accessibilityRole="header">
        {t('setFoodDataSection')}
      </AppText>
      {sourcesOf('food').map((source) => (
        <SourceCard key={source.id} source={source} />
      ))}
    </Screen>
  );
}
