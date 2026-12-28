import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ImportPreview, ImportSource } from '@fitlog/domain';
import { formatNumber, t, type CopyKey } from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Header, ListRow, Screen, ShapeBadge } from '@/ui';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { SOURCE_LABEL } from './import-model';
import { PreviewView } from './PreviewView';
import { SetupView } from './SetupView';
import { useHistoryImport, type HistoryImportFlow } from './use-history-import';

const SOURCES: readonly ImportSource[] = ['fitnotes', 'strong', 'hevy', 'food_csv'];

function Start() {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: theme.spacing.lg }}>
      <Pop from={0.6}>
        <ShapeBadge icon="history" shape="cookie12" tone="accent" size={theme.dimensions.heroArt} />
      </Pop>
      <AppText variant="headlineMedium" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {t('impHeroTitle')}
      </AppText>
      <AppText tone="muted" style={{ textAlign: 'center' }}>
        {t('impHeroBody')}
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: theme.spacing.sm,
        }}
      >
        {SOURCES.map((source) => (
          <Chip key={source} label={t(SOURCE_LABEL[source])} />
        ))}
      </View>
    </View>
  );
}

/** The exact column names, for the few who make a food file by hand. */
function FoodColumns() {
  const [open, setOpen] = useState(false);
  return open ? (
    <AppText tone="muted" accessibilityLiveRegion="polite">
      {t('impFoodColumns')}
    </AppText>
  ) : (
    <ListRow title={t('impFoodColumnsAsk')} onPress={() => setOpen(true)} />
  );
}

function Done({ result, flow }: { result: ImportPreview; flow: HistoryImportFlow }) {
  const { theme } = useTheme();
  const router = useRouter();
  const food = flow.file?.source === 'food_csv';
  const tiles: readonly [CopyKey, number][] = [
    ['impDoneCreated', result.created],
    ['impDoneReplaced', result.replaced],
    ['impDoneSkipped', result.skipped],
    ['impDoneExercises', result.exercisesCreated],
  ];
  return (
    <View style={{ alignItems: 'center', gap: theme.spacing.lg }}>
      <Pop from={0.3} style={{ alignItems: 'center', justifyContent: 'center' }}>
        <MomentumAsset
          name="imgSunny"
          size={theme.dimensions.wavyRing}
          tint={theme.colors.secondaryContainer}
        />
        <View style={{ position: 'absolute' }}>
          <ShapeBadge icon="check_circle" tone="accent" size={theme.dimensions.heroArt} />
        </View>
      </Pop>
      <AppText variant="headlineMedium" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {t('impDoneTitle')}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {tiles.map(([label, value]) => (
          <Card key={label} tone="high" radius="list" style={{ flexGrow: 1, flexBasis: 140 }}>
            <AppText variant="numberMedium">{formatNumber(value)}</AppText>
            <AppText variant="caption" tone="muted">
              {t(label)}
            </AppText>
          </Card>
        ))}
      </View>
      <View style={{ alignSelf: 'stretch', gap: theme.spacing.sm }}>
        <AppButton
          label={t(food ? 'impSeeFood' : 'impSeeWorkouts')}
          onPress={() => router.push(food ? '/food' : '/history')}
        />
        <AppButton label={t('impAnother')} variant="secondary" onPress={flow.reset} />
      </View>
    </View>
  );
}

/** AP-5 (PRD 24.1): bring history over from FitNotes, Strong, Hevy or a food CSV: pick, check, confirm. */
export function ImportHistoryScreen() {
  const flow = useHistoryImport();
  const pickButton = (
    <AppButton
      label={t(flow.file ? 'impOther' : 'impPick')}
      variant={flow.file ? 'outline' : 'primary'}
      size={flow.file ? 'standard' : 'logger'}
      loading={flow.busy && !flow.file}
      onPress={() => void flow.choose()}
    />
  );
  return (
    <Screen>
      <Header title={t('impTitle')} back />
      {flow.done ? (
        <Done result={flow.done} flow={flow} />
      ) : (
        <>
          {flow.file ? (
            flow.checked ? (
              <PreviewView flow={flow} />
            ) : (
              <SetupView flow={flow} />
            )
          ) : (
            <Start />
          )}
          {flow.problem && <Banner kind="error" message={t(flow.problem)} />}
          {flow.file && !flow.checked && (
            <AppButton
              label={t('impCheck')}
              size="logger"
              loading={flow.busy}
              onPress={() => void flow.check()}
            />
          )}
          {!flow.checked && pickButton}
          {!flow.file && <FoodColumns />}
        </>
      )}
    </Screen>
  );
}
