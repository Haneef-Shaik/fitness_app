import { View } from 'react-native';
import { confidenceBand } from '@fitlog/domain';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AiProposalCard, AppButton } from '@/ui';
import { rowNutrients, type ReviewRow } from './review-model';

const BAND: Record<ReturnType<typeof confidenceBand>, CopyKey> = {
  high: 'foodAiHigh',
  review: 'foodAiCheck',
  unsure: 'foodAiUnsure',
};
const SOURCE: Record<ReviewRow['resolution'], CopyKey> = {
  catalog: 'foodAiFromCatalogue',
  model: 'foodAiEstimate',
  member: 'foodAiByYou',
};

function detail(row: ReviewRow): string {
  const amount =
    row.quantity && row.unit
      ? tf('foodAiAmount', { quantity: row.quantity, unit: row.unit })
      : t('foodAiNoAmount');
  const { kcal } = rowNutrients(row);
  const parts = [
    amount,
    kcal ? tf('foodAiKcal', { value: kcal }) : null,
    t(SOURCE[row.resolution]),
  ];
  return parts.filter(Boolean).join(' · ');
}

/** One proposed item: what it is, how sure the model was in words, and a tick. A logged row is settled. */
export function ReviewRowCard({
  row,
  onToggle,
  onEdit,
}: {
  row: ReviewRow;
  onToggle: (checked: boolean) => void;
  onEdit: () => void;
}) {
  const { theme } = useTheme();
  const name = row.name.trim() || t('foodAiNewItem');
  const common = { label: t('foodAiProposal'), title: name, detail: detail(row) };
  if (row.confirmed)
    return <AiProposalCard {...common} state="accepted" stateText={t('foodAiAdded')} />;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AiProposalCard
        {...common}
        {...(row.resolution === 'member'
          ? {}
          : { confidence: t(BAND[confidenceBand(row.detectionConfidence)]) })}
        selection={{ checked: row.selected, onChange: onToggle }}
      />
      <AppButton label={tf('foodAiEdit', { name })} variant="outline" onPress={onEdit} />
    </View>
  );
}
