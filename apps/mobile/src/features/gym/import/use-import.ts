import { useCallback, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { z } from 'zod';
import type { gymImportCommitResultSchema, gymImportPreviewSchema } from '@fitlog/domain';
import { commitImport, previewImport } from '@/data/gym-register-api';
import type { CopyKey } from '@/lib/i18n';
import { commandErrorKey } from '../screens/command-error';
import { rowsFromCsv, type ImportRowInput } from './csv';
import { csvProblemKey } from './row-errors';
import {
  commitPayload,
  initialSelection,
  selectAllValid,
  toggleRow,
  type Selection,
} from './selection';

export type ImportPreview = z.infer<typeof gymImportPreviewSchema>;
export type ImportResult = z.infer<typeof gymImportCommitResultSchema>;
export type ImportMode = 'create' | 'create_update';

/** The notice the staff member confirms before saving. The same development notice the register uses until counsel approves one. */
export const IMPORT_NOTICE_VERSION = 'development-notice:v1';

export interface ImportProblem {
  readonly key: CopyKey;
  readonly row?: number;
}

/** One import: read the text, ask the server for a preview, choose rows, then commit that exact preview. */
export function useImport(gymId: string) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [ignored, setIgnored] = useState<readonly string[]>([]);
  const [selection, setSelection] = useState<Selection>({ selected: [], reviewed: [] });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState<ImportProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  // A new batch for each file, one operation per request: a retry of the same request replays, never doubles.
  const ids = useRef({
    batch: Crypto.randomUUID(),
    preview: Crypto.randomUUID(),
    commit: Crypto.randomUUID(),
  });

  const check = useCallback(
    async (text: string, mode: ImportMode, fileName?: string) => {
      if (sending.current) return;
      const parsed = rowsFromCsv(text);
      if (!parsed.ok) {
        setProblem({
          key: csvProblemKey(parsed.problem),
          ...(parsed.row === undefined ? {} : { row: parsed.row }),
        });
        return;
      }
      sending.current = true;
      setBusy(true);
      setProblem(null);
      ids.current = {
        batch: Crypto.randomUUID(),
        preview: Crypto.randomUUID(),
        commit: Crypto.randomUUID(),
      };
      try {
        const rows: readonly ImportRowInput[] = parsed.rows;
        const next = await previewImport(
          gymId,
          { batchId: ids.current.batch, mode, ...(fileName ? { fileName } : {}), rows },
          ids.current.preview,
        );
        setIgnored(parsed.ignoredColumns);
        setPreview(next);
        setSelection(initialSelection(next.rows));
      } catch (error) {
        setProblem({ key: commandErrorKey(error) });
      } finally {
        sending.current = false;
        setBusy(false);
      }
    },
    [gymId],
  );

  const toggle = useCallback(
    (row: number) => {
      if (preview) setSelection((s) => toggleRow(s, preview.rows, row));
    },
    [preview],
  );
  const selectReady = useCallback(() => {
    if (preview) setSelection((s) => selectAllValid(s, preview.rows));
  }, [preview]);

  const commit = useCallback(async () => {
    if (!preview || sending.current) return;
    const payload = commitPayload(preview, selection, IMPORT_NOTICE_VERSION);
    if (!payload) {
      setProblem({ key: 'ownImportNoRows' });
      return;
    }
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      setResult(await commitImport(gymId, payload, ids.current.commit));
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      setProblem({ key: code === 'PT409' ? 'ownImportStale' : commandErrorKey(error) });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }, [gymId, preview, selection]);

  const reset = useCallback(() => {
    setPreview(null);
    setResult(null);
    setProblem(null);
    setIgnored([]);
    setSelection({ selected: [], reviewed: [] });
  }, []);

  return {
    preview,
    ignored,
    selection,
    result,
    problem,
    busy,
    check,
    toggle,
    selectReady,
    commit,
    reset,
  };
}
