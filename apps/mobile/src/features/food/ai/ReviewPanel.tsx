import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { z } from 'zod';
import type { AiAnalysis } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { asFoodAiError, type FoodAiClient } from '@/data/food-ai';
import { t, tf, formatDate } from '@/lib/i18n';
import { AppButton, AppText, Banner } from '@/ui';
import { categoryLabel } from '../food-categories';
import { errorCopy } from './copy';
import { ReviewRowCard } from './ReviewRowCard';
import { RowEditSheet } from './RowEditSheet';
import {
  confirmItems,
  manualRow,
  reviewRowSchema,
  reviewRows,
  type ReviewRow,
} from './review-model';

const draftSchema = z.object({ operationId: z.uuid(), rows: z.array(reviewRowSchema) });

/** H-08: review, correct and confirm. The edits are a draft on this device until the server accepts a confirmation. */
export function ReviewPanel({
  analysis,
  client,
  onChange,
  onDone,
}: {
  analysis: AiAnalysis;
  client: FoodAiClient;
  onChange: (next: AiAnalysis) => void;
  onDone: () => void;
}) {
  const { data, store, offline } = useMember();
  const draft = useDraft(
    `ai-review:${analysis.id}`,
    { operationId: Crypto.randomUUID(), rows: reviewRows(analysis, Crypto.randomUUID) },
    (raw) => draftSchema.parse(raw),
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The server's word on what is logged wins over the draft (another device, or a reply that was lost).
  const logged = new Set(analysis.confirmed.map((c) => c.candidateId));
  const rows = draft.value.rows.map((r) =>
    logged.has(r.candidateId) ? { ...r, confirmed: true, selected: false } : r,
  );
  const open = rows.some((r) => !r.confirmed);
  const ticked = rows.some((r) => r.selected && !r.confirmed);
  const setRows = (change: (current: ReviewRow[]) => ReviewRow[]) => {
    setError('');
    draft.setValue((d) => ({ ...d, rows: change(d.rows) }));
  };
  const replace = (next: ReviewRow) =>
    setRows((all) => all.map((r) => (r.candidateId === next.candidateId ? next : r)));

  async function confirm() {
    const out = confirmItems(rows);
    if (!out.ok) {
      const name = rows.find((r) => r.candidateId === out.candidateId)?.name.trim();
      setError(tf('foodAiRowIncomplete', { name: name || t('foodAiNewItem') }));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await client.confirm({
        operationId: draft.value.operationId,
        analysisId: analysis.id,
        items: [...out.items],
      });
      onChange(next);
      // The meal is on the server; the diary reads it on the next sync, which also retries on its own.
      void store.sync();
    } catch (e) {
      setError(t(errorCopy[asFoodAiError(e).code]));
    } finally {
      setBusy(false);
    }
  }

  async function dismiss() {
    setBusy(true);
    setError('');
    try {
      await client.dismiss(analysis.id);
      await draft.clear();
      onDone();
    } catch (e) {
      setError(t(errorCopy[asFoodAiError(e).code]));
      setBusy(false);
    }
  }

  return (
    <>
      <AppText tone="muted">
        {tf('foodAiReviewFor', {
          category: categoryLabel(analysis.category),
          date: formatDate(analysis.date),
        })}
      </AppText>
      <AppText variant="caption" tone="muted">
        {t('foodAiNothingCounts')}
      </AppText>
      {offline && <Banner kind="offline" message={t('foodAiOffline')} />}
      {logged.size > 0 && <Banner kind="success" message={t('foodAiAddedNotice')} />}
      {rows.length === 0 && <AppText>{t('foodAiNoItems')}</AppText>}
      {rows.map((row) => (
        <ReviewRowCard
          key={row.candidateId}
          row={row}
          onToggle={(selected) => replace({ ...row, selected })}
          onEdit={() => setEditing(row.candidateId)}
        />
      ))}
      {!!(error || draft.storageError) && (
        <AppText tone="error" accessibilityRole="alert">
          {error || t('saveFailedDraft')}
        </AppText>
      )}
      {!analysis.dismissed && (
        <>
          <AppButton
            label={t('foodAiAddRow')}
            variant="secondary"
            onPress={() => {
              const row = manualRow(Crypto.randomUUID);
              setRows((all) => [...all, row]);
              setEditing(row.candidateId);
            }}
          />
          {open && !ticked && <AppText tone="muted">{t('foodAiNothingTicked')}</AppText>}
          {open && (
            <AppButton
              label={t('foodAiConfirm')}
              loading={busy}
              disabled={!ticked}
              onPress={() => void confirm()}
            />
          )}
          {open && (
            <AppButton
              label={t('foodAiDismiss')}
              variant="outline"
              disabled={busy}
              onPress={() => void dismiss()}
            />
          )}
        </>
      )}
      <AppButton label={t('foodAiToDiary')} variant="outline" onPress={onDone} />
      <RowEditSheet
        row={rows.find((r) => r.candidateId === editing) ?? null}
        foods={data.foods}
        onChange={replace}
        onRemove={(id) => setRows((all) => all.filter((r) => r.candidateId !== id))}
        onClose={() => setEditing(null)}
      />
    </>
  );
}
