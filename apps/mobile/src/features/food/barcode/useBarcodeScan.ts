import { useEffect, useState } from 'react';
import type { Food } from '@fitlog/domain';
import type { Barcode } from './barcode';
import { lookupProduct } from './off-client';
import type { Lookup } from './off-product';
import { savedFoodFor } from './saved-food';
import { useProductIds, type ProductIds } from './useProductIds';

/** The ids are the barcode's, so another scan of the same pack never makes a second food. */
export interface Scan extends ProductIds {
  readonly barcode: Barcode;
}

/**
 * One barcode at a time: the member's own food for it if there is one (no request at all), otherwise the database's answer.
 * `lookup` is null while that is in flight; an answer for an earlier barcode is dropped.
 */
export function useBarcodeScan(foods: readonly Food[], ownerId: string) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [answer, setAnswer] = useState<{ scan: Scan; lookup: Lookup } | null>(null);
  const idsFor = useProductIds();
  const saved = scan ? savedFoodFor(foods, ownerId, scan.barcode.code) : null;
  const ask = scan !== null && !saved && !scan.barcode.inStore;

  useEffect(() => {
    if (!ask) return;
    let current = true;
    void lookupProduct(scan.barcode.code).then((lookup) => {
      if (current) setAnswer({ scan, lookup });
    });
    return () => {
      current = false;
    };
  }, [ask, scan]);

  const lookup: Lookup | null = !scan
    ? null
    : scan.barcode.inStore
      ? { status: 'unknown' }
      : answer?.scan === scan
        ? answer.lookup
        : null;

  return {
    scan,
    saved,
    lookup,
    read: (barcode: Barcode) => setScan({ barcode, ...idsFor(barcode.code) }),
    /** Asks again for the same barcode, keeping its ids. */
    retry: () => setScan((s) => (s ? { ...s } : s)),
    clear: () => setScan(null),
  };
}
