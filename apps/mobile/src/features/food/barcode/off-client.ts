import { parseOffProduct, type Lookup } from './off-product';

// AP-7: the only request the app makes to Open Food Facts (ODbL; docs/evidence/AP-7/licence-barcode.md). It carries the
// barcode and a generic client name: no account, no token, no cookie and nothing about the member or their diary. It goes
// straight from the phone, so their read limit (15 a minute for one address) applies per member.

const FIELDS = [
  'product_name',
  'brands',
  'quantity',
  'product_quantity_unit',
  'serving_size',
  'serving_quantity',
  'serving_quantity_unit',
  'categories_tags',
  'nutriments',
];
const CLIENT_NAME = 'BarcodeFoodLogger/1.0';
const TIMEOUT_MS = 8000;

export const offProductUrl = (code: string) =>
  `https://world.openfoodfacts.org/api/v2/product/${code}?fields=${FIELDS.join(',')}`;

export async function lookupProduct(code: string, send: typeof fetch = fetch): Promise<Lookup> {
  if (!/^\d{8,13}$/.test(code)) return { status: 'unknown' };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await send(offProductUrl(code), {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'application/json', 'User-Agent': CLIENT_NAME },
      signal: abort.signal,
    });
    if (response.status === 404) return { status: 'unknown' };
    if (response.status === 429) return { status: 'unavailable', reason: 'busy' };
    if (!response.ok) return { status: 'unavailable', reason: 'error' };
    return parseOffProduct(code, await response.json().catch(() => null));
  } catch {
    // No route, no name, or no answer in time: the screen offers a retry and the ways that need no lookup.
    return { status: 'unavailable', reason: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}
