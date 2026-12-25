import { useCallback, useRef } from 'react';
import * as Crypto from 'expo-crypto';

export interface ProductIds {
  readonly foodId: string;
  readonly operation: string;
}

/**
 * The id a product gets if it is saved as the member's own food, and the id of that save. Kept for each barcode while the
 * screen is open, so a retry after a lost reply never makes a second food. Never the catalogue record's own id: every member
 * who logs the product gets a food of their own.
 */
export function useProductIds(): (code: string) => ProductIds {
  const ids = useRef(new Map<string, ProductIds>());
  return useCallback((code) => {
    const kept = ids.current.get(code) ?? {
      foodId: Crypto.randomUUID(),
      operation: Crypto.randomUUID(),
    };
    ids.current.set(code, kept);
    return kept;
  }, []);
}
