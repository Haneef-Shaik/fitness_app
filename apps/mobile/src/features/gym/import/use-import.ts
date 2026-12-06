import { useCallback, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { z } from 'zod';
import type { gymImportCommitResultSchema, gymImportPreviewSchema } from '@fitlog/domain';
import { commitImport, previewImport } from '@/data/gym-register-api';
import type { CopyKey } from '@/lib/i18n';
import { commandErrorKey } from '../screens/command-error';
import { rowsFromCsv } from './csv';
import { pickImportFile, type PickerDeps } from './pick-import-file';
import { csvProblemKey } from './row-errors';
import { mergeRowIssues } from './row-issues';
import {
  commitPayload,
  initialSelection,
  selectAllValid,
  toggleRow,
  type Selection,
} from './selection';
import type { TableResult } from './table';

export type ImportPreview = z.infer<typeof gymImportPreviewSchema>;
export type ImportResult = z.infer<typeof gymImportCommitResultSchema>;
export type ImportMode = 'create' | 'create_update';

/** The notice the staff member confirms before saving. The same development notice the register uses until counsel approves one. */
export const IMPORT_NOTICE_VERSION = 'development-notice:v1';

export interface ImportProblem {
  readonly key: CopyKey;
  readonly row?: number;
}

interface OperationIds {
  batch: string;
  preview: string;
  commit: string;
}
const newIds = (): OperationIds => ({
  batch: Crypto.randomUUID(),
  preview: Crypto.randomUUID(),
  commit: Crypto.randomUUID(),
});

type ReadRows = Extract<TableResult, { ok: true }>;

/** One import: read the file, ask the server for a preview, choose rows, then commit that exact preview. */
export function useImport(gymId: string, picker: PickerDeps) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [ignored, setIgnored] = useState<readonly string[]>([]);
  const [selection, setSelection] = useState<Selection>({ selected: [], reviewed: [] });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState<ImportProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  // A new batch for each file, one operation per request: a retry of the same request replays, never doubles.
  const ids = useRef<OperationIds | null>(null);
  if (ids.current === null) ids.current = newIds();

  const refuse = useCallback((refused: Exclude<TableResult, { ok: true }>) => {
    setProblem({
      key: csvProblemKey(refused.problem),
      ...(refused.row === undefined ? {} : { row: refused.row }),
    });
  }, []);

  /** Sends rows that were read on the phone for a preview. Nothing is saved by this. */
  const submit = useCallback(
    async (parsed: ReadRows, mode: ImportMode, fileName?: string) => {
      const operation = newIds();
      ids.current = operation;
      try {
        const next = await previewImport(
          gymId,
          {
            batchId: operation.batch,
            mode,
            ...(fileName ? { fileName } : {}),
            rows: parsed.rows,
          },
          operation.preview,
        );
        const merged = mergeRowIssues(next, parsed.issues);
        setIgnored(parsed.ignoredColumns);
        setPreview(merged);
        setSelection(initialSelection(merged.rows));
      } catch (error) {
        setProblem({ key: commandErrorKey(error) });
      }
    },
    [gymId],
  );

  /** Runs one step that needs the screen to be busy, once at a time. */
  const exclusive = useCallback(async (step: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await step();
    } catch {
      // Whatever went wrong, the owner is told in words; no message from the error is shown (it could quote the file).
      setProblem({ key: 'ownFileUnreadable' });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }, []);

  /** The paste route: text the owner typed or pasted. */
  const check = useCallback(
    (text: string, mode: ImportMode) =>
      exclusive(async () => {
        const parsed = rowsFromCsv(text);
        if (parsed.ok) await submit(parsed, mode);
        else refuse(parsed);
      }),
    [exclusive, refuse, submit],
  );

  /** The file route: the owner picks a CSV or .xlsx from the phone; it is read here and never leaves the phone. */
  const checkFile = useCallback(
    (mode: ImportMode) =>
      exclusive(async () => {
        const picked = await pickImportFile(picker);
        if (picked.kind === 'cancelled') return;
        if (picked.result.ok) await submit(picked.result, mode, picked.name);
        else refuse(picked.result);
      }),
    [exclusive, picker, refuse, submit],
  );

  const toggle = useCallback(
    (row: number) => {
      if (!preview) return;
      // A different selection is a different request: it must not reuse the operation of an earlier one.
      if (ids.current) ids.current = { ...ids.current, commit: Crypto.randomUUID() };
      setSelection((s) => toggleRow(s, preview.rows, row));
    },
    [preview],
  );
  const selectReady = useCallback(() => {
    if (!preview) return;
    if (ids.current) ids.current = { ...ids.current, commit: Crypto.randomUUID() };
    setSelection((s) => selectAllValid(s, preview.rows));
  }, [preview]);

  const commit = useCallback(async () => {
    if (!preview) return;
    const payload = commitPayload(preview, selection, IMPORT_NOTICE_VERSION);
    if (!payload) {
      setProblem({ key: 'ownImportNoRows' });
      return;
    }
    await exclusive(async () => {
      try {
        setResult(await commitImport(gymId, payload, (ids.current as OperationIds).commit));
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        setProblem({ key: code === 'PT409' ? 'ownImportStale' : commandErrorKey(error) });
      }
    });
  }, [exclusive, gymId, preview, selection]);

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
    checkFile,
    toggle,
    selectReady,
    commit,
    reset,
  };
}
