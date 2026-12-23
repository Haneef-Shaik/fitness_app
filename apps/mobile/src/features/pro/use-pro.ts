import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProStatus } from '@fitlog/domain';
import { asProError, nativePro, type ProErrorCode } from '@/data/pro';
import { useMember } from '@/data/MemberProvider';
import { reconcile, settle, type PurchaseMark, type Settled } from './purchase';
import { billingStore } from './store-adapter';
import { openStorePage } from './store-link';
import type { StoreProduct } from './store';
import { useRefocus } from './use-refocus';

/** The one thing kept on the phone: that a purchase still needs confirming. Never a status or an entitlement. */
export const PURCHASE_DRAFT = 'pro:purchase';
const MARKS: readonly PurchaseMark[] = ['verifying', 'pending', 'conflict', 'refused'];

export function storedMark(draft: unknown): PurchaseMark {
  const mark = (draft as { mark?: unknown } | null | undefined)?.mark;
  return MARKS.find((known) => known === mark) ?? 'none';
}

export type Products =
  | { readonly kind: 'unconfigured' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'products'; readonly products: readonly StoreProduct[] };
export type ProOutcome =
  | 'restored'
  | 'restoreNothing'
  | 'restoreFailed'
  | 'buyFailed'
  | 'manageFailed';
export type ProBusy = 'buy' | 'restore' | 'check';

export function usePro() {
  const { profile, drafts, store: member } = useMember();
  const [client] = useState(nativePro);
  const [billing] = useState(billingStore);
  const [status, setStatus] = useState<ProStatus | null>(null);
  const [error, setError] = useState<ProErrorCode | null>(null);
  const [products, setProducts] = useState<Products>({
    kind: billing ? 'loading' : 'unconfigured',
  });
  const [mark, setMark] = useState<PurchaseMark>(() => storedMark(drafts[PURCHASE_DRAFT]));
  const [busy, setBusy] = useState<ProBusy | null>(null);
  const [outcome, setOutcome] = useState<ProOutcome | null>(null);
  const running = useRef(false);

  const load = useCallback(async () => {
    try {
      setStatus(await client.status());
      setError(null);
    } catch (e) {
      setError(asProError(e).code);
    }
  }, [client]);

  const loadProducts = useCallback(async () => {
    if (!billing) return;
    setProducts({ kind: 'loading' });
    try {
      const list = await billing.products();
      setProducts(list.length ? { kind: 'products', products: list } : { kind: 'error' });
    } catch {
      setProducts({ kind: 'error' });
    }
  }, [billing]);

  // If the phone cannot save the mark, the store still holds the purchase: Restore recovers it.
  const persist = useCallback(
    (next: PurchaseMark) =>
      member.saveDraft(PURCHASE_DRAFT, next === 'none' ? null : { mark: next }).catch(() => {}),
    [member],
  );
  const remember = useCallback(
    async (next: PurchaseMark) => {
      setMark(next);
      await persist(next);
    },
    [persist],
  );
  const apply = useCallback(
    async (settled: Settled) => {
      if (settled.status) {
        setStatus(settled.status);
        setError(null);
      }
      await remember(settled.mark);
    },
    [remember],
  );

  /** One store action at a time: a second press while one runs does nothing. */
  const exclusive = useCallback(async (kind: ProBusy, action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setOutcome(null);
    try {
      await action();
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, []);

  const check = useCallback(
    () =>
      exclusive('check', async () => {
        if (billing) await apply(await reconcile(client, billing, true));
        await load();
      }),
    [exclusive, billing, client, apply, load],
  );

  const buy = (product: StoreProduct) =>
    exclusive('buy', async () => {
      if (!billing) return;
      // Saved before the store's sheet opens: a phone that dies there still asks the store about it on the next opening.
      await persist('verifying');
      try {
        const result = await billing.purchase(product.id, profile.id);
        if (result.kind === 'cancelled') return await remember('none');
        if (result.kind === 'pending') return await remember('pending');
        setMark('verifying');
        await apply(await settle(client, billing, [result.token], true));
      } catch {
        // The store may or may not have charged: it is asked what it holds before anything is said.
        const settled = await reconcile(client, billing, true);
        await apply(settled);
        if (settled.found === 0) setOutcome('buyFailed');
      }
    });

  const restore = () =>
    exclusive('restore', async () => {
      if (!billing) return;
      let tokens: readonly string[];
      try {
        tokens = await billing.owned();
      } catch {
        return setOutcome('restoreFailed');
      }
      const settled = await settle(client, billing, tokens, false);
      await apply(settled);
      if (settled.status?.entitlement.entitled) setOutcome('restored');
      else if (settled.mark === 'none') setOutcome('restoreNothing');
    });

  const manageUrl = billing?.manageUrl() ?? null;
  const manage = async () => {
    if (!manageUrl) return;
    if (!(await openStorePage(manageUrl))) setOutcome('manageFailed');
  };

  useEffect(() => {
    // The purchase left unconfirmed last time is asked about first, so that the status read below counts it.
    // Started after this render, so that nothing sets state while the effect runs.
    void Promise.resolve().then(() => {
      void (mark === 'none' ? load() : check());
      void loadProducts();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening; what follows is by the member's presses
  }, []);
  useRefocus(load);

  return {
    status,
    error,
    mark,
    products,
    busy,
    outcome,
    canRestore: billing !== null,
    manageUrl,
    buy,
    restore,
    check,
    manage,
    reload: load,
    reloadProducts: loadProducts,
  };
}
export type Pro = ReturnType<typeof usePro>;
