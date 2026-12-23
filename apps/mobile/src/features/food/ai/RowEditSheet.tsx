import { useState } from 'react';
import type { Food } from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { AppButton, Field, ListRow, Sheet } from '@/ui';
import { searchSubjects } from '../food-search';
import { NutrientFields } from '../NutrientFields';
import {
  editNutrient,
  rowNutrients,
  setName,
  setQuantity,
  setUnit,
  applyFood,
  type ReviewRow,
} from './review-model';

const MATCHES = 5;

/** H-08 edit: name, amount, unit and values of one row, or a food from the member's list. Nothing is sent from here. */
export function RowEditSheet({
  row,
  foods,
  onChange,
  onRemove,
  onClose,
}: {
  row: ReviewRow | null;
  foods: readonly Food[];
  onChange: (next: ReviewRow) => void;
  onRemove: (candidateId: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const matches = query.trim()
    ? searchSubjects({
        foods: [...foods],
        recipes: [],
        favourites: [],
        query,
        scope: 'all',
        limit: MATCHES,
      }).flatMap((s) => (s.kind === 'food' ? [s.food] : []))
    : [];
  const close = () => {
    setQuery('');
    onClose();
  };
  return (
    <Sheet
      visible={!!row}
      title={t('foodAiEditTitle')}
      closeLabel={t('close')}
      onDismiss={close}
      testID="food-ai-edit"
    >
      {row && (
        <>
          <Field
            label={t('foodAiName')}
            value={row.name}
            maxLength={100}
            onChangeText={(v) => onChange(setName(row, v))}
          />
          <Field
            label={t('foodAiQuantity')}
            value={row.quantity}
            inputMode="decimal"
            onChangeText={(v) => onChange(setQuantity(row, v))}
          />
          <Field
            label={t('foodAiUnit')}
            value={row.unit}
            maxLength={20}
            autoCapitalize="none"
            onChangeText={(v) => onChange(setUnit(row, v))}
          />
          <NutrientFields
            values={rowNutrients(row)}
            onChange={(key, v) => onChange(editNutrient(row, key, v))}
          />
          <Field
            label={t('foodAiFindFood')}
            value={query}
            autoCapitalize="none"
            onChangeText={setQuery}
          />
          {matches.map((food) => (
            <ListRow
              key={food.id}
              title={food.name}
              supporting={t('foodAiChangeFood')}
              onPress={() => {
                onChange(applyFood(row, food));
                setQuery('');
              }}
            />
          ))}
          <AppButton label={t('foodAiDone')} onPress={close} />
          <AppButton
            label={t('foodAiRemove')}
            variant="outline"
            onPress={() => {
              onRemove(row.candidateId);
              close();
            }}
          />
        </>
      )}
    </Sheet>
  );
}
