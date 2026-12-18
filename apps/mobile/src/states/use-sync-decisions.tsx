import { useRef, useState } from 'react';
import { CorrectionRefusedError, type CorrectionRefusal } from '@/data/correction';
import type { MemberStore } from '@/data/member-store';
import { t } from '@/lib/i18n';
import { AppText, Dialog } from '@/ui';

type Choice = 'server' | 'correction';
type DecisionStore = Pick<MemberStore, 'discardLocal' | 'retryOperation' | 'applyAsCorrection'>;

/**
 * The member's decisions on the sync centre's review items (SC-1, SC-1.review), over the MB-3 review API:
 * Keep server (`discardLocal`) and Apply as correction (`applyAsCorrection`) are confirmed first, because one
 * drops local work and the other writes over the server's version of a change; Keep mine (`retryOperation`) is not.
 * - One decision per item at a time: a second press while one is in flight does nothing (the store would
 *   throw "Nothing to review" once the operation id was replaced, which would look like a failure).
 * - A refusal of the correction (`CorrectionRefusedError`) is remembered per item, so the screen can say why and
 *   leave Keep server only; it is not a failure. Any other error (offline, expired sign-in) says the choice
 *   could not be applied and leaves the item and its button as they were.
 */
export function useSyncDecisions(store: DecisionStore, reviewIds: ReadonlySet<string>) {
  const [asking, setAsking] = useState<{ id: string; choice: Choice } | null>(null);
  const [reloadingIds, setReloadingIds] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [refusals, setRefusals] = useState<Readonly<Record<string, CorrectionRefusal>>>({});
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  // A ref, not state: two presses in one frame both see the render before the first set the state.
  const inFlight = useRef(new Set<string>());

  const decide = (id: string, action: () => Promise<void>, reload: boolean) => {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setBusyIds(new Set(inFlight.current));
    setFailed(false);
    // After Keep server the workout reloads from the server: say so until that finishes (review API §4).
    if (reload) setReloadingIds((held) => new Set(held).add(id));
    action()
      .catch((error: unknown) => {
        if (error instanceof CorrectionRefusedError)
          setRefusals((held) => ({ ...held, [id]: error.reason }));
        else setFailed(true);
      })
      .finally(() => {
        inFlight.current.delete(id);
        setBusyIds(new Set(inFlight.current));
        setReloadingIds((held) => new Set([...held].filter((x) => x !== id)));
      });
  };

  const askServer = (id: string) => {
    if (!inFlight.current.has(id)) setAsking({ id, choice: 'server' });
  };
  const askCorrection = (id: string) => {
    if (!inFlight.current.has(id)) setAsking({ id, choice: 'correction' });
  };
  // An item that left review while the question was open (a background sync settled it) is no longer asked about.
  const open = asking && reviewIds.has(asking.id) ? asking : null;
  const confirm = () => {
    setAsking(null);
    const held = open;
    if (!held) return;
    if (held.choice === 'server') decide(held.id, () => store.discardLocal(held.id), true);
    else decide(held.id, () => store.applyAsCorrection(held.id), false);
  };

  return {
    /** Props for `SyncCentre`. */
    centre: {
      onKeepServer: askServer,
      onApplyCorrection: askCorrection,
      onKeepMine: (id: string) => decide(id, () => store.retryOperation(id), false),
      refusals,
      busyIds,
    },
    asking: open,
    reloading: reloadingIds.size > 0,
    failed,
    confirm,
    cancel: () => setAsking(null),
  };
}

/** What sits under the list while a decision is made: the confirmation, the reload line and a failure line. */
export function SyncDecisionNotices({
  decisions,
}: {
  decisions: Pick<
    ReturnType<typeof useSyncDecisions>,
    'asking' | 'reloading' | 'failed' | 'confirm' | 'cancel'
  >;
}) {
  const correcting = decisions.asking?.choice === 'correction';
  return (
    <>
      {decisions.reloading && (
        <AppText tone="muted" accessibilityLiveRegion="polite">
          {t('loggerLoadingServer')}
        </AppText>
      )}
      {decisions.failed && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t('syncReviewFailed')}
        </AppText>
      )}
      <Dialog
        visible={decisions.asking !== null}
        title={t(correcting ? 'syncApplyCorrectionTitle' : 'syncKeepServerTitle')}
        message={t(correcting ? 'syncApplyCorrectionBody' : 'syncKeepServerBody')}
        confirmLabel={t(correcting ? 'syncApplyCorrection' : 'syncKeepServer')}
        cancelLabel={t('cancel')}
        onConfirm={decisions.confirm}
        onCancel={decisions.cancel}
      />
    </>
  );
}
