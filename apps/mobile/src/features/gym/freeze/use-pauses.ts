import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { GymAccount } from '@/data/gym-api';
import type { CopyKey } from '@/lib/i18n';
import {
  freezeCommand,
  freezePreview,
  freezeReviewSchema,
  type FreezeAction,
  type FreezeReview,
} from '../freeze-api';
import { commandErrorKey } from '../screens/command-error';

export type Freeze = GymAccount['freezes'][number];
/** The dates a decision would give, worked out by the server; nothing is saved until it is confirmed. */
export interface PauseReview {
  readonly data: FreezeReview;
  readonly freeze: Freeze;
  readonly kind: 'approve' | 'unfreeze';
  readonly payload: Readonly<Record<string, unknown>>;
  readonly operation: string;
}

/** The commands behind the pause screens: one at a time, and a failure is always one of the app's own sentences. */
export function usePauses(input: {
  readonly gymId: string;
  readonly memberId: string;
  readonly refresh: () => Promise<GymAccount>;
}) {
  const { gymId, memberId, refresh } = input;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [review, setReview] = useState<PauseReview | null>(null);
  const [outcome, setOutcome] = useState<PauseReview | null>(null);
  const running = useRef(false);

  async function run(work: () => Promise<void>, onSavedBefore?: () => void): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await work();
      return true;
    } catch (error) {
      const key = commandErrorKey(error);
      setProblem(key);
      // The dates changed elsewhere, so this review is of a membership that no longer looks like that.
      if (key === 'ownErrChanged' || key === 'deskErrSavedBefore') {
        setReview(null);
        await refresh().catch(() => undefined);
      }
      if (key === 'deskErrSavedBefore') onSavedBefore?.();
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  /** Sends a request or a decision, then reads the member again. A refresh that fails does not undo the send. */
  const send = (
    kind: FreezeAction,
    payload: Record<string, unknown>,
    operation: string,
    onSavedBefore?: () => void,
  ) =>
    run(async () => {
      await freezeCommand(gymId, kind, { memberId, ...payload }, operation);
      await refresh().catch(() => undefined);
    }, onSavedBefore);

  const preview = (
    freeze: Freeze,
    kind: PauseReview['kind'],
    detail: Record<string, unknown> = {},
  ) =>
    run(async () => {
      const payload = { memberId, freezeId: freeze.id, shiftRenewals: true, ...detail };
      const data = await freezePreview(gymId, kind, payload);
      setReview({ data, freeze, kind, payload, operation: Crypto.randomUUID() });
    });

  const confirm = () =>
    run(async () => {
      if (!review) return;
      const saved = await freezeCommand(
        gymId,
        review.kind,
        { ...review.payload, previewHash: review.data.previewHash },
        review.operation,
      );
      setOutcome({ ...review, data: freezeReviewSchema.parse(saved) });
      setReview(null);
      await refresh().catch(() => undefined);
    });

  return {
    busy,
    problem,
    review,
    outcome,
    send,
    preview,
    confirm,
    closeReview: () => {
      setProblem(null);
      setReview(null);
    },
  };
}
export type Pauses = ReturnType<typeof usePauses>;
