import { View } from 'react-native';
import { fontLicences, type FontLicence } from '@/theme/font-licences';
import { ExternalLink } from '@/features/food/barcode/ExternalLink';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Header, Screen } from '@/ui';
import { artworkLicences } from './artwork-licences';
import { CodeLicences } from './CodeLicences';
import { licenceTexts } from './licence-texts';
import { NoticeCard } from './NoticeCard';
import { seedSources, type SeedSource } from './seed-sources';

/** One bundled font: family, licence and package, copyright line, and the full licence text on request. */
function FontCard({ entry }: { entry: FontLicence }) {
  return (
    <NoticeCard
      name={entry.family}
      lines={[
        tf('setFontLicence', {
          licence: entry.licence.name,
          package: entry.package,
          version: entry.version,
        }),
        entry.copyright ?? t('setNoCopyright'),
      ]}
      text={licenceTexts[entry.noticeFile]}
    />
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

/**
 * K-10 licences: every bundled font and the body diagram with their licence texts, every content seed source, the
 * database scanned barcodes are looked up in, and the code and native libraries.
 */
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
        {t('setArtworkSection')}
      </AppText>
      <View style={{ gap: theme.spacing.sm }}>
        {artworkLicences.map((entry) => (
          <NoticeCard
            key={entry.name}
            name={entry.name}
            lines={[tf('setArtworkLicence', { licence: entry.licence }), entry.copyright]}
            text={entry.text}
          />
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
      <AppText variant="title" accessibilityRole="header">
        {t('setBarcodeSection')}
      </AppText>
      <Card>
        <AppText selectable>{t('setBarcodeNotice')}</AppText>
        <ExternalLink label={t('setBarcodeSiteLink')} url="https://openfoodfacts.org" />
        <ExternalLink
          label={t('setBarcodeLicenceLink')}
          url="https://opendatacommons.org/licenses/odbl/1-0/"
        />
      </Card>
      <CodeLicences />
    </Screen>
  );
}
