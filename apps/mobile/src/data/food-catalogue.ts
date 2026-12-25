import { z } from 'zod';
import { nutrientsSchema } from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';

// G14.data: the packaged products of the licensed catalogue (`search_catalogue_v1`), which come from Open Food Facts under ODbL
// and stay in their own table on the server. The same search also returns the USDA records; those are left out here because
// they are already on the device as catalogue foods.

/** The most the server gives. USDA records share this limit and come first at the same rank, so a lower one hides products. */
const SERVER_LIMIT = 100;
export const PACKAGED_SOURCE = 'open-food-facts';

const answerSchema = z.array(z.looseObject({ source: z.string() }));
const productSchema = z.object({
  sourceRecordId: z.string().regex(/^\d{8,14}$/),
  name: z.string().min(1).max(100),
  brand: z.string().max(100),
  referenceQuantity: z.literal(100),
  referenceUnit: z.literal('g'),
  nutrients: nutrientsSchema,
  portions: z.array(
    z.object({ name: z.string().min(1), quantity: z.number().positive(), unit: z.literal('g') }),
  ),
});
type Product = z.infer<typeof productSchema>;

/** One product, its values per 100 g; a nutrient the source does not state is null. */
export interface PackagedFood extends Pick<Product, 'name' | 'brand' | 'nutrients' | 'portions'> {
  /** The barcode, which is also the product's address in Open Food Facts. */
  readonly code: string;
}

/**
 * The products for a search. A record that does not hold what a food needs is left out, so it cannot hide the good ones; an
 * answer with no usable record at all is a failure, not an empty result.
 */
export async function searchPackagedFoods(query: string): Promise<PackagedFood[]> {
  const { data, error } = await requireBackend().rpc('search_catalogue_v1', {
    p_query: query,
    p_limit: SERVER_LIMIT,
  });
  if (error) throw error;
  const records = answerSchema.parse(data).filter((item) => item.source === PACKAGED_SOURCE);
  const products = records.flatMap((item): PackagedFood[] => {
    const read = productSchema.safeParse(item);
    if (!read.success) return [];
    const { sourceRecordId, name, brand, nutrients, portions } = read.data;
    return [{ code: sourceRecordId, name, brand, nutrients, portions }];
  });
  if (records.length > 0 && products.length === 0)
    throw new Error('The catalogue answer held no usable product');
  return products;
}
