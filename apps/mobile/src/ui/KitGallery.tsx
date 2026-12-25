import { useState, type PropsWithChildren } from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AiProposalCard } from './AiProposalCard';
import { AppButton } from './AppButton';
import { AppText } from './AppText';
import { Banner } from './Banner';
import { ButtonGroup } from './ButtonGroup';
import { Card } from './Card';
import { Chip } from './Chip';
import { DateField } from './DateField';
import { Dialog } from './Dialog';
import { ListRow } from './ListRow';
import { ProgressRing } from './ProgressRing';
import { Screen } from './Screen';
import { Sheet } from './Sheet';
import { ShapeBadge } from './ShapeBadge';
import { StatePanel } from './StatePanel';
import { WavyProgress } from './WavyProgress';

const noop = () => {};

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

function Buttons() {
  return (
    <Section title={t('kitButtons')}>
      <AppButton label={t('kitLogSet')} size="logger" icon="check" onPress={noop} />
      <AppButton label={t('primaryButton')} onPress={noop} />
      <AppButton label={t('secondaryButton')} variant="secondary" onPress={noop} />
      <AppButton label={t('kitOutlineButton')} variant="outline" onPress={noop} />
      <AppButton label={t('disabledButton')} disabled onPress={noop} />
      <AppButton label={t('loadingButton')} loading onPress={noop} />
    </Section>
  );
}

function Progress() {
  const [unit, setUnit] = useState<'kg' | 'lb'>('kg');
  return (
    <Section title={t('kitProgress')}>
      <View style={{ alignItems: 'center' }}>
        <WavyProgress
          variant="circular"
          value={0.6}
          label={t('kitRestTimer')}
          valueText={t('kitRestSpoken')}
        >
          <AppText variant="numberLarge">{t('kitRestFigure')}</AppText>
        </WavyProgress>
      </View>
      <ButtonGroup
        label={t('kitRestTimer')}
        items={[
          { key: 'less', label: t('kitRestLess'), onPress: noop },
          { key: 'more', label: t('kitRestMore'), onPress: noop },
          { key: 'skip', label: t('kitRestSkip'), icon: 'skip_next', onPress: noop },
        ]}
      />
      <WavyProgress variant="linear" value={0.4} label={t('kitSyncLabel')} />
      <WavyProgress variant="linear" value={null} label={t('kitStateLoading')} />
      <View style={{ alignItems: 'center' }}>
        <ProgressRing
          value={96}
          target={140}
          label={t('kitProteinLabel')}
          unit={t('kitGramUnit')}
        />
      </View>
      <ButtonGroup
        label={t('kitUnits')}
        selection="single"
        items={[
          { key: 'kg', label: t('kitKg'), selected: unit === 'kg', onPress: () => setUnit('kg') },
          { key: 'lb', label: t('kitLb'), selected: unit === 'lb', onPress: () => setUnit('lb') },
        ]}
      />
    </Section>
  );
}

function CoachProposals() {
  const [ticked, setTicked] = useState(false);
  return (
    <Section title={t('kitCoach')}>
      <AiProposalCard
        label={t('kitCoachLabel')}
        title={t('kitCoachTitle')}
        detail={t('kitCoachDetail')}
        actions={[
          { label: t('kitCoachAction'), onPress: noop },
          { label: t('kitCoachNotNow'), onPress: noop, variant: 'outline' },
        ]}
      />
      <AiProposalCard
        label={t('kitCoachLabel')}
        title={t('kitFoodTitle')}
        confidence={t('kitUnsure')}
        selection={{ checked: ticked, onChange: setTicked }}
      />
      <AiProposalCard
        label={t('kitCoachLabel')}
        title={t('kitCoachTitle')}
        state="accepted"
        stateText={t('kitCoachAccepted')}
      />
      <AiProposalCard
        label={t('kitCoachLabel')}
        title={t('kitCoachTitle')}
        state="dismissed"
        stateText={t('kitCoachDismissed')}
      />
    </Section>
  );
}

function ChipsAndBadges() {
  const { theme } = useTheme();
  const [chest, setChest] = useState(true);
  return (
    <Section title={t('kitChips')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <Chip label={t('kitChipPr')} tone="accent" icon="bolt" />
        <Chip label={t('kitChipFreeze')} tone="streak" icon="local_fire_department" />
        <Chip label={t('kitCoachLabel')} tone="coach" icon="psychology" />
        <Chip label={t('kitChipChest')} selected={chest} onPress={() => setChest(!chest)} />
        <Chip label={t('kitLb')} tone="neutral" />
      </View>
      <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
        <ShapeBadge icon="fitness_center" shape="cookie12" label={t('kitBadgeBarbell')} />
        <ShapeBadge icon="check" shape="cookie9" tone="tonal" />
        <ShapeBadge icon="star" shape="clover4" tone="neutral" />
        <ShapeBadge icon="psychology" shape="circle" tone="coach" />
      </View>
    </Section>
  );
}

function RowsAndCards() {
  return (
    <Section title={t('kitRows')}>
      <ListRow
        title={t('kitRowTitle')}
        supporting={t('kitRowSupporting')}
        leading={<ShapeBadge icon="fitness_center" shape="cookie9" />}
        trailingText={t('kitRowTrailing')}
        onPress={noop}
      />
      <ListRow title={t('kitRowTitle')} supporting={t('kitRowSupporting')} />
      <Card tone="tonal" radius="hero">
        <AppText variant="titleLarge">{t('kitCardTitle')}</AppText>
        <AppText>{t('kitCardBody')}</AppText>
      </Card>
      <Card tone="surface" radius="list">
        <AppText>{t('kitCardBody')}</AppText>
      </Card>
    </Section>
  );
}

function Banners() {
  return (
    <Section title={t('kitBanners')}>
      <Banner kind="success" title={t('kitBannerLogged')} message={t('kitBannerLoggedBody')} />
      <Banner kind="offline" title={t('kitBannerOffline')} message={t('kitBannerOfflineBody')} />
      <Banner kind="warning" title={t('kitBannerWarn')} message={t('kitBannerWarnBody')} />
      <Banner
        kind="error"
        title={t('kitBannerError')}
        message={t('kitBannerErrorBody')}
        actionLabel={t('kitTryAgain')}
        onAction={noop}
        dismissLabel={t('kitDismiss')}
        onDismiss={noop}
      />
    </Section>
  );
}

function SharedStates() {
  return (
    <Section title={t('kitStates')}>
      <StatePanel kind="loading" title={t('kitStateLoading')} />
      <StatePanel kind="empty" title={t('kitStateEmpty')} body={t('kitStateEmptyBody')} />
      <StatePanel
        kind="filteredEmpty"
        title={t('kitStateFiltered')}
        body={t('kitStateFilteredBody')}
        action={{ label: t('kitClearFilters'), onPress: noop }}
      />
      <StatePanel
        kind="error"
        title={t('kitStateError')}
        body={t('kitStateErrorBody')}
        action={{ label: t('kitTryAgain'), onPress: noop }}
        supportReference={t('kitSupportRef')}
      />
      <StatePanel
        kind="unauthorized"
        title={t('kitStateUnauthorized')}
        body={t('kitStateUnauthorizedBody')}
      />
    </Section>
  );
}

function Overlays() {
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [date, setDate] = useState('2026-12-25');
  return (
    <Section title={t('kitOverlays')}>
      <AppButton label={t('kitOpenSheet')} variant="secondary" onPress={() => setSheet(true)} />
      <AppButton label={t('kitOpenDialog')} variant="secondary" onPress={() => setDialog(true)} />
      <DateField
        label={t('scheduleFrom')}
        placeholder={t('datePlaceholder')}
        value={date}
        min="2020-01-01"
        max="2030-12-31"
        openYear={2026}
        onChange={setDate}
      />
      <Sheet
        visible={sheet}
        title={t('kitSheetTitle')}
        closeLabel={t('kitClose')}
        onDismiss={() => setSheet(false)}
      >
        <AppText>{t('kitSheetBody')}</AppText>
      </Sheet>
      <Dialog
        visible={dialog}
        title={t('kitDialogTitle')}
        message={t('kitDialogBody')}
        confirmLabel={t('kitDiscard')}
        cancelLabel={t('kitKeepTraining')}
        onConfirm={() => setDialog(false)}
        onCancel={() => setDialog(false)}
      />
    </Section>
  );
}

/** Every kit component with illustrative content, for the dev gallery and its release-build captures (DS-4). */
export function KitGallery() {
  const { theme } = useTheme();
  return (
    <View testID="kit-gallery" style={{ gap: theme.spacing.xxl }}>
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="headline" accessibilityRole="header">
          {t('kitTitle')}
        </AppText>
        <AppText tone="muted">{t('kitIntro')}</AppText>
      </View>
      <Buttons />
      <Progress />
      <CoachProposals />
      <ChipsAndBadges />
      <RowsAndCards />
      <Banners />
      <SharedStates />
      <Overlays />
    </View>
  );
}

/** The gallery as a screen, for a build that shows it instead of the app (EXPO_PUBLIC_KIT_GALLERY=1). */
export function KitGalleryScreen() {
  return (
    <Screen>
      <KitGallery />
    </Screen>
  );
}
