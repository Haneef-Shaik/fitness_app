import { View } from 'react-native';
import { useTheme } from '@/theme';
import { AppText, Card, ProgressRing } from '@/ui';
import type { WidgetView } from './view';
import type { ProteinFact } from './snapshot';

/** The widget as the home screen draws it, in the app's own components, with the same words. */
export function WidgetPreview({
  view,
  protein,
}: {
  view: WidgetView;
  protein: ProteinFact | null;
}) {
  const { theme } = useTheme();
  if (view.kind !== 'figures')
    return (
      <Card tone="accent" radius="card">
        <AppText variant="titleLarge" style={{ color: theme.colors.onPrimaryContainer }}>
          {view.title}
        </AppText>
        <AppText style={{ color: theme.colors.onPrimaryContainer }}>{view.hint}</AppText>
      </Card>
    );
  const ink = { color: theme.colors.onPrimaryContainer };
  return (
    <Card tone="surface" style={{ padding: theme.spacing.sm, gap: theme.spacing.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {view.workout !== null && (
          <Card
            tone="accent"
            radius="list"
            style={{ flexGrow: 3, flexBasis: 160, justifyContent: 'center' }}
          >
            <AppText variant="labelLarge" style={ink}>
              {view.workout.label}
            </AppText>
            <AppText variant="headlineSmall" style={ink}>
              {view.workout.title}
            </AppText>
            {view.workout.detail !== null && (
              <AppText variant="bodyMedium" style={ink}>
                {view.workout.detail}
              </AppText>
            )}
          </Card>
        )}
        {view.protein !== null && protein !== null && (
          <Card
            tone="high"
            radius="list"
            style={{ flexGrow: 2, flexBasis: 140, alignItems: 'center' }}
          >
            {protein.grams !== null && view.protein.ratio !== null ? (
              <ProgressRing
                value={protein.grams}
                target={protein.target}
                label={view.protein.label}
                unit="g"
              />
            ) : (
              // No ring for a share the app cannot state: an unknown total is never drawn as zero.
              <>
                <AppText variant="labelLarge">{view.protein.label}</AppText>
                <AppText variant="numberSmall">{view.protein.amount}</AppText>
              </>
            )}
            {view.protein.target !== null && (
              <AppText variant="bodySmall" tone="muted">
                {view.protein.target}
              </AppText>
            )}
            {view.protein.note !== null && (
              <AppText variant="bodySmall" tone="muted">
                {view.protein.note}
              </AppText>
            )}
          </Card>
        )}
      </View>
      <AppText variant="labelSmall" tone="muted" style={{ paddingHorizontal: theme.spacing.sm }}>
        {`${view.date} · ${view.asOf}`}
      </AppText>
    </Card>
  );
}
