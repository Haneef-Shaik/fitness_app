import type { PlanDay } from '@fitlog/domain';
import { AppText, Card } from '@/ui';
import { prescriptionLine } from '@/features/training/programmes/prescription-line';

/** The offered programme day by day, as the member will own it. */
export function DaysPreview({ days }: { readonly days: readonly PlanDay[] }) {
  return (
    <>
      {days.map((day) => (
        <Card key={day.id}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {day.name}
          </AppText>
          {day.notes !== '' && <AppText tone="muted">{day.notes}</AppText>}
          {day.exercises.map((e) => (
            <AppText key={e.id}>{`${e.exercise.name} · ${prescriptionLine(e)}`}</AppText>
          ))}
        </Card>
      ))}
    </>
  );
}
