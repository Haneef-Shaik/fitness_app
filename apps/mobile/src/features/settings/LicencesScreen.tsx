import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { fontLicences, type FontLicence } from '@/theme/font-licences';
import { ExternalLink } from '@/features/food/barcode/ExternalLink';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Header, Icon, Screen } from '@/ui';
import { artworkLicences } from './artwork-licences';
import { licenceTexts } from './licence-texts';
import { seedSources, type SeedSource } from './seed-sources';

/** A licence card: a name, its lines, and the full licence text on request. */
function NoticeCard({
  name,
  lines,
  text,
}: {
  name: string;
  lines: readonly string[];
  text: string | undefined;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <AppText variant="titleMedium">{name}</AppText>
      {lines.map((line) => (
        <AppText key={line} tone="muted">
          {line}
        </AppText>
      ))}
      {!!text && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tf(open ? 'setHideLicenceLabel' : 'setShowLicenceLabel', {
            family: name,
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
 * K-10 licences: every bundled font and the body diagram with their licence texts, every content seed source, and the
 * database scanned barcodes are looked up in.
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
    </Screen>
  );
}
